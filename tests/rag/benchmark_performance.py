"""Phase 7E — Performance and Resource Benchmark for Bigfoot Hybrid RAG.

Measures:
- Cold vs Warm bridge startup
- Cold vs Warm embedding initialization & inference
- Indexing throughput across 10, 50, and 100 documents
- BM25 vs Semantic vs Hybrid retrieval latencies
- Context preparation latency
- Python process memory (RSS)
- SQLite database file size growth
"""

import os
from pathlib import Path
import shutil
import sys
import tempfile
import time

# Ensure repository root is on sys.path
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import psutil
import numpy as np

from backend.rag.config import RAGConfig
from backend.rag.database import RAGDatabase
from backend.rag.document_indexer import DocumentIndexer
from backend.rag.embedding_model import EmbeddingEngine, get_embedding_engine
from backend.rag.hybrid_retriever import HybridRetriever
from backend.rag.keyword_retriever import KeywordRetriever
from backend.rag.processor import DocumentProcessor
from backend.rag.semantic_retriever import SemanticRetriever
from backend.rag.vector_store import VectorStore
from backend.rag.context_builder import ContextBuilder


def generate_synthetic_documents(target_dir: Path, count: int) -> list[Path]:
    target_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    topics = [
        "Distributed database consensus and Raft log replication",
        "OAuth 2.0 PKCE security protocols and token rotation",
        "Linux kernel memory management and OOM killer heuristics",
        "Quantization trade-offs in GGUF LLM models using Q4_K_M",
        "Full-text search inverted indexing using SQLite FTS5 BM25",
        "Real-time event streaming architectures with Kafka and Flink",
        "Zero-trust network access and Mutual TLS certificate rotation",
        "Web browser rendering pipelines, DOM trees, and CSS box models",
        "Microservice fault tolerance, circuit breakers, and rate limits",
        "AES-256-GCM symmetric encryption with Argon2id key derivation",
    ]
    for i in range(count):
        topic = topics[i % len(topics)]
        content = (
            f"Technical Specification Document {i + 1}: {topic}.\n\n"
            f"Section 1: Architectural Foundations\n"
            f"This operational paper details the implementation requirements for {topic}.\n"
            f"Engineers must ensure compliance with enterprise standards and data retention mandates.\n\n"
            f"Section 2: Concurrency and Performance Characteristics\n"
            f"Under sustained workloads with over 10,000 requests per second, the pipeline balances memory pressure.\n"
            f"Buffer pools are pinned in memory while background flushes commit to persistent storage every 500ms.\n\n"
            f"Section 3: Failure Modes and Disaster Recovery\n"
            f"If an unexpected node outage occurs, heartbeat timeouts of 3,000 milliseconds trigger failover election.\n"
            f"Audit log identifier SEC-RECORD-{i:05d} tracks the lifecycle of this system component.\n"
        )
        file_path = target_dir / f"doc_{i + 1:03d}.txt"
        file_path.write_text(content, encoding="utf-8")
        paths.append(file_path)
    return paths


def run_performance_benchmarks():
    results = {}
    proc = psutil.Process(os.getpid())

    # 1. Cold vs Warm Embedding Initialization
    t0 = time.perf_counter()
    config = RAGConfig()
    engine_cold = EmbeddingEngine(model_dir=config.model_dir)
    results["cold_embedding_init_ms"] = round((time.perf_counter() - t0) * 1000.0, 2)

    t0 = time.perf_counter()
    engine_warm = get_embedding_engine(config.model_dir)
    results["warm_embedding_init_ms"] = round((time.perf_counter() - t0) * 1000.0, 2)

    # 2. Embedding Inference Latency (Single vs Batch)
    sample_text = "What encryption standards are enforced for customer data at rest?"
    t0 = time.perf_counter()
    for _ in range(20):
        engine_warm.embed_text(sample_text)
    results["warm_single_embed_ms"] = round(((time.perf_counter() - t0) / 20.0) * 1000.0, 2)

    batch_samples = [f"Technical query {i}: {sample_text}" for i in range(16)]
    t0 = time.perf_counter()
    engine_warm.embed_batch(batch_samples)
    results["warm_batch_16_embed_ms"] = round((time.perf_counter() - t0) * 1000.0, 2)

    # 3. Scaling Evaluation Across 10, 50, and 100 Documents
    scaling_results = {}
    for count in [10, 50, 100]:
        temp_dir = Path(tempfile.mkdtemp(prefix=f"rag_perf_{count}_"))
        db_path = temp_dir / "perf.db"
        docs_dir = temp_dir / "docs"

        cfg = RAGConfig(db_path=str(db_path), model_dir=config.model_dir)
        db = RAGDatabase(cfg)
        vs = VectorStore(db, expected_dimensions=engine_warm.dimensions)
        indexer = DocumentIndexer(database=db, embedding_engine=engine_warm, vector_store=vs)
        kw = KeywordRetriever(db, cfg)
        sem = SemanticRetriever(db, engine_warm, vs, cfg)
        hyb = HybridRetriever(kw, sem, cfg)
        cb = ContextBuilder(cfg)

        doc_paths = generate_synthetic_documents(docs_dir, count)

        # Measure indexing
        t0 = time.perf_counter()
        total_chunks = 0
        for p in doc_paths:
            res = indexer.index_file(p)
            total_chunks += res.chunk_count
        indexing_total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        indexing_per_doc_ms = round(indexing_total_ms / count, 2)

        # Measure retrieval latencies over 10 trials
        test_query = "What is the failover election timeout and heartbeat duration?"
        bm25_times, sem_times, hyb_times, prep_times = [], [], [], []

        for _ in range(10):
            t_s = time.perf_counter()
            kw_res = kw.search(test_query, limit=10)
            bm25_times.append((time.perf_counter() - t_s) * 1000.0)

            t_s = time.perf_counter()
            sem_res = sem.search(test_query, limit=10)
            sem_times.append((time.perf_counter() - t_s) * 1000.0)

            t_s = time.perf_counter()
            hyb_res = hyb.search(test_query, limit=10)
            hyb_times.append((time.perf_counter() - t_s) * 1000.0)

            t_s = time.perf_counter()
            ctx = cb.build_context(hyb_res.results)
            prep_times.append((time.perf_counter() - t_s) * 1000.0)

        db_size_kb = round(db_path.stat().st_size / 1024.0, 1)
        rss_mb = round(proc.memory_info().rss / (1024.0 * 1024.0), 1)

        scaling_results[count] = {
            "doc_count": count,
            "chunk_count": total_chunks,
            "indexing_total_ms": indexing_total_ms,
            "indexing_per_doc_ms": indexing_per_doc_ms,
            "bm25_avg_ms": round(float(np.mean(bm25_times)), 2),
            "semantic_avg_ms": round(float(np.mean(sem_times)), 2),
            "hybrid_avg_ms": round(float(np.mean(hyb_times)), 2),
            "context_prep_avg_ms": round(float(np.mean(prep_times)), 2),
            "db_size_kb": db_size_kb,
            "rss_mb": rss_mb,
        }

        shutil.rmtree(temp_dir, ignore_errors=True)

    results["scaling"] = scaling_results
    return results


if __name__ == "__main__":
    print("Executing Phase 7E Performance & Resource Benchmarks...")
    res = run_performance_benchmarks()
    import json
    out_file = Path("docs/reports/performance_benchmark_results.json")
    out_file.write_text(json.dumps(res, indent=2), encoding="utf-8")

    print("\n=========================================================================")
    print("PHASE 7E PERFORMANCE BENCHMARK RESULTS")
    print("=========================================================================")
    print(f"Cold Embedding Init:       {res['cold_embedding_init_ms']} ms")
    print(f"Warm Embedding Init:       {res['warm_embedding_init_ms']} ms")
    print(f"Single Embed Inference:    {res['warm_single_embed_ms']} ms")
    print(f"Batch-16 Embed Inference:  {res['warm_batch_16_embed_ms']} ms")
    print("-------------------------------------------------------------------------")
    print(f"{'Corpus Size':<12} | {'Chunks':<8} | {'Index/Doc':<10} | {'BM25':<8} | {'Semantic':<10} | {'Hybrid':<8} | {'DB Size':<10} | {'RSS Memory':<10}")
    print("-" * 88)
    for count, data in res["scaling"].items():
        print(
            f"{count:<12} | {data['chunk_count']:<8} | {data['indexing_per_doc_ms']} ms    | "
            f"{data['bm25_avg_ms']} ms  | {data['semantic_avg_ms']} ms   | {data['hybrid_avg_ms']} ms | "
            f"{data['db_size_kb']} KB    | {data['rss_mb']} MB"
        )
    print("=========================================================================")
    print(f"Report written to: {out_file}")

