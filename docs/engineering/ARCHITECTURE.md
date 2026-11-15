# ARCHITECTURE.md — BIGFOOT

**Project:** Bigfoot — Windows Desktop AI Assistant
**Architecture:** Electron + Python Hybrid RAG
**Document Status:** Current Baseline + Planned Integration
**Version:** 1.0

---

# 1. Architecture Overview

Bigfoot is a Windows desktop AI assistant built using Electron, Node.js, and Python-based supporting modules.

The application follows a modular architecture in which individual features operate independently while communicating through controlled interfaces.

The existing Electron application remains the primary desktop application. The new Hybrid RAG module will use Python for its entire retrieval, document-processing, indexing, and orchestration backend.

### 1.1 Core Technology Stack

| Component | Technology |
|---|---|
| Desktop application | Electron |
| Main process | Node.js |
| Main-process language | JavaScript (CommonJS) |
| Frontend | HTML, CSS, JavaScript |
| Renderer communication | Electron IPC |
| RAG backend | Python |
| RAG database | SQLite |
| Keyword retrieval | SQLite FTS5 / BM25 |
| Semantic retrieval | Local embedding model |
| Hybrid ranking | Reciprocal Rank Fusion |
| Generation | Existing local Qwen3 runtime |
| Testing | Node.js test runner + Python pytest |

**Important:** Python is responsible for all RAG-specific processing. Electron remains responsible for desktop lifecycle, navigation, window management, and secure communication with the Python service.

# 2. Existing Application Architecture — Current Baseline

The following paths describe the existing repository structure and must be verified before modifying them.

| File / Directory | Responsibility |
|---|---|
| `src/main/main.js` | Electron startup and service initialization |
| `src/main/ipc.js` | Main-process IPC handlers |
| `src/main/preload.js` | Secure renderer communication bridge |
| `src/main/windows.js` | BrowserWindow configuration |
| `src/main/agent.js` | Agent execution and tool orchestration |
| `src/main/controller.js` | Assistant request orchestration |
| `src/main/llm/` | Local and optional cloud model providers |
| `src/main/local/` | Local model management and runtime |
| `src/main/plugins/` | Plugin registry and management |
| `src/main/plugins/builtin/` | Existing built-in application tools |
| `src/main/capture.js` | Screen capture |
| `src/main/screenread.js` | Windows UI Automation |
| `src/main/settings.js` | Application settings and protected storage |
| `src/renderer/` | Frontend interface |
| `test/` | Existing automated tests |

Do not reorganize the existing application simply to accommodate Hybrid RAG.

# 3. Hybrid RAG Module — Planned Architecture

## 3.1 Module Concept

Bigfoot will contain one dedicated module called:

**Hybrid RAG**

Document indexing and Retrieval-Augmented Generation must be integrated into this single module.

They must not appear as two independent sidebar modules.

The module allows users to:

1. Upload documents.
2. Drag and drop documents into the application.
3. Extract document content.
4. Automatically divide content into meaningful chunks.
5. Index documents locally.
6. Retrieve relevant information using keyword and semantic search.
7. Ask questions about indexed documents.
8. Receive AI-generated answers grounded in retrieved document content.
9. View the sources used to generate an answer.

The module must work locally without requiring cloud embeddings or external document-processing services.

## 3.2 Hybrid RAG Architecture

The target architecture combines two retrieval techniques:

- Keyword retrieval using SQLite FTS5/BM25.
- Semantic retrieval using a local embedding model.

Both retrieval methods operate independently and their results are combined using Reciprocal Rank Fusion (RRF).

The selected document chunks are then provided to the existing local Qwen3 generation runtime.

### High-Level Architecture

