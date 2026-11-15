# Code Style and Implementation Conventions

## 1. Existing Stack

### 1.1 Bigfoot Application
- Node.js with CommonJS (`require`, `module.exports`).
- Electron main process, preload bridge, and renderer.
- Renderer uses plain HTML, CSS, and JavaScript.
- Tests use Node's built-in test runner (`node:test`) and existing test stubs.
- Do not introduce TypeScript, React, Tailwind, a bundler, or a new component framework without explicit approval.
- Follow the existing repository architecture and reuse established utilities wherever practical.

### 1.2 Hybrid RAG Module
- Python is the primary and exclusive implementation language for the Hybrid RAG backend.
- All RAG-related operations must be implemented in Python.
- Use Python for document ingestion, text extraction, document indexing, chunking, embeddings, keyword retrieval, semantic retrieval, result fusion, ranking, and retrieval orchestration.
- Use SQLite with FTS5/BM25 for keyword-based retrieval.
- Use a separately verified local embedding model/runtime for semantic retrieval.
- Use the existing local Qwen3 generation runtime for answer generation through an explicitly defined integration interface.
- Do not implement RAG retrieval logic in JavaScript.
- Do not duplicate RAG functionality in the Electron main process.
- Do not introduce cloud embeddings, hosted vector databases, or external AI APIs without explicit approval.

## 2. JavaScript Conventions

- Match the surrounding file's formatting and naming conventions; do not reformat unrelated code.
- Use `const` by default and `let` when reassignment is required; avoid `var`.
- Use descriptive names. Prefer small functions with one responsibility.
- Use `async`/`await` for asynchronous I/O and handle expected errors at module boundaries.
- Validate inputs before side effects. Reject unknown command names and unknown payload fields.
- Avoid hidden global state. Pass dependencies/context explicitly where practical.
- Keep modules focused; do not add one oversized file for bot lifecycle, routing, storage, and transfer logic.
- Avoid unnecessary dependencies and avoid synchronous filesystem operations in request paths unless the surrounding design requires them.
- Prefer existing project utilities and patterns over creating duplicate implementations.
- Do not introduce unrelated refactoring while implementing a new feature.

## 3. Python Coding Conventions — Hybrid RAG

### 3.1 General Python Standards

- Follow Python 3 conventions and PEP 8 style guidelines.
- Use descriptive `snake_case` names for functions and variables.
- Use `PascalCase` for classes.
- Use `UPPER_SNAKE_CASE` for constants.
- Prefer type hints for function arguments, return values, and important data structures.
- Use docstrings for public classes and functions.
- Keep functions small, readable, and responsible for one operation.
- Use `pathlib` for filesystem path handling.
- Use context managers for database connections, files, and resources where appropriate.
- Use `asyncio` only where asynchronous execution provides a clear benefit.
- Avoid unnecessary global variables and hidden shared state.
- Handle expected exceptions explicitly.
- Never silently swallow document-processing or retrieval errors.
- Avoid unnecessary abstractions and overengineering.
- Do not introduce dependencies without checking whether an existing library or standard-library implementation is sufficient.

### 3.2 Python Project Structure

Keep the Hybrid RAG backend modular.

Suggested structure (inspect the actual repository before selecting or creating exact paths):

```text
rag/
├── __init__.py
├── config.py
├── service.py
├── api.py
│
├── ingestion/
│   ├── __init__.py
│   ├── document_loader.py
│   ├── text_extractor.py
│   ├── document_indexer.py
│   └── file_validator.py
│
├── processing/
│   ├── __init__.py
│   ├── text_cleaner.py
│   └── chunker.py
│
├── embeddings/
│   ├── __init__.py
│   └── embedding_service.py
│
├── retrieval/
│   ├── __init__.py
│   ├── keyword_retriever.py
│   ├── semantic_retriever.py
│   ├── fusion.py
│   └── reranker.py
│
├── generation/
│   ├── __init__.py
│   └── answer_generator.py
│
├── storage/
│   ├── __init__.py
│   ├── sqlite_store.py
│   └── vector_store.py
│
└── tests/
    ├── test_ingestion.py
    ├── test_chunking.py
    ├── test_embeddings.py
    ├── test_retrieval.py
    ├── test_fusion.py
    └── test_generation.py
```

