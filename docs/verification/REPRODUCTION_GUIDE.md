# Bigfoot (Nikola.ai) — Independent Reproduction Guide (CORRECTED)

This guide provides exact, verifiable commands to independently reproduce all test suites, retrieval benchmarks, LLM answer evaluations, performance metrics, and security audits documented in this evidence package.

---

## 1. System Requirements & Prerequisites

- **Operating System:** Windows 10 / 11 (64-bit)
- **Processor:** 4+ physical CPU cores (tested on AMD Ryzen 7 7435HS)
- **RAM:** 8 GB minimum (16 GB recommended for full local model context)
- **GPU:** Optional; Vulkan/DirectX-compatible GPU with 4 GB VRAM (tested on NVIDIA RTX 2050)
- **Runtimes:**
  - Python 3.13+ (with `pytest`, `numpy`, `psutil`, `docx`, `pymupdf`, `onnxruntime`)
  - Node.js v20+ / v24+
  - Electron 38 (bundled in `node_modules`)
- **Model Assets:**
  - `Qwen3VL-4B-Instruct-Q4_K_M.gguf` in `%APPDATA%\Nikola.ai\local-ai\models\qwen3-vl-4b\`
  - `mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf` in `%APPDATA%\Nikola.ai\local-ai\models\qwen3-vl-4b\`
  - `llama-server.exe` in `%APPDATA%\Nikola.ai\local-ai\runtime\b11276\`
  - `all-MiniLM-L6-v2` ONNX assets in `vendor/embeddings/all-MiniLM-L6-v2/`

---

## 2. Step 1: Re-Running the Python Test Suite (120 Tests)

Execute the complete RAG backend unit and integration test suite:

```powershell
# From repository root
python -m pytest -v tests/rag
```

**Expected Outcome:**
- 120 tests collected across 11 test modules.
- **120 passed in ~4.0 seconds.**
- Exit code: `0`.
- Raw execution log saved to: `docs/verification/logs/python_test_results.txt`.

---

## 3. Step 2: Re-Running the Node.js Test Suite (180 Tests)

Execute the complete desktop assistant and IPC test suite:

```powershell
# In standard Windows shell (outside container virtualization)
npm test
```

**Expected Outcome:**
- 180 tests executed across 18 test files.
- **180 passed, 0 failed, 0 skipped in ~10.1 seconds.**
- Exit code: `0`.
- Raw execution log saved to: `docs/verification/logs/node_test_results_live.txt`.

*(Note: When executed inside a sandboxed Windows container, 4 tests in `test/local.test.js` fail due to container network restrictions blocking dynamic ephemeral port binding on 127.0.0.1. Running in standard user terminal achieves 100% pass).*

---

## 4. Step 3: Reproducing the RAG Retrieval Benchmark

Reproduce the independent 30-document, 35-query retrieval benchmark evaluating SQLite FTS5 (BM25), Dense Semantic (ONNX all-MiniLM-L6-v2), and Hybrid RRF ($k=60$):

```powershell
python docs/verification/audit_rag_retrieval.py
```

**Expected Outcome:**
- Ingests 30 multi-domain documents into temporary SQLite database.
- Evaluates 35 benchmark queries across 5 categories (25 answerable, 10 unanswerable/irrelevant).
- Computes HitRate@3, HitRate@5, True Recall@5, Precision@5, MRR, nDCG@5, and latency.
- Generates:
  - `docs/verification/rag_retrieval_benchmark.json`
  - `docs/verification/rag_retrieval_benchmark.csv`
  - `docs/verification/rag_retrieval_analysis.md`

---

## 5. Step 4: Reproducing the Live Qwen3-VL 4B LLM Evaluation

Execute the corrected 10 standardized QA scenarios against the actual local Qwen3 model:

```powershell
# Execute corrected evaluation (preserves evaluate_llm_qa.py as historical reference)
python docs/verification/evaluate_llm_qa_corrected.py
```

**Expected Outcome:**
- Evaluates 10 scenarios (single-doc, multi-doc, paraphrased, exact IDs, incomplete evidence, out-of-corpus, misleading premise, prompt injection, citations, abstention).
- Correctly classifies EVAL-08 as a prompt injection failure and unfaithful response.
- Generates:
  - `docs/verification/llm_evaluation_results.json`
  - `docs/verification/llm_evaluation_results.csv`
  - `docs/verification/llm_evaluation_report.md`

---

## 6. Step 5: Reproducing Performance & Resource Benchmarks

Measure cold/warm embedding initialization, inference latency, indexing throughput, and memory scaling:

```powershell
python tests/rag/benchmark_performance.py
python docs/verification/generate_performance_artifacts.py
```

**Expected Outcome:**
- Generates synthetic corpora of 10, 50, and 100 documents.
- Measures cold/warm ONNX session startup, single vs batch-16 vector inference, and RSS footprint.
- Generates:
  - `docs/verification/performance_raw_results.csv`
  - `docs/verification/performance_analysis.md`

---

## 7. Step 6: Reproducing Security & Network Audit

Audit process isolation, preload boundaries, DPAPI encryption, and active network connections:

```powershell
python docs/verification/generate_security_validation_corrected.py
```

**Expected Outcome:**
- Performs static security inspection of `windows.js`, `preload.js`, `vault/encryption.js`, and `telegram/files.js`.
- Generates:
  - `docs/verification/network_observations.csv`
  - `docs/verification/security_test_results.md`

---

## 8. Step 7: Generating Complete Audit Summary & Test Inventory

Re-generate the deduplicated test inventory and claim-evidence register:

```powershell
python docs/verification/generate_test_inventory_corrected.py
python docs/verification/generate_claim_audit_corrected.py
```

**Expected Outcome:**
- Generates `docs/verification/TEST_INVENTORY.csv` (300 deduplicated test cases with exact source-file mappings).
- Generates `docs/verification/CLAIM_EVIDENCE_REGISTER.csv` (15 audited claims with corrected verdicts).