```text
                 BIGFOOT DESKTOP APP
                 Electron + JavaScript
                         |
                         |
                  HYBRID RAG MODULE
                         |
              Document Management UI
                         |
                 Secure IPC Bridge
                         |
                 Python RAG Backend
                         |
          +--------------+--------------+
          |              |              |
     Document        Document       Metadata
      Upload         Extraction      Manager
          |              |              |
          +--------------+--------------+
                         |
                  Text Processing
                         |
                   Smart Chunking
                         |
                 Content Hashing
                         |
              +----------+----------+
              |                     |
        Keyword Index          Embedding
        SQLite FTS5            Generation
        / BM25                 Local Model
              |                     |
              |                Vector Index
              |                     |
              +----------+----------+
                         |
                  Hybrid Retrieval
                         |
              Reciprocal Rank Fusion
                         |
                  Final Reranking
                         |
                  Context Builder
                         |
                 Local Qwen3 Runtime
                         |
                  Answer Generation
                         |
                 Source Verification
                         |
                 Cited AI Response
```

# 4. Python Backend Architecture

The complete RAG processing pipeline must be implemented in Python.

The Python backend should be divided into focused modules rather than placing all functionality inside one large Python file.

### 4.1 Proposed Python Project Structure

The following is the planned structure. Inspect the repository before deciding the final paths.

```text
rag/
│
├── main.py
├── config.py
│
├── api/
│   ├── __init__.py
│   ├── protocol.py
│   └── handlers.py
│
├── ingestion/
│   ├── __init__.py
│   ├── document_loader.py
│   ├── text_extractor.py
│   ├── metadata_extractor.py
│   └── file_validator.py
│
├── processing/
│   ├── __init__.py
│   ├── text_cleaner.py
│   ├── chunker.py
│   └── content_hasher.py
│
├── indexing/
│   ├── __init__.py
│   ├── document_indexer.py
│   ├── keyword_index.py
│   ├── semantic_index.py
│   └── index_manager.py
│
├── embeddings/
│   ├── __init__.py
│   ├── embedding_model.py
│   └── embedding_manager.py
│
├── retrieval/
│   ├── __init__.py
│   ├── bm25_retriever.py
│   ├── semantic_retriever.py
│   ├── hybrid_retriever.py
│   ├── fusion.py
│   └── reranker.py
│
├── generation/
│   ├── __init__.py
│   ├── context_builder.py
│   ├── prompt_builder.py
│   └── answer_generator.py
│
├── citations/
│   ├── __init__.py
│   └── source_validator.py
│
├── storage/
│   ├── __init__.py
│   ├── database.py
│   ├── document_repository.py
│   ├── chunk_repository.py
│   └── vector_repository.py
│
└── tests/
    ├── test_ingestion.py
    ├── test_chunking.py
    ├── test_indexing.py
    ├── test_embeddings.py
    ├── test_retrieval.py
    ├── test_fusion.py
    ├── test_generation.py
    └── test_citations.py
```

The agent may adjust filenames to match existing repository conventions, but the separation of responsibilities must remain.

# 5. Document Ingestion and Processing

## 5.1 Document Upload

The Hybrid RAG interface must support:

- Drag-and-drop file uploads.
- Manual file selection.
- Multiple document uploads.
- Document listing.
- Document removal.
- Re-indexing.
- Indexing status and progress.

Only explicitly supported document formats should be accepted.

Potential formats include:

- PDF
- DOCX
- TXT
- Markdown
- CSV
- Other formats after verified parser support.

Do not claim support for a format until its extraction pipeline has been implemented and tested.

## 5.2 Text Extraction

After upload, the Python ingestion layer extracts text from the selected document.

Responsibilities:

- Identify the document format.
- Select the appropriate parser.
- Extract readable text.
- Preserve page numbers and useful structural metadata.
- Handle empty or corrupted documents.
- Report unsupported formats.
- Preserve source-document references.

Scanned PDFs must be identified separately. OCR should only be introduced if explicitly included in the supported implementation scope.

## 5.3 Document Chunking

Extracted text must be divided into smaller meaningful pieces called chunks.

Chunking is necessary because passing entire documents into a small local language model can exceed its context window and reduce retrieval quality.

The chunker should support:

- Configurable chunk size.
- Configurable overlap.
- Sentence-aware splitting.
- Paragraph-aware splitting.
- Preservation of document structure.
- Page and section metadata.
- Stable chunk identifiers.

Each chunk should retain:

```text
chunk_id
document_id
document_name
source_path
page_number
chunk_index
chunk_text
content_hash
created_at
```

Chunking must avoid unnecessary fragmentation and preserve enough surrounding context for meaningful retrieval.