This is a logical reference structure, not permission to create every file immediately. Create only the modules required for the actual implementation.

### 3.3 Python Dependencies

- Prefer lightweight, locally executable dependencies.
- Verify Python compatibility and Windows support before installation.
- Pin compatible dependency versions where appropriate.
- Do not install duplicate libraries that perform the same function.
- Do not download models automatically without informing the user.
- Document model names, versions, storage requirements, and download procedures.
- Ensure model files are stored locally in an organized location.
- Do not introduce unnecessary GPU dependencies.
- Support CPU execution where practical.
- Test the embedding runtime independently before integrating it with retrieval.

### 3.4 Python Error Handling

- Define meaningful exception types for ingestion, extraction, indexing, retrieval, and generation failures where useful.
- Return clear error messages to the Electron application.
- Do not expose raw Python tracebacks to the renderer.
- Preserve useful diagnostic information in local logs without recording document contents unnecessarily.
- Handle unsupported formats, corrupted files, empty documents, missing models, database failures, and embedding failures.
- Do not silently switch to cloud processing when local processing fails.

## 4. Electron Boundaries

- Main process owns filesystem access, operating-system operations, secrets, bot token, authorization, and Telegram network calls.
- Preload exposes narrow methods only. Maintain explicit IPC allowlists for invoke/send/receive channels.
- Renderer must not gain direct access to `require`, Node APIs, environment variables, tokens, or arbitrary IPC.
- Validate IPC arguments in the main process even when renderer-side validation exists.
- Do not trust UI state as an authorization boundary.
- Keep privileged operations in the main process.
- Do not expose unrestricted filesystem, clipboard, encryption, or operating-system functionality to the renderer.
- Every new IPC method must have a clearly defined purpose, validated arguments, and controlled return values.
- Preserve `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` in the existing window configuration.

### 4.1 Electron–Python Integration

- Electron remains the primary application and user-interface environment.
- Python is responsible for the entire Hybrid RAG processing pipeline.
- Integrate Python through a controlled local communication interface.
- Inspect existing process-management and service-launching patterns before choosing the integration mechanism.
- Prefer a local process/service interface that does not require exposing the backend to the public network.
- Bind any local HTTP service exclusively to `127.0.0.1`.
- If using HTTP, validate every request and response and define explicit API endpoints.
- If using subprocess communication, use structured JSON messages and controlled process arguments.
- Never construct executable commands by concatenating untrusted user input.
- Do not expose arbitrary Python execution through IPC.
- Do not allow the renderer to communicate directly with unrestricted Python processes.
- Implement proper service startup, readiness checks, error handling, and shutdown.
- Avoid starting multiple unnecessary Python backend instances.
- Handle Python service crashes without crashing the entire Electron application.
- Do not block the Electron main thread while waiting for document processing or model inference.
- Keep the integration compatible with the final Windows `.exe` packaging strategy.
- Do not assume that a Python script working in a development environment will automatically work after packaging.

## 5. Filesystem Conventions

- Use `node:fs/promises` for asynchronous operations where suitable and `node:path` for path handling.
- Canonicalize candidate paths before checking containment in configured allowed roots.
- Use `path.relative`-based containment checks and reject paths that escape roots; account for Windows drive letters, case-insensitive paths, UNC paths, and symlink resolution.
- Do not follow symlinks outside an allowed root. Define and test the symlink policy.
- Never recursively search the entire drive by default. Use configured roots, depth/file-count/time limits, and cancellation.
- Handle inaccessible directories, disappearing files, long paths, duplicate names, and unsupported file types.
- Do not log file contents or sensitive absolute paths unless necessary and approved.
- Validate file extensions, MIME information where available, file sizes, and canonical paths before importing attachments.
- Treat dropped files and user-provided paths as untrusted input.
- Avoid automatically uploading, copying, or transmitting imported files to external services.

### 5.1 Python Filesystem Conventions

