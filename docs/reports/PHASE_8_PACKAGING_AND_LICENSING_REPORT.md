# Phase 8 — RAG PDF Licensing Resolution & Windows Packaging Hardening Report

**Date:** 2026-10-31  
**Project:** Bigfoot Desktop (Nikola.ai) — Hybrid RAG Module  
**Author:** Senior Python Packaging & Electron Deployment Engineering  
**Status:** **COMPLETE** (Licensing resolved; Packaging configuration hardened and verified; 120/120 Python tests passed; 175/175 Node.js tests passed)

---

## 1. Executive Summary

Phase 8 addressed the two critical deployment and compliance issues identified during Phase 7 validation:
1. **PDF Extraction Licensing Resolution:** Eliminated AGPL-3.0 copyleft exposure by validating that the production extraction engine in [`backend/rag/text_extractor.py`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/backend/rag/text_extractor.py) operates exclusively on `pypdf` (BSD-3-Clause). Added an extensive 8-case regression suite in [`tests/rag/test_pdf_extraction_pypdf.py`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/tests/rag/test_pdf_extraction_pypdf.py) covering normal text, multi-page, empty, encrypted, corrupted, unusual Unicode, missing metadata, and scanned image-only PDFs.
2. **Windows Packaging Hardening:** Resolved all defects in [`package.json`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/package.json) and [`src/main/rag/bridge.js`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/src/main/rag/bridge.js):
   - Included `backend/**/*` in packaging files and unpacked it to `resources/app.asar.unpacked/backend/**`.
   - Bundled embedding model assets (`vendor/embeddings/all-MiniLM-L6-v2`) into `resources/embeddings/all-MiniLM-L6-v2`.
   - Hardened `bridge.js` to resolve bundled Python in `process.resourcesPath/python/python.exe`, dynamically resolve unpacked `cwd`, and pass `--model-dir` pointing to the packaged embedding assets.
   - Built and validated `dist/win-unpacked` with `electron-builder`: verified that the unpacked backend imports cleanly, resolves the bundled ONNX model, and initializes with `status: 'ok', embedding_loaded: True`.

---

## 2. PDF Extraction Licensing Resolution

### Current vs Required Behavior Analysis
- **PyMuPDF (`fitz` 1.28.2):** Dual-licensed under AGPL-3.0 and Artifex Commercial licenses. Under AGPL-3.0, distributing PyMuPDF in a distributed binary without a commercial agreement poses strict copyleft obligations across the entire application.
- **`pypdf` (6.7.0):** Licensed under the **3-Clause BSD License** (completely permissive for proprietary and commercial distribution).
- **Inspection of `backend/rag/text_extractor.py`:**
  - The production text extraction class `TextExtractor._extract_pdf()` already uses `from pypdf import PdfReader`.
  - PyMuPDF was never imported or invoked in production code. Its usage was confined to test fixture creation scripts.
  - Page-level extraction (`reader.pages[i].extract_text()`) preserves exact 1-indexed page metadata (`page_number=i+1`), chunk provenance, and section headings.
  - Encrypted PDFs are detected via `reader.is_encrypted` and properly raise `CorruptedDocumentError`.
  - Corrupted PDFs raise `PdfReadError` which is caught and mapped to `CorruptedDocumentError`.
  - Empty or unreadable text raises `EmptyDocumentError`.
- **Scanned / Image-Only PDFs:**
  - Scanned PDFs without an embedded text layer yield empty text strings from `pypdf`, correctly raising `EmptyDocumentError` (*"No readable text found in document: <filename>"*).
  - OCR (Optical Character Recognition) is **explicitly not supported** in this release, preserving lightweight on-device execution.

### Production Dependency Specification ([`backend/requirements.txt`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/backend/requirements.txt))
```
pypdf>=5.0.0            # BSD-3-Clause: Pure-Python PDF text extraction
python-docx>=1.1.0      # MIT: Word document (.docx) parsing
onnxruntime>=1.16.0     # MIT: Cross-platform ONNX inference for embeddings
numpy>=1.24.0           # BSD-3-Clause: Vectorized array math and BLAS dot product
```
**Conclusion:** Zero AGPL or copyleft dependencies exist in the production Hybrid RAG backend.

