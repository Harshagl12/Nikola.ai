# Development Workflow for AI-Assisted Changes

## Before Coding

1. Read `AGENTS.md` and all relevant engineering documentation.
2. Inspect `git status --short` and the current branch.
3. Read the existing `ARCHITECTURE.md`, `CODE_STYLE.md`, `SECURITY.md`, and `PDR.md`.
4. Inspect the existing repository structure before creating new files or services.
5. Identify the existing Electron main-process, preload, IPC, and renderer integration points.
6. Inspect the existing local Qwen3 generation runtime and determine how Python can communicate with it.
7. Verify the available Python version, installed dependencies, and runtime environment.
8. Identify existing document extraction, filesystem, database, and embedding utilities that can be reused.
9. Write a short implementation plan covering Python modules, interfaces, database schema, IPC integration, security implications, and tests.
10. Ask before introducing unnecessary dependencies, changing frameworks, or expanding the agreed scope.

## While Coding

- Implement the Hybrid RAG backend entirely in Python.
- Keep the existing Electron application architecture intact.
- Use Python modules with clear responsibilities.
- Avoid implementing the retrieval engine inside JavaScript.
- Keep document ingestion, extraction, chunking, indexing, retrieval, ranking, and generation logically separated.
- Use SQLite FTS5/BM25 for keyword retrieval.
- Use a separately verified local embedding model for semantic retrieval.
- Do not assume Qwen3 generation provides embedding functionality.
- Combine keyword and semantic retrieval through a ranking/fusion mechanism.
- Keep document contents, embeddings, indexes, and retrieval processing local.
- Do not introduce cloud embeddings or external AI APIs.
- Avoid unnecessary dependencies and overengineering.
- Use asynchronous operations where appropriate.
- Validate all inputs before processing documents or executing queries.
- Preserve source metadata throughout the retrieval pipeline.
- Do not modify unrelated application modules.

## Hybrid RAG Implementation Workflow

### 1. Document Ingestion

Implement a document ingestion service that:

1. Accepts documents through the Hybrid RAG interface.
2. Supports explicitly defined document formats.
3. Validates file extensions, file sizes, and file paths.
4. Extracts text using suitable Python document-processing libraries.
5. Handles empty, corrupted, encrypted, and unsupported documents safely.
6. Extracts useful metadata, including filename, document type, and source location.
7. Generates a content hash for duplicate detection.
8. Supports incremental indexing rather than unnecessarily reprocessing unchanged documents.

### 2. Document Chunking

Implement a dedicated chunking service.

- Divide extracted text into manageable chunks.
- Support configurable chunk sizes and overlap.
- Preserve document identifiers and source metadata.
- Maintain page numbers or section references wherever available.
- Avoid splitting text in ways that unnecessarily destroy context.
- Generate stable chunk identifiers.
- Ensure chunks remain associated with their original documents.

### 3. SQLite Keyword Retrieval

Implement keyword retrieval using SQLite FTS5/BM25.

- Create and manage the local SQLite database.
- Store document metadata and chunk information.
- Maintain a full-text search index.
- Retrieve relevant chunks using BM25 ranking.
- Support index updates and document removal.
- Prevent duplicate indexing.
- Keep database operations consistent and recoverable.

### 4. Local Semantic Retrieval

Implement a separate semantic retrieval service.

- Verify a compatible local embedding model before integration.
- Generate embeddings for document chunks.
- Generate embeddings for incoming user queries.
- Store and retrieve vectors locally.
- Use a suitable similarity calculation.
- Support incremental embedding generation.
- Avoid regenerating embeddings for unchanged content.
- Never assume the Qwen3 generation model is an embedding model.

### 5. Hybrid Retrieval and Ranking

Combine keyword and semantic retrieval.

Target pipeline:

1. Receive the user's query.
2. Retrieve keyword candidates through SQLite FTS5/BM25.
3. Retrieve semantic candidates through local embeddings.
4. Merge the candidate results.
5. Remove duplicate chunks.
6. Fuse and rank the results using a suitable method such as Reciprocal Rank Fusion (RRF).
7. Select the most relevant chunks.
8. Preserve source references and metadata.
9. Pass the selected context to the generation service.

Keep retrieval limits configurable and avoid sending unnecessarily large contexts to the generator.

### 6. Local Answer Generation

Integrate the retrieval pipeline with the existing local Qwen3 generation runtime.

- Pass the user's question and selected document context to the generator.
- Use a structured prompt that prioritizes retrieved evidence.
- Instruct the generator not to invent information absent from the retrieved documents.
- Include source references in generated answers.
- Distinguish supported information from uncertain or missing information.
- Return an appropriate response when relevant documents cannot be found.
- Do not introduce cloud fallback.

### 7. Source Citations and Grounding

Every generated answer must preserve traceability.

- Associate retrieved chunks with their original documents.
- Preserve page numbers or section references where available.
- Display document names and relevant source locations.
- Ensure citations correspond to actual retrieved content.
- Never fabricate document names, page numbers, or references.
- Do not present unsupported generated statements as verified facts.

### 8. Electron Integration

The Hybrid RAG engine must remain Python-based.

Use the existing Electron architecture for application integration.