- Use `pathlib.Path` for path operations.
- Validate document paths before ingestion.
- Reject directories when a single regular document file is expected.
- Handle symbolic links and path traversal safely.
- Avoid unrestricted recursive indexing.
- Preserve the original document filename and useful source metadata.
- Detect duplicate documents using content hashes rather than filenames alone.
- Avoid loading very large documents entirely into memory when streaming or incremental processing is possible.
- Handle file changes during indexing.
- Do not modify or delete original user documents during ingestion.

## 6. Errors and Logging

- Give users concise actionable errors; keep detailed diagnostic context in local logs when safe.
- Never log bot tokens, API keys, authentication codes, password values, full sensitive message contents, or file contents.
- Do not swallow errors silently. Preserve useful error types/codes where possible.
- Avoid logging a secret indirectly through serialized settings or error objects.
- Never log complete Auto Vault records or sensitive field values.
- Sanitize errors before returning them through IPC.
- Do not expose internal stack traces, filesystem details, encryption information, or credentials to the renderer.
- Use consistent error structures across JavaScript and Python service boundaries.
- Include operation identifiers where useful for tracing a request without exposing private data.

## 7. UI and CSS

- Reuse existing DOM, navigation, CSS variables, and visual patterns.
- Keep current design tokens and typography; do not introduce a second design system.
- Avoid inline event handlers in HTML when the surrounding code uses registered listeners.
- Keep accessibility labels and keyboard behavior for new controls.
- Match the existing Vision module's UI patterns when implementing new application sections.
- Reuse existing sidebar navigation, active states, spacing, typography, icons, cards, buttons, borders, and interaction patterns where appropriate.
- Do not redesign existing application sections to accommodate a new module.
- Ensure new sections work with the existing navigation and do not break other modules.
- Keep responsive behavior consistent with the existing application.

### 7.1 Auto Vault UI Conventions

- Add Auto Vault as a native application navigation item above the Models section in the existing sidebar.
- Reuse the existing sidebar item structure and active-state behavior.
- Build Vault screens using the existing DOM and CSS conventions.
- Keep record creation and editing interfaces consistent with existing application forms.
- Use reusable rendering and validation functions for different record types.
- Support category-specific and custom fields without hardcoding a separate screen for every record type.
- Mask passwords and sensitive values by default.
- Provide an explicit reveal action for sensitive fields.
- Give clear feedback for record creation, updates, deletion, copying, importing, and errors.
- Provide suitable empty states, loading states, and validation messages.
- Keep keyboard navigation and accessible labels for record controls.

### 7.2 Drag-and-Drop Conventions

- Implement drag-and-drop using the existing renderer event-listener conventions.
- Use dedicated event handlers for drag enter, drag over, drag leave, and drop.
- Prevent browser-default behavior only where required by the actual drop target.
- Provide clear visual feedback when a valid drop target is active.
- Validate dropped files and data before processing them.
- Do not assume that a dropped file is safe based only on its extension or filename.
- Validate file size, type, and canonical path in the main process before importing.
- Prevent path traversal and unauthorized filesystem access.
- Support only explicitly defined drag-and-drop operations.
- Do not introduce hidden background file transfers or external uploads.
- Keep drag-and-drop functionality usable with keyboard-accessible alternatives where practical.

### 7.3 Clipboard Conventions

- Clipboard access must follow the existing Electron architecture.
- Expose only narrow clipboard operations through validated IPC.
- Copy operations must be initiated by an explicit user action.
- Support copying individual fields and selected or complete records where appropriate.
- Format structured records consistently and avoid unintentionally copying unrelated private fields.
- Do not expose clipboard contents through debugging output or logs.
- Provide clear success and failure feedback.
- Never silently copy passwords or other sensitive information.
- Do not automatically transmit clipboard contents to Telegram, external services, or AI providers.

### 7.4 Window Controls and Split-Screen Compatibility

- Inspect the existing custom title bar and window-control implementation before making changes.
- Preserve the current title-bar design and application theme.
- Maintain the standard control order: minimize, maximize/restore, close.
- Use the existing green accent color for the maximize/restore control where appropriate.
- Prefer native Windows Snap Layouts functionality over implementing a separate imitation.
- Preserve existing minimize, maximize, restore, and close interactions.
- Ensure custom window controls do not interfere with title-bar dragging or other interactive elements.
- Keep window behavior compatible with the existing Electron `BrowserWindow` configuration.
- Do not introduce unnecessary window-management dependencies.