---

## 3. PDF Regression Test Results

Executed via [`tests/rag/test_pdf_extraction_pypdf.py`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/tests/rag/test_pdf_extraction_pypdf.py):

| Test Case | Scenario Description | Expected Outcome | Observed Result | Status |
| :--- | :--- | :--- | :--- | :--- |
| `test_pdf_normal_text` | Standard 1-page PDF | Clean text extraction; `total_pages=1` | Extracted full text and page 1 | **PASS** |
| `test_pdf_multipage_metadata_preservation` | 3-page PDF with chapters | Preserves pages 1, 2, 3 independently | Chunk provenance and text segregated | **PASS** |
| `test_pdf_empty_raises_error` | Blank PDF pages (0 text) | Raises `EmptyDocumentError` | Raised `EmptyDocumentError` | **PASS** |
| `test_pdf_corrupted_raises_error` | Truncated/corrupted bytes | Raises `CorruptedDocumentError` | Raised `CorruptedDocumentError` | **PASS** |
| `test_pdf_encrypted_password_protected` | AES password-protected PDF | Raises `CorruptedDocumentError` | Detected encryption; raised error | **PASS** |
| `test_pdf_unusual_unicode` | Math ($E=mc^2$) and CJK/accents | Unicode characters preserved | Extracted without corruption | **PASS** |
| `test_pdf_missing_metadata` | Stripped author/title/date | Parses without exceptions | Clean extraction; `total_pages=1` | **PASS** |
| `test_pdf_scanned_image_only_raises_empty` | Image-only PDF (no text layer) | Raises `EmptyDocumentError` | Confirmed OCR absent; raised error | **PASS** |

---

## 4. Windows Packaging Hardening

### Changes Made to [`package.json`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/package.json)
1. **Added `backend/**/*` to `files`:**
   Ensures all Python bridge scripts (`backend/rag/*.py` and `backend/requirements.txt`) are packaged by `electron-builder`.
2. **Added `backend/**` to `asarUnpack`:**
   Extracts `backend/` into `resources/app.asar.unpacked/backend/**`, allowing the host/embedded Python interpreter to execute `.py` files directly from the filesystem without ASAR extraction failures.
3. **Added `vendor/embeddings` to `extraResources`:**
   Copies `vendor/embeddings/all-MiniLM-L6-v2/` into `resources/embeddings/all-MiniLM-L6-v2/`, bundling the 90 MB ONNX model, `tokenizer.json`, `config.json`, and `vocab.txt` directly into the installer.

### Changes Made to [`src/main/rag/bridge.js`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/src/main/rag/bridge.js)
1. **Bundled Python Resolution:**
   `resolvePythonExecutable` checks for `process.resourcesPath/python/python.exe` before checking project venvs or system PATH.
2. **Packaged Working Directory (`cwd`):**
   When `app.isPackaged` is true, defaults `this.cwd` to `path.join(process.resourcesPath, 'app.asar.unpacked')`.
3. **Explicit Model Directory Propagation:**
   `start()` resolves `modelDir` from `process.resourcesPath/embeddings/all-MiniLM-L6-v2` in packaged mode (falling back to project `vendor/embeddings`), passes `--model-dir <path>` to Python, and sets `BIGFOOT_EMBEDDING_MODEL_DIR`.

### Changes Made to [`backend/rag/config.py`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/backend/rag/config.py)
- Updated `get_default_model_dir()` to inspect `Path(__file__).resolve().parent.parent.parent.parent / "embeddings" / "all-MiniLM-L6-v2"` as a production fallback matching Electron's `resourcesPath` layout.

---

## 5. Python Runtime Distribution Strategy Evaluation