- Keep Python execution and document processing outside the renderer.
- Reuse existing main-process and preload conventions.
- Expose only narrow, validated IPC operations.
- Provide controlled communication between Electron and the Python RAG service.
- Support document import, indexing status, query submission, and result retrieval.
- Return structured responses to the renderer.
- Handle Python process failures, timeouts, and unexpected termination safely.
- Do not expose arbitrary Python execution to the renderer.
- Preserve existing context isolation and sandbox settings.

### 9. Hybrid RAG UI Integration

Create a single application module named **Hybrid RAG**.

It must combine document management and document-based question answering.

The interface should support:

- Document import through file selection.
- Drag-and-drop document import.
- Displaying indexed documents.
- Document indexing progress and status.
- Document removal.
- Search and question input.
- Displaying generated answers.
- Showing document citations and source references.
- Clear feedback for unsupported files, extraction failures, indexing errors, and missing search results.
- Empty, loading, and error states.

Follow the existing Bigfoot Vision module's UI/UX patterns.

Reuse existing sidebar navigation, CSS variables, typography, colors, cards, buttons, spacing, and interaction conventions.

Do not create a separate design system or redesign unrelated application sections.

## Security During Implementation

- Process documents locally.
- Treat imported documents as untrusted input.
- Validate canonical paths before accessing files.
- Protect against path traversal and symlink escapes.
- Restrict document access to user-selected or explicitly configured locations.
- Apply file-size, processing-time, and resource limits.
- Never execute macros, embedded scripts, or document attachments during extraction.
- Avoid logging document contents or sensitive query information.
- Keep SQLite database access controlled.
- Do not expose unrestricted Python execution through IPC.
- Do not transmit document contents or embeddings to external services.
- Handle corrupted files and extraction failures without crashing the application.

## Testing Requirements

Use Python's `pytest` or the existing verified Python testing framework.

Tests should cover:

### Document Ingestion
- Supported document formats.
- Unsupported formats.
- Empty documents.
- Corrupted documents.
- Duplicate documents.
- File-size restrictions.
- Invalid paths.

### Chunking
- Chunk-size limits.
- Overlapping chunks.
- Empty text.
- Metadata preservation.
- Stable chunk identifiers.

### Keyword Retrieval
- SQLite FTS5 indexing.
- BM25 retrieval.
- Relevant and irrelevant queries.
- Duplicate prevention.
- Index updates and document removal.

### Semantic Retrieval
- Embedding generation.
- Similarity calculations.
- Local model availability.
- Invalid or empty embeddings.
- Incremental embedding updates.

### Hybrid Retrieval
- Keyword-only matches.
- Semantic-only matches.
- Combined retrieval.
- Duplicate removal.
- RRF ranking.
- Missing retrieval results.

### Answer Generation
- Context construction.
- Local Qwen3 integration.
- Source citation preservation.
- Insufficient-context handling.
- Generator failures and timeouts.

### Integration
- Python service startup and shutdown.
- Electron-to-Python communication.
- Invalid IPC payloads.
- Indexing status updates.
- Query response handling.
- Existing application regression tests.

Use temporary directories, controlled document fixtures, mocked generators, and deterministic embeddings where appropriate.

Tests must not depend on cloud APIs or real personal documents.

## Before Finishing

Run the relevant Python tests and existing application regression tests.

Useful commands:

```bash
python -m pytest -q
```

```bash
npm test
```

Run only commands supported by the actual repository environment.

Review:

```bash
git diff --check
git diff --stat
git status --short
```

Verify:

- Documents can be imported.
- Text extraction works.
- Chunking preserves source metadata.
- SQLite FTS5/BM25 retrieval works.
- Local semantic retrieval works.
- Hybrid ranking combines both retrieval methods.
- Qwen3 receives the retrieved context.
- Answers contain valid source references.
- Python communicates correctly with Electron.
- Document processing remains local.
- Existing Telegram, Vision, Auto Vault, and application functionality remain intact.

Distinguish mocked tests from actual local-model and Windows runtime integration tests.

## Required CURRENT_STAGE.md Checkpoint

Update the repository-root `CURRENT_STAGE.md` after each implementation task.

Include:

- Current goal and implementation status.
- Summary of completed functionality.
- Python modules and files created or modified.
- Dependencies introduced and their purpose.
- Database and indexing changes.
- Electron integration changes.
- Tests and commands actually executed.
- Test results and failures.
- Security decisions and known risks.
- Known limitations and unverified behavior.
- Exact next implementation step.

Never report planned functionality as implemented without verification.

## Definition of Done

The Hybrid RAG module is complete only when:

1. Documents can be imported and processed locally.
2. Text extraction and chunking work correctly.
3. SQLite FTS5/BM25 keyword retrieval works.
4. Local embedding-based semantic retrieval works.
5. Hybrid retrieval and ranking work correctly.
6. Retrieved context reaches the local Qwen3 generator.
7. Generated answers preserve valid source citations.
8. The Hybrid RAG UI is integrated into Bigfoot.
9. Python and Electron communicate through controlled interfaces.
10. Security and privacy requirements are satisfied.
11. Relevant tests pass.
12. Existing application functionality remains intact.
13. Documentation and `CURRENT_STAGE.md` are updated.
14. Remaining limitations and unverified behavior are explicitly reported.