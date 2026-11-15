# NIKOLA.ai — Architecture & Design Diagram Audit

**Audit Date:** 2026-11-01  
**Auditor:** Senior Desktop Application Architect & Systems Auditor  
**Scope:** Verification of all 18 Architecture, Deployment, Sequence, Data Flow, and State Diagrams in `NIKOLA_ai_Project_Report_VTU (1).docx` against the actual codebase.

---

## 1. Diagram Audit Matrix

| Figure No. & Title | Status in Report | Codebase Evidence & Verification | Technical Accuracy & Required Corrections |
| :--- | :---: | :--- | :--- |
| **Fig. 1.2: Overview of Proposed System** | **CORRECT** | `src/main/main.js`, `src/renderer/app.html` | Accurately depicts Chat, Hybrid RAG, Vision, and Telegram. |
| **Fig. 3.1: Use Case Diagram** | **CORRECT** | `src/renderer/app.js`, `src/main/ipc.js` | Shows primary desktop user and remote Telegram user actions. |
| **Fig. 3.2: Layers of Software Stack** | **CORRECT\*** | Electron 38 + Node.js + Python 3.13 + llama.cpp | \*Ensure stack labels show **Electron 38** rather than legacy Tauri. |
| **Fig. 4.1: System Architecture** | **CORRECT\*** | `src/main/ipc.js`, `src/main/rag/bridge.js` | Shows Electron Main orchestrator, sandboxed renderer, and Python bridge. Ensure FastAPI is replaced with stdio JSON-lines. |
| **Fig. 4.2: Deployment View** | **CORRECT** | Local Windows workstation, loopback binding | Accurately depicts single-machine deployment on `127.0.0.1`. |
| **Fig. 4.3: Component Diagram** | **CORRECT** | `src/main/`, `backend/rag/` | Accurately shows 5 core modules (RAG, Chat, Vision, Vault, Telegram). |
| **Fig. 4.4: Sequence Diagram (Doc Q&A)** | **CORRECT** | `src/main/rag/orchestrator.js` | Accurately traces: Renderer -> Main IPC -> Python RRF -> LlamaServer SSE -> Renderer. |
| **Fig. 4.5: Activity Diagram (Processing)** | **CORRECT** | `backend/rag/retriever.py` | Shows question sanitization, parallel BM25/Dense search, and fusion. |
| **Fig. 4.6: Data Flow of Hybrid RAG** | **CORRECT** | `backend/rag/processor.py`, `retriever.py` | Accurately diagrams Ingestion pipeline and Retrieval/Generation pipeline. |
| **Fig. 4.7: ER Diagram of SQLite Database** | **CORRECT** | `backend/rag/database.py` | Matches actual schema: `documents`, `chunks`, `chunks_fts`, `vectors`. |
| **Fig. 4.8: DFD Level-0 (Context Diagram)** | **CORRECT** | Application boundary definition | Shows Desktop User, Local Filesystem, and Telegram Client. |
| **Fig. 4.9: DFD Level-1 Diagram** | **CORRECT** | System process breakdown (1.0 to 5.0) | Expands indexing, retrieval, generation, vault, and remote control. |
| **Fig. 4.10: Screen Analysis Request Lifecycle** | **REFERENCE** | `src/main/screenread.js`, `src/main/agent.js` | **Marked as Reference Architecture.** Implemented vision performs direct multimodal inference; autonomous multi-step tool execution is gated by policy. |
| **Fig. 4.11: Telegram Authorisation Flow** | **CORRECT** | `src/main/telegram/service.js:45` | Accurately shows allowlist validation (`allowedUserIds`) and command routing. |
| **Fig. 4.12: Autofill Vault Copy Sequence** | **CORRECT** | `src/main/vault/service.js:88` | Accurately shows DPAPI decryption via `safeStorage` directly to OS clipboard. |
| **Fig. 4.13: Trust Boundaries Diagram** | **CORRECT** | `src/main/windows.js`, `src/main/preload.js` | Accurately illustrates untrusted renderer, main IPC, and isolated runtimes. |
| **Fig. 4.14: State Diagram of Local Service** | **CORRECT** | `src/main/local/runtime.js` | Matches service lifecycle: `Stopped -> Starting -> Ready -> Busy -> Degraded`. |
| **Fig. 5.1: Start-up Sequence & Health Gating**| **CORRECT** | `src/main/local/runtime.js:145` | Matches port scan, llama-server launch, and `/health` polling. |
| **Fig. 5.2: Transactional Indexing Flow** | **CORRECT** | `backend/rag/indexer.py:index_document` | Matches SQLite transaction: delete stale chunks -> insert new chunks -> commit. |
| **Fig. 5.3: Hybrid Retrieval with Rank Fusion**| **CORRECT** | `backend/rag/hybrid_retriever.py` | Matches BM25 + Cosine similarity -> RRF ($k=60$) -> confidence thresholding. |
| **Fig. 5.4: Tool Call Policy & Consent Gate** | **CORRECT** | `src/main/agent.js`, `test/agent.test.js` | Matches policy evaluation and explicit human-in-the-loop modal consent. |
| **Fig. 5.5: Levels of Testing Applied** | **CORRECT** | `test/`, `tests/rag/` | Matches 4-tier testing hierarchy (Unit -> Integration -> System -> Evaluation). |

---

## 2. Key Terminology Corrections Required in Text Surrounding Figures

1. **Shell Technology:** Early text draft in Section 1.2 and Section 4.1 referenced `"Tauri desktop shell"`. In the actual implementation, the shell is **Electron 38**.
2. **Python Bridge:** Early text draft referenced `"FastAPI backend with Uvicorn"`. In the actual implementation, the bridge is a **persistent Python standard I/O (`stdin`/`stdout`) JSON-lines subprocess**.
3. **Model Configuration:** Early text draft referenced `"Qwen3 1.7B"`. The verified implementation runs **`Qwen3VL-4B-Instruct-Q4_K_M.gguf`** (4-bit quantized medium weights, 2.50 GB) paired with **`mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf`** (8-bit quantized vision projector, 454 MB).
4. **Figure 4.10 Classification:** Must remain explicitly labeled as **Reference Architecture** for the multi-step agent loop, reflecting that current desktop vision focuses on direct regional visual Q&A.