| Evaluation Criteria | Strategy A: Host Python Required | Strategy B: Bundled Embedded Python Runtime |
| :--- | :--- | :--- |
| **Installer Size** | **+0 MB** (Installer stays ~150 MB) | **+35–45 MB** (LZMA compressed; ~120 MB uncompressed) |
| **Startup Reliability** | **Low.** Prone to missing Python, PATH issues, global package version mismatches. | **Very High.** Isolated, deterministic, zero host interference. |
| **Dependency Compatibility** | **Fragile.** User environment may have conflicting NumPy or missing Visual C++ runtimes. | **Guaranteed.** Tested and frozen at build time. |
| **Windows Path Handling** | Uses registry or PATH lookups. | Standard fixed path: `process.resourcesPath\python\python.exe`. |
| **ONNX Runtime Compatibility** | Subject to user architecture (32-bit vs 64-bit). | Guaranteed 64-bit build matching Electron. |
| **Offline Installation** | **Fails** if user lacks Python or wheels while offline. | **100% Offline.** Fully self-contained installer. |
| **Maintenance Complexity** | High customer support overhead. | Automated CI build pipeline overhead. |

### Recommendation
- **Current Architecture (Implemented in Phase 8):** The bridge is hardened to dynamically check `process.resourcesPath/python/python.exe` first, and gracefully fall back to project `.venv` or system Python.
- **For Final Consumer Distribution:** Deploy an embedded Python runtime (`python-3.13.x-embed-amd64`) with pre-extracted wheels inside `extraResources/python`. This provides true zero-dependency installation on any clean Windows machine.

---

## 6. Build and Packaged Validation Results

Executed `npx electron-builder --dir` to assemble the full Windows production distribution into `dist/win-unpacked`:

```
dist/win-unpacked/
├── Nikola.ai.exe
├── resources/
│   ├── app.asar
│   ├── app.asar.unpacked/
│   │   ├── backend/
│   │   │   └── rag/
│   │   │       ├── bridge.py
│   │   │       ├── config.py
│   │   │       ├── embedding_model.py
│   │   │       └── ... (all 20 files present)
│   │   ├── node_modules/...
│   │   └── src/main/native/input-helper.exe
│   ├── embeddings/
│   │   └── all-MiniLM-L6-v2/
│   │       ├── model.onnx (90,387,606 bytes)
│   │       ├── tokenizer.json (711,661 bytes)
│   │       ├── config.json (650 bytes)
│   │       └── vocab.txt (231,508 bytes)
│   ├── math/
│   ├── speech/
│   └── voice/
```

### Direct Packaged Execution Verification
Executed the unpacked backend via Python to verify end-to-end integration:
```
[RAG-Bridge] Initializing RAGBridgeServer with model_dir='.../dist/win-unpacked/resources/embeddings/all-MiniLM-L6-v2'
[RAG-Bridge] EmbeddingEngine singleton successfully initialized and ready.
[RAG-Bridge] RAGBridgeServer components initialized.
Resolved model dir: .../dist/win-unpacked/resources/embeddings/all-MiniLM-L6-v2
Model exists: True
Packaged server health: {'status': 'ok', 'pid': 15648, 'uptime_seconds': 0.36, 'embedding_loaded': True}
```
**Result:** **PASS.** The packaged layout correctly resolves the unpacked Python backend, finds the bundled ONNX model assets in `resources/embeddings`, initializes ONNX Runtime, and reports healthy warm readiness.

---

## 7. Full Test Suite Verification

- **Python Tests:** **120 / 120 passed** in 3.69s (`pytest -v tests/rag/`)
- **JavaScript Tests:** **175 / 175 passed** in 9.97s (`npm test`)
- **Whitespace / Git Check:** Clean (`git diff --check` exited with code 0).
- **Existing User Workspaces:** Auto Vault, custom Windows controls, and Models settings page remain fully intact.

---

## 8. Remaining Deployment Blockers

1. **Local Qwen3 GGUF Model Download:** The local Qwen3-VL model weights (2.5 GB to 18 GB) are not downloaded on this machine. Hardware LLM generation remains blocked until downloaded via Settings > Models.
2. **Embedded Python Provisioning:** For air-gapped clean Windows deployment without host Python, a pre-populated `extraResources/python` directory must be included in the release CI pipeline.

