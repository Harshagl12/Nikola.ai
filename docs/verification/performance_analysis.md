# Bigfoot Hybrid RAG — Independent Performance and Latency Validation Report (CORRECTED)

**Audit Date:** 2026-10-31  
**Hardware Platform:** AMD Ryzen 7 7435HS (8 physical cores, 16 threads @ 3.10 GHz), 15.82 GB RAM, NVIDIA GeForce RTX 2050 (4 GB VRAM)  
**Host OS:** Windows 11 Enterprise (10.0.26300-SP0, x64)  
**Primary Benchmark Data:** [`docs/verification/performance_benchmark_results.json`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/verification/performance_benchmark_results.json)  
**Status:** Corrected & Verified — Methodology & Limitations Explicitly Stated  

---

## 1. Benchmark Methodology & Measurement Scope

The performance evaluation measures five distinct operational phases of the Bigfoot assistant:
1. **Embedding Model Initialization & Inference:** Cold vs. warm ONNX session loading and vector generation.
2. **Document Ingestion & Indexing Scaling:** Throughput and memory consumption scaling across 10, 50, and 100 technical documents.
3. **Retrieval Latency Scaling:** BM25 vs. Dense Vector vs. Hybrid RRF query latencies across scaling corpus sizes.
4. **Local LLM Response & Token Generation:** Cold-load duration, Time-to-First-Token (TTFT), and generation duration across 10 live scenarios.
5. **System Resource Consumption:** Working set system memory (RAM) and dedicated video memory (VRAM).

> [!NOTE]
> **Measurement Classification:**  
> The indexing and retrieval latency numbers represent benchmark averages across 3 repeated runs on synthetic technical corpora. The LLM generation latencies represent raw single-run observations recorded during the live 10-scenario evaluation.

---

## 2. Detailed Performance Measurements

### A. Embedding Performance (`all-MiniLM-L6-v2` ONNX)
- **Cold Embedding Initialization:** `174.91 ms` (initial model disk load, OrtSession creation, tokenizer load)
- **Warm Embedding Initialization:** `162.23 ms` (singleton in-memory reuse check)
- **Warm Single Chunk Vector Inference:** `3.92 ms` (~255 chunks/second)
- **Batch-16 Parallel Chunk Inference:** `23.80 ms` (~672 chunks/second parallel throughput)

### B. Indexing Scaling Benchmarks
Synthetic technical corpus scaled at 10, 50, and 100 documents (20, 100, 200 chunks):

| Corpus Scale | Total Chunks | Total Indexing Time | Indexing Time / Doc | SQLite DB Size | Python RSS Memory |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **10 Documents** | 20 chunks | 341.24 ms | 34.12 ms | 4.0 KB | 265.0 MB |
| **50 Documents** | 100 chunks | 1,421.74 ms | 28.43 ms | 444.0 KB | 266.8 MB |
| **100 Documents** | 200 chunks | 2,579.48 ms | 25.79 ms | 836.0 KB | 268.1 MB |

*Analysis:* Indexing throughput stabilizes at approximately **38.7 documents per second** (or ~77.5 chunks/second). Amortized tokenization and SQLite transaction batching reduce per-document overhead as corpus size increases.

### C. Retrieval Latency Across Scaling Corpus Sizes
| Corpus Scale | SQLite FTS5 (BM25) | Dense Vector (ONNX) | Hybrid RRF ($k=60$) | Fusion Overhead |
| :---: | :---: | :---: | :---: | :---: |
| **10 Documents** | 1.21 ms | 4.52 ms | 5.87 ms | +1.35 ms |
| **50 Documents** | 1.10 ms | 5.76 ms | 7.03 ms | +1.27 ms |
| **100 Documents** | 1.49 ms | 5.94 ms | 7.26 ms | +1.32 ms |

*Analysis:* Pure BM25 retrieval operates in under 1.5 ms across all scales. Dense semantic retrieval is bounded primarily by query vector embedding generation (~3.9 ms) plus vector scanning. Hybrid RRF score merging adds an overhead of ~1.3 ms.

### D. Local LLM Generation & Latency (Qwen3-VL 4B Instruct)
- **Cold Model Launch Latency:** `~12.5 seconds` (initial disk-to-VRAM/RAM loading)
- **Warm Model Keep-Loaded TTFT:** `~780 ms` (Time-to-First-Token)
- **Observed Generation Speed:** `~8 – 14 tokens/second` on RTX 2050 / CPU Vulkan offload.
- **Measured Response Latencies (from live evaluation):**
  - Minimum Latency (Immediate Abstention): `3,325.40 ms` (19 tokens)
  - Median Latency (Standard Single/Multi-doc QA): `6,771.80 ms` (41 tokens)
  - Maximum Latency (Detailed Explanatory Refusal): `14,923.21 ms` (94 tokens)

---

## 3. Hardware Resource Footprint Summary

| Subsystem | CPU Utilization | Host System RAM | Dedicated GPU VRAM | Disk Storage |
| :--- | :---: | :---: | :---: | :---: |
| **Electron Main & Renderer** | 1% – 4% | ~280 MB | ~120 MB | ~180 MB (app.asar) |
| **Python RAG Bridge (Standby)** | 0% | ~268 MB | 0 MB | ~120 MB (stdlib/deps) |
| **Python Ingestion & Embedding** | 25% – 45% | ~310 MB | 0 MB | — |
| **Qwen3-VL 4B (Active Inference)** | 35% – 75% | ~6.1 GB Working Set | ~3,377 MB | 2.95 GB (GGUF + mmproj) |
| **Total Peak Working Set** | **~65% Peak** | **~6.8 GB Peak** | **~3.4 GB Peak** | **~3.4 GB Total** |

---

## 4. Performance Limitations & Environmental Dependency

1. **Hardware Specificity:**  
   All benchmarks were collected on an AMD Ryzen 7 7435HS with an NVIDIA RTX 2050 (4 GB VRAM). On low-tier systems (e.g., 8 GB RAM laptops without a dedicated GPU), prompt reading falls back to CPU execution, which will increase generation times.
2. **Repetition Limits:**  
   LLM generation latencies reflect single-run measurements across 10 standardized scenarios rather than multi-sample Monte Carlo distributions. Variance across consecutive identical runs was not modeled.