## 8. Auto Vault Data and Storage Conventions

- Keep Vault data management separate from Telegram services and unrelated application modules.
- Use a dedicated, versionable local storage structure for Vault records.
- Support flexible record fields and different data types.
- Use stable record identifiers rather than relying on display names.
- Validate record structure, field types, category values, and payload sizes before persistence.
- Handle missing, malformed, or outdated stored records safely.
- Implement record creation, retrieval, updating, deletion, searching, and category management using focused functions.
- Avoid unnecessary database complexity or dependencies.
- Keep document attachments and record metadata organized consistently.
- Avoid duplicating large file contents inside record metadata when a validated local file reference or dedicated attachment storage is more suitable.

### 8.1 Sensitive Data Handling

- Use Electron `safeStorage` for sensitive data encryption where suitable.
- Encryption and decryption must happen in the main process.
- Never expose encryption keys or raw encryption internals to the renderer.
- Do not silently fall back to plaintext storage when encryption is unavailable or fails.
- Handle encryption failures explicitly and safely.
- Mask sensitive values by default in the interface.
- Reveal sensitive values only after explicit user interaction.
- Do not include sensitive values in logs, error messages, analytics, or debugging output.
- Do not send Vault records through Telegram or external AI services.
- Keep Vault storage isolated from Telegram remote-access methods.

## 9. Telegram Conventions

- Keep Telegram transport, authorization, command parsing, and application services separated.
- Validate both configured Telegram user ID and chat ID before executing commands or callbacks.
- Use a deterministic command router for supported commands.
- Do not expose arbitrary application capabilities through Telegram.
- Keep file search and file transfer restricted to configured roots and explicit limits.
- Reuse existing capture and filesystem utilities where appropriate.
- Keep bot tokens and authorization information inside the main process.
- Use mocked Telegram transport in automated tests.
- Never provide Telegram with Auto Vault record access, search access, export access, or modification capabilities.

## 10. Hybrid RAG Conventions

### 10.1 Overall Architecture

Hybrid RAG must be implemented entirely in Python.

The intended retrieval architecture is:

1. Document ingestion.
2. Text extraction.
3. Text cleaning and normalization.
4. Document chunking.
5. Content hashing and metadata management.
6. SQLite FTS5/BM25 keyword indexing.
7. Local embedding generation.
8. Semantic retrieval.
9. Hybrid result fusion and ranking.
10. Context construction.
11. Local Qwen3 answer generation.
12. Source citation and response delivery.

Document indexing and RAG querying must exist within the same Hybrid RAG module in the application.

Do not build document indexing as an unrelated application module.

### 10.2 Document Ingestion

- Support explicitly selected document files and user-approved drag-and-drop imports.
- Validate file paths, formats, and sizes before processing.
- Extract text using suitable local Python libraries.
- Support PDF, DOCX, TXT, and other formats only after their extraction support has been verified.
- Handle scanned PDFs separately; do not claim OCR support unless implemented and tested.
- Preserve document names, file references, modification information, and content hashes.
- Detect duplicate files using SHA-256 or another verified content-hashing approach.
- Avoid reprocessing unchanged documents.
- Update existing indexed content when a document changes.
- Handle corrupted, empty, password-protected, and unsupported documents gracefully.
- Keep document processing local.

### 10.3 Text Chunking

- Split extracted document text into manageable chunks.
- Preserve meaningful paragraph and section boundaries where possible.
- Avoid arbitrary character splitting when a better structural boundary is available.
- Use configurable chunk size and overlap.
- Preserve document ID, chunk ID, source filename, page number or section information where available.
- Ensure chunk metadata remains linked to its original document.
- Avoid excessive overlap that creates duplicate retrieval results.
- Test chunking with short documents, long documents, empty documents, and documents with unusual formatting.

### 10.4 Keyword Retrieval