# 6. Local Indexing Architecture

The system must maintain two complementary indexes.

## 6.1 Keyword Index — SQLite FTS5 / BM25

SQLite FTS5 will provide keyword-based retrieval.

It is responsible for:

- Exact keyword matching.
- Important technical terms.
- Names and identifiers.
- Specific phrases.
- Numeric references where indexed appropriately.

The keyword index must be stored locally.

The implementation should use BM25 ranking through SQLite FTS5.

## 6.2 Semantic Index — Local Embeddings

Semantic retrieval identifies content based on meaning rather than exact keyword overlap.

Example:

User query:

"What are the responsibilities of a project manager?"

A document may contain:

"A project manager coordinates team activities, resources, deadlines, and project delivery."

Even though the wording differs, semantic retrieval should identify the relevant content.

The semantic pipeline:

1. Load a verified local embedding model.
2. Convert document chunks into embedding vectors.
3. Store vectors locally.
4. Convert incoming queries into embeddings.
5. Compare query embeddings with indexed chunk embeddings.
6. Return the most relevant candidates.

**Important model decision:**

The Qwen3 generation model must not be assumed to support embedding generation.

A separate compatible local embedding model must be selected and tested.

The embedding model must run locally and must not require cloud API access.

## 6.3 Incremental Indexing

The indexing system must avoid processing unchanged documents unnecessarily.

Use content hashing, such as SHA-256, to identify document changes.

Expected behavior:

- New document: extract, chunk, embed, and index.
- Unchanged document: skip unnecessary processing.
- Modified document: update its chunks and indexes.
- Deleted document: remove its corresponding index entries.
- Failed document: preserve a clear error status without corrupting existing valid data.

Index updates should be transactional wherever possible.

# 7. Hybrid Retrieval and Ranking

## 7.1 Retrieval Process

When a user asks a question, the system performs two independent searches.

**Path A — Keyword retrieval**

```text
User Query
    |
SQLite FTS5
    |
BM25 Ranking
    |
Keyword Candidates
```

**Path B — Semantic retrieval**

```text
User Query
    |
Local Embedding Model
    |
Vector Similarity Search
    |
Semantic Candidates
```

Both candidate lists are passed to the fusion layer.

## 7.2 Reciprocal Rank Fusion

RRF combines the rankings produced by the two retrieval methods.

The standard formula is:

\[
RRF(d)=\sum_{r \in R}\frac{1}{k+rank_r(d)}
\]

Where:

- \(d\) represents a document chunk.
- \(R\) represents the retrieval result lists.
- \(rank_r(d)\) represents the rank of the chunk in a result list.
- \(k\) is a configurable smoothing constant.

RRF allows keyword and semantic results to contribute to one combined ranking without requiring their original scores to be directly comparable.

The system should:

1. Retrieve candidates from both methods.
2. Normalize and deduplicate chunk identifiers.
3. Calculate RRF scores.
4. Rank the combined candidates.
5. Select the most relevant chunks.
6. Pass selected chunks to the context builder.

## 7.3 Retrieval Configuration

Retrieval parameters must be configurable.

Examples:

- Keyword top-K.
- Semantic top-K.
- RRF smoothing constant.
- Final context top-K.
- Similarity threshold.
- Maximum context size.

Do not hardcode arbitrary values throughout the application.

Use centralized configuration and validate all limits.

# 8. Context Building and Answer Generation

After retrieval, the context builder prepares the selected chunks for the local language model.

The context should include:

- Relevant chunk text.
- Original document name.
- Page number, when available.
- Source identifier.
- Retrieval metadata.

The context builder must respect the selected generation model's available context window.

## 8.1 Qwen3 Integration

The existing local Qwen3 generation runtime should be reused.

Do not create a second independent generation engine for Hybrid RAG.

The Python backend should communicate with the existing local generation service through a clearly defined adapter.

The integration must verify:

- Model readiness.
- Request format.
- Response format.
- Context limits.
- Timeout handling.
- Model errors.
- Cancellation support where possible.

Do not assume the generation model is available merely because the Python RAG service starts successfully.

## 8.2 Grounded Answer Generation

