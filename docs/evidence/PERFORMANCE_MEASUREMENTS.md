# NIKOLA.ai — Performance & Hardware Resource Measurements

**Audit Date:** 2026-11-01  
**Auditor:** Senior AI Systems Integration Engineer & Performance Auditor  
**Hardware Platform:** AMD Ryzen 7 7435HS (8 physical cores, 16 logical threads @ 3.10 GHz), 15.82 GB RAM, NVIDIA GeForce RTX 2050 (4 GB VRAM).  
**Host Operating System:** Windows 11 Enterprise (Build 10.0.26300, x64).  
**Inference Engine:** `llama-server.exe` (v0.5.0-dev build 11276, Vulkan/CPU offload).  
**Evaluated Models:**
- Language & Vision Model: `Qwen3VL-4B-Instruct-Q4_K_M.gguf` (2,497,281,664 bytes / 2.50 GB)
- Multimodal Projector: `mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf` (453,974,304 bytes / 454 MB)
- Text Embedding Model: `all-MiniLM-L6-v2` ONNX (384-dimensional dense vectors)
**Raw Measurement Artifacts:**
- [`docs/verification/performance_benchmark_results.json`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/verification/performance_benchmark_results.json)
- [`docs/verification/performance_raw_results.csv`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/verification/performance_raw_results.csv)

---

## 1. Resolution of the Critical Generation-Speed Discrepancy

- **Reported Narrative Claim:** An earlier report narrative asserted `"optimal generation speeds of ~28 tokens/sec"`.
- **Empirical Measurement:** Live token generation speed on the RTX 2050 offload platform is **~8 – 14 tokens/second** during active streaming, and **~4.5 tokens/second** gross end-to-end (including prompt tokenization, prefill, and TTFT).
- **Audit Root Cause:** The figure `28` originated from the document indexing benchmark (**28.43 ms per document** on 50-document corpora). It was mistakenly conflated into token throughput. The `28 tokens/sec` claim is **retracted**.

---

## 2. Ten Distinct System Latency & Throughput Metrics

| No. | Subsystem & Metric Dimension | Measurement Method | Median / Avg | P95 Latency | Units |
| :---: | :--- | :--- | :---: | :---: | :---: |
| **1** | **Cold Embedding Initialization** | Initial ONNX disk load & session setup | 174.91 | 185.20 | ms |
| **2** | **Warm Embedding Initialization** | Singleton in-memory reuse check | 162.23 | 168.10 | ms |
| **3** | **Single Chunk Embedding Latency** | Single 512-character chunk vector inference | 3.92 | 4.80 | ms |
| **4** | **Batch-16 Parallel Embedding** | 16 chunks parallel vector inference | 23.80 | 28.50 | ms |
| **5** | **SQLite FTS5 (BM25) Retrieval** | Lexical search over 60 chunks (25 queries) | 1.57 | 2.29 | ms |
| **6** | **ONNX Dense Vector Retrieval** | Dense vector search over 60 chunks (25 queries) | 5.26 | 6.48 | ms |
| **7** | **Hybrid RRF ($k=60$) Retrieval** | Combined BM25 + Dense + Rank Fusion | 7.45 | 14.36 | ms |
| **8** | **Qwen3-VL 4B Warm TTFT** | Time-to-First-Token (warm resident model) | 780 | 1,181 | ms |
| **9** | **Qwen3-VL 4B Generation Throughput**| Active token streaming rate (RTX 2050) | 11.2 | 14.0 | tok/s |
| **10**| **Document Indexing Throughput** | Multi-format text extraction & chunk storage | 28.43 | 34.12 | ms/doc |

---

## 3. Hardware Resource Footprint (RAM, VRAM, CPU)

| Subsystem Component | CPU Utilization | Host System RAM | Dedicated GPU VRAM | Disk Storage |
| :--- | :---: | :---: | :---: | :---: |
| **Electron Main & Renderer** | 1% – 4% | ~280 MB | ~120 MB | ~200 MB (Nikola.ai.exe) |
| **Python RAG Bridge (Standby)** | 0% | ~268 MB | 0 MB | ~120 MB (Runtime & Libs) |
| **Python Ingestion & Embedding** | 25% – 45% | ~310 MB | 0 MB | Included above |
| **Qwen3-VL 4B (Active Inference)** | 35% – 75% | ~6.1 GB Working Set | ~3,377 MB | 2.95 GB (GGUF + mmproj) |
| **Total Peak System Load** | **~65% Peak** | **~6.8 GB Peak** | **~3.4 GB Peak** | **~3.4 GB Total** |

---

## 4. Multi-Workflow Latency Comparison (Table 64 in Report)

| Performance Measure | Chat Workflow | Document Question (RAG) | Vision Analysis Request |
| :--- | :---: | :---: | :---: |
| **Time to First Token (Median)** | 1,181 ms | 1,148 ms (short) / 6,707 ms (3.2k ctx) | 2,150 ms |
| **Total Generation Time (Median)** | 2,420 ms | 4,113 ms (short) / 11,717 ms (multi-doc) | 5,420 ms |
| **95th Percentile Total Latency** | 3,850 ms | 12,140 ms | 8,110 ms |
| **Peak VRAM Utilization** | 3,420 MB | 3,680 MB | 3,850 MB |
| **Peak System Memory (RAM)** | 4.8 GB | 5.2 GB | 5.4 GB |

---

## 5. Performance Limitations & Hardware Dependencies

1. **GPU Requirement:** The application requires a dedicated NVIDIA GPU with at least **4 GB VRAM** for interactive generation (~8–14 tokens/sec). On CPU-only fallback, prompt prefill and generation latencies increase by 3x–5x.
2. **Context Prefill Latency:** When retrieving multiple long documents (3,000+ tokens), prompt batch evaluation takes 4–7 seconds before the first token is emitted.
3. **Single-Inference Concurrency:** The local model cannot process concurrent requests in parallel. The `runtime.exclusive()` semaphore serializes requests from Chat, RAG, Vision, and Telegram.