- Use SQLite FTS5 for keyword indexing.
- Use BM25 ranking for keyword retrieval.
- Keep document metadata and searchable chunk content consistently linked.
- Implement database transactions for indexing and updates.
- Handle database initialization, migration, and recovery.
- Avoid rebuilding the entire index when only one document changes.
- Keep database operations parameterized and safe.
- Test indexing consistency and deletion/update behavior.

### 10.5 Semantic Retrieval

- Use a separately verified local embedding model.
- Do not assume Qwen3 generation weights automatically provide compatible embedding vectors.
- Verify the embedding model's compatibility, dimensions, runtime, and Windows support before integration.
- Generate embeddings locally.
- Store embeddings and their metadata in a suitable local storage implementation.
- Keep embedding generation separate from answer generation.
- Avoid cloud embedding APIs.
- Handle missing models and failed embedding generation without silently switching to external services.
- Support incremental embedding generation when documents are added or updated.

### 10.6 Hybrid Retrieval and Fusion

- Combine keyword retrieval and semantic retrieval.
- Retrieve a bounded candidate set from each retrieval method.
- Use a transparent fusion strategy, such as Reciprocal Rank Fusion (RRF), when appropriate.
- Keep keyword and semantic rankings available for debugging and evaluation.
- Avoid blindly concatenating retrieval results.
- Remove duplicate chunks.
- Preserve source metadata throughout ranking.
- Make retrieval limits configurable.
- Keep ranking deterministic where possible.

### 10.7 Context Construction and Generation

- Select relevant chunks within a defined context budget.
- Preserve document and chunk references when constructing the context.
- Use the existing local Qwen3 generation runtime through a verified interface.
- Do not introduce another generation model without approval.
- Clearly distinguish retrieved information from model-generated interpretation.
- Instruct the generator to answer using retrieved context.
- If the retrieved evidence is insufficient, return an appropriate uncertainty response instead of inventing an answer.
- Do not fabricate page numbers, filenames, quotations, or citations.
- Keep prompts and context sizes bounded.
- Do not send document contents to cloud providers.

### 10.8 Source Citations and Grounding

- Every document-based factual claim should be traceable to retrieved source material where possible.
- Include source filename and page/section information when available.
- Preserve chunk-to-document relationships.
- Never generate citations from model guesses.
- If a source reference is unavailable, report that limitation.
- Provide a way to identify which indexed documents contributed to an answer.
- Keep citation formatting consistent in the UI.

### 10.9 Index Management

- Allow users to add documents.
- Display indexed documents and indexing status.
- Show document-processing errors clearly.
- Support removing documents from the index without deleting original files.
- Support reindexing when necessary.
- Display useful document metadata.
- Prevent duplicate indexing.
- Keep indexing and querying responsive.
- Provide progress feedback for long-running indexing tasks.
- Do not block the Electron renderer during indexing.

### 10.10 RAG Performance and Resource Management

- Keep CPU and RAM usage reasonable.
- Avoid loading every document and embedding into memory unnecessarily.
- Reuse existing embeddings when document content is unchanged.
- Avoid repeated model initialization for every query.
- Use bounded retrieval and context sizes.
- Handle concurrent requests safely.
- Support cancellation where practical.
- Do not claim a fixed response time without measuring it on the target hardware.
- Test performance using representative document collections.

### 10.11 RAG Privacy

- Documents must remain on the local machine.
- Embeddings must be generated locally.
- Retrieval must operate locally.
- Generation must use the existing local model runtime.
- Do not introduce telemetry or cloud document processing.
- Do not expose indexed document contents through Telegram.
- Do not expose Auto Vault records through RAG.
- Keep database and embedding storage separate from Auto Vault storage.
- Do not log complete document text, sensitive chunks, or private query contents unnecessarily.

## 11. Testing Conventions

- Follow existing `node:test` conventions and test stubs for JavaScript.
- Python RAG tests must use Python's standard `unittest` framework or an already approved Python testing framework after inspecting the repository.
- Do not introduce a second testing framework without a clear reason.
- Use temporary directories, test databases, and controlled fixtures.
- Avoid dependencies on personal files, real credentials, or live external services.
- Test negative and boundary paths, not only successful operations.
- Do not weaken or remove existing tests just to make new tests pass.

### 11.1 Auto Vault Tests

Test the following:

- Record creation, retrieval, editing, and deletion.
- Record validation and rejection of malformed payloads.
- Different supported data types.
- Custom fields and categories.
- Search and pinned records.
- Encryption and decryption of sensitive fields.
- Encryption-unavailable and encryption-failure behavior.
- Masking and explicit reveal behavior where testable.
- Attachment import and file validation.
- Invalid paths, path traversal, and symlink restrictions.
- Drag-and-drop validation.
- Explicit clipboard copy operations.
- IPC argument validation and unauthorized access attempts.
- Confirmation that Vault data is not exposed through Telegram services.

### 11.2 Hybrid RAG Tests

Test the following:

**Document ingestion**
- Supported file formats.
- Unsupported file formats.
- Empty and corrupted documents.
- Invalid file paths.
- Duplicate documents.
- Modified documents.
- Incremental indexing.

**Text processing**
- Text cleaning.
- Chunk size boundaries.
- Chunk overlap.
- Section and paragraph preservation.
- Metadata preservation.

**Keyword retrieval**
- SQLite FTS5 indexing.
- BM25 ranking.
- Search with exact terms.
- Search with partial or multiple terms where supported.
- Database consistency after updates and deletions.

**Semantic retrieval**
- Local embedding generation.
- Embedding dimensions and compatibility.
- Similarity ranking.
- Missing embedding model.
- Embedding runtime failures.

**Hybrid retrieval**
- Keyword and semantic result combination.
- Fusion ranking.
- Duplicate removal.
- Missing results from either retrieval method.
- Ranking stability.

**Generation and grounding**
- Context construction.
- Context-size limits.
- Local generation integration.
- Correct source citations.
- Insufficient-context responses.
- No fabricated citations.

**Security and reliability**
- Path traversal.
- Unauthorized document access.
- Malformed requests.
- Database failures.
- Python service startup and shutdown.
- Electron–Python communication failures.
- Cancellation and resource limits.
- Confirmation that no document contents are sent to external services.

### 11.3 Window Management Tests

- Verify that the minimize, maximize/restore, and close controls invoke the correct window operations.
- Verify that adding or changing controls does not break existing title-bar interactions.
- Test window-control behavior using existing Electron stubs where possible.
- Treat actual Windows Snap Layout behavior as an optional manual integration test on a compatible Windows environment.

### 11.4 Regression Tests

- Run relevant existing tests after changes.
- Ensure Vision functionality remains intact.
- Ensure Telegram functionality remains intact.
- Ensure Auto Vault functionality remains intact.
- Ensure existing navigation and window controls remain functional.
- Ensure Python service failures do not crash the Electron application.
- Do not weaken or remove existing tests just to make new tests pass.

## 12. Implementation Discipline

- Inspect the actual repository before modifying files.
- Read existing architecture, code-style, security, and development documentation before implementing a module.
- Inspect the Vision module before designing new UI.
- Follow existing naming, formatting, service boundaries, and IPC conventions.
- Reuse existing code when appropriate rather than introducing duplicate utilities.
- Do not assume planned features are already implemented.
- Do not change unrelated files or reformat unrelated code.
- Keep implementation changes focused and reviewable.
- Update relevant documentation when implementation decisions change.
- Report completed functionality, tests executed, failures, and remaining work accurately.
- Maintain the distinction between the existing JavaScript application and the new Python RAG backend.
- Do not rewrite the existing application architecture to accommodate RAG.

## 13. Final Development Principle

Bigfoot must remain a modular, local-first Windows desktop assistant.

The existing Electron application remains responsible for the application UI, navigation, window management, and integration boundaries.

The Python Hybrid RAG module is responsible for document ingestion, indexing, retrieval, and retrieval-assisted local answer generation.

Auto Vault, Telegram, Vision, and Hybrid RAG must remain logically isolated and communicate only through explicitly defined interfaces.

Maintain the existing application design, security boundaries, coding conventions, and functionality throughout all future development.