The generation prompt must instruct the model to:

- Answer using retrieved document context.
- Avoid inventing facts.
- Distinguish document-supported facts from uncertainty.
- Admit when the indexed documents do not contain enough information.
- Reference the actual supplied sources.
- Avoid fabricating page numbers or document names.

# 9. Citation and Source Verification

Citations are a mandatory part of the Hybrid RAG response.

Each generated citation must map to an actual retrieved chunk and its original document.

Example:

```text
Answer:

A project manager is responsible for coordinating
project activities, resources, and deadlines.

Sources:

[1] Project_Management.pdf — Page 4
[2] Management_Notes.docx — Section 2
```

The source validator must ensure:

- The document exists in the index.
- The referenced chunk exists.
- Page metadata is accurate when available.
- The citation belongs to the current retrieval result.
- No fabricated source references are returned.

If the system cannot verify a citation, it must not present that citation as verified.

# 10. Electron and Python Integration

Hybrid RAG must integrate with the existing Electron application without compromising its security model.

## 10.1 Communication Architecture

The Electron main process owns Python process lifecycle management.

The Python service owns RAG processing.

Preferred communication approach:

```text
Electron Renderer
       |
       v
Preload Bridge
       |
       v
Electron Main Process
       |
       v
Python Process Manager
       |
       v
Python RAG Backend
       |
       v
SQLite + Local Embeddings
       |
       v
Existing Qwen3 Runtime Adapter
```

A structured JSON-lines protocol over standard input/output is the preferred initial integration approach, provided it fits the existing application lifecycle.

Do not introduce an unnecessary network server or expose a new local port simply for communication between Electron and Python.

## 10.2 Communication Responsibilities

Electron should:

- Start and stop the Python service.
- Monitor service readiness.
- Forward validated requests.
- Receive structured responses.
- Handle process crashes and restarts.
- Report progress to the renderer.
- Prevent duplicate service instances.

Python should:

- Validate incoming request schemas.
- Process documents.
- Manage indexes.
- Perform retrieval.
- Build context.
- Request generation through the approved adapter.
- Return structured responses.

Standard output must contain protocol messages only. Diagnostic logs should go to standard error.

## 10.3 IPC Security

Preserve the existing Electron security configuration:

```javascript
contextIsolation: true
nodeIntegration: false
sandbox: true
```

Requirements:

- Use explicit preload method allowlists.
- Validate all IPC payloads in the main process.
- Never expose unrestricted Python execution to the renderer.
- Never expose arbitrary filesystem access.
- Validate document paths and supported formats.
- Do not expose model credentials or internal process details.

# 11. Hybrid RAG User Interface

The module must follow the existing Bigfoot visual language.

Do not introduce React, Tailwind, or a separate frontend framework.

Reuse existing HTML, CSS, JavaScript, navigation patterns, CSS variables, typography, and components.

## 11.1 Navigation

Add one sidebar module:

**Hybrid RAG**

Document indexing must not become a separate sidebar item.

## 11.2 Main Interface

The Hybrid RAG page should contain two closely integrated areas.

**A. Document Management**

- Drag-and-drop upload area.
- Browse files button.
- Supported document information.
- Uploaded document list.
- File name and format.
- Indexing progress.
- Indexed / Processing / Failed status.
- Document removal.
- Re-index action.

**B. Ask Documents**

- Question input.
- Send button.
- AI response area.
- Source citations.
- Referenced document information.
- Clear conversation option.

The layout should remain responsive and consistent with Bigfoot's existing interface.

## 11.3 UI State Handling

The frontend should distinguish:

- Python service starting.
- Python service ready.
- Embedding model unavailable.
- Generation model unavailable.
- Document uploading.
- Document processing.
- Document indexed.
- Indexing failed.
- Retrieval in progress.
- Answer generation in progress.
- Answer completed.
- No relevant documents found.

Never display successful indexing or retrieval states before receiving confirmation from the backend.

# 12. Storage Architecture

All RAG data must remain local.

Proposed logical storage:

```text
Bigfoot Data/
│
└── hybrid_rag/
    │
    ├── database/
    │   └── rag.sqlite3
    │
    ├── documents/
    │
    ├── embeddings/
    │
    ├── cache/
    │
    └── logs/
```

The exact storage location must follow the existing Bigfoot application-data conventions.

The database should manage:

- Document metadata.
- Chunk metadata.
- FTS5 keyword index.
- Indexing status.
- Content hashes.
- Embedding references.
- Retrieval metadata where needed.

Embedding storage must use a locally managed and verified representation.

Avoid maintaining unnecessary duplicate copies of original documents.

# 13. Privacy and Security

Hybrid RAG must follow local-first principles.

Mandatory requirements:

1. Document contents remain on the local machine.
2. Embedding generation happens locally.
3. Keyword retrieval happens locally.
4. Semantic retrieval happens locally.
5. No cloud embedding API is introduced.
6. No document contents are sent to external services.
7. The existing local generation runtime is preferred.
8. File access must be restricted to user-selected or explicitly configured sources.
9. Validate file types, file sizes, and paths.
10. Prevent path traversal and unauthorized directory access.
11. Avoid logging document contents.
12. Protect database consistency during indexing and deletion.
13. Do not expose indexed content through Telegram or Auto Vault.
14. Handle malformed documents and parser failures safely.

If an external provider is ever proposed, require explicit approval before introducing it.

# 14. Performance and Reliability

The module should be designed for the user's local Windows hardware.

Performance goals:

- Avoid loading all document content into memory.
- Use incremental indexing.
- Use bounded retrieval.
- Reuse existing embeddings.
- Avoid repeated document extraction.
- Use asynchronous processing where appropriate.
- Keep the renderer responsive during indexing.
- Provide meaningful progress updates.
- Handle Python service failures without crashing Electron.

Do not promise fixed answer latency or indexing speed before benchmarking the actual hardware and selected models.

# 15. Testing Architecture

Python tests should cover:

- Document extraction.
- Unsupported formats.
- Corrupted documents.
- Chunking.
- Chunk metadata.
- Content hashing.
- Incremental indexing.
- SQLite FTS5 retrieval.
- Semantic retrieval.
- RRF fusion.
- Context construction.
- Citation validation.
- Empty retrieval results.
- Missing embedding model.
- Generation service failures.
- Database consistency.

Electron tests should cover:

- Python process startup.
- Process shutdown.
- Communication protocol.
- Invalid payloads.
- Process crashes.
- IPC authorization and validation.
- Progress events.
- UI error handling.

Use test fixtures and mocked generation/embedding providers where appropriate.

Automated tests must not require a live cloud API.

# 16. Architecture Decision Rules

- Hybrid RAG is one integrated Bigfoot module.
- Document indexing and question answering belong together.
- The RAG backend is implemented entirely in Python.
- Electron remains the primary desktop application.
- SQLite FTS5/BM25 provides keyword retrieval.
- A separate verified local model provides semantic embeddings.
- RRF combines retrieval results.
- The existing Qwen3 runtime provides answer generation.
- Source citations must be verifiable.
- All document processing remains local.
- Reuse existing application services wherever possible.
- Do not create a second independent LLM runtime.
- Do not add unnecessary frameworks or dependencies.
- Do not modify unrelated modules.
- Do not claim planned functionality is implemented until verified.

# 17. Implementation Status

| Component | Status |
|---|---|
| Electron desktop application | Existing baseline |
| Vision module | Reported completed |
| Telegram integration | Reported completed |
| Auto Vault | Reported completed |
| Hybrid RAG navigation | Planned |
| Python backend | Planned |
| Document ingestion | Planned |
| Text extraction | Planned |
| Chunking | Planned |
| SQLite FTS5 indexing | Planned |
| Local embeddings | Planned |
| Semantic retrieval | Planned |
| RRF fusion | Planned |
| Qwen3 integration | Planned |
| Source citations | Planned |
| Electron-Python integration | Planned |
| Hybrid RAG testing | Planned |

**Final architectural objective:**

Build one complete, local-first Hybrid RAG module inside Bigfoot that allows users to upload documents, automatically extract and index their contents, retrieve relevant information through keyword and semantic search, and ask questions using the existing local Qwen3 model with verifiable source citations.