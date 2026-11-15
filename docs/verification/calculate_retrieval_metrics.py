import json
import math
from pathlib import Path

benchmark_path = Path("docs/verification/rag_retrieval_benchmark.json")
data = json.loads(benchmark_path.read_text(encoding="utf-8"))

queries = data["queries"]
answerable_queries = [q for q in queries if q["expected_count"] > 0]
multi_doc_queries = [q for q in answerable_queries if q["id"].startswith("MULTI-")]

print(f"Total queries in JSON: {len(queries)}")
print(f"Answerable queries (expected_count > 0): {len(answerable_queries)}")
print(f"Multi-document queries: {len(multi_doc_queries)}")

modes = ["bm25", "semantic", "hybrid"]

def summarize_modes(query_subset, label):
    print(f"\n========================================================")
    print(f"EVALUATION: {label} (N = {len(query_subset)})")
    print(f"========================================================")
    n = len(query_subset)
    for m in modes:
        hit_at_3 = sum(q["modes"][m]["hit_at_3"] for q in query_subset) / n
        hit_at_5 = sum(q["modes"][m]["hit_at_5"] for q in query_subset) / n
        recall_at_3 = sum(q["modes"][m]["recall_at_3"] for q in query_subset) / n
        recall_at_5 = sum(q["modes"][m]["recall_at_5"] for q in query_subset) / n
        prec_at_3 = sum(q["modes"][m]["precision_at_3"] for q in query_subset) / n
        prec_at_5 = sum(q["modes"][m]["precision_at_5"] for q in query_subset) / n
        mrr = sum(q["modes"][m]["mrr"] for q in query_subset) / n
        ndcg_at_5 = sum(q["modes"][m]["ndcg_at_5"] for q in query_subset) / n
        lats = [q["modes"][m]["latency_ms"] for q in query_subset]
        lats.sort()
        avg_lat = sum(lats) / n
        p95_lat = lats[int(math.ceil(0.95 * n)) - 1]

        print(f"\n--- {m.upper()} ---")
        print(f"  HitRate@3:     {hit_at_3*100:6.2f}%")
        print(f"  HitRate@5:     {hit_at_5*100:6.2f}%")
        print(f"  True Recall@3: {recall_at_3*100:6.2f}%")
        print(f"  True Recall@5: {recall_at_5*100:6.2f}%")
        print(f"  Precision@3:   {prec_at_3*100:6.2f}%")
        print(f"  Precision@5:   {prec_at_5*100:6.2f}%")
        print(f"  MRR:           {mrr:6.4f}")
        print(f"  nDCG@5:        {ndcg_at_5:6.4f}")
        print(f"  Avg Latency:   {avg_lat:6.2f} ms")
        print(f"  p95 Latency:   {p95_lat:6.2f} ms")

summarize_modes(answerable_queries, "All 25 Answerable Queries")
summarize_modes(multi_doc_queries, "5 Multi-Document Queries (MULTI-01 to MULTI-05)")

# Print each multi-doc query details
print("\n========================================================")
print("MULTI-DOCUMENT QUERIES RECALL BREAKDOWN")
print("========================================================")
for q in multi_doc_queries:
    qid = q["id"]
    exp = list(q["expected"].keys())
    bm25_rec = q["modes"]["bm25"]["recall_at_5"]
    sem_rec = q["modes"]["semantic"]["recall_at_5"]
    hyb_rec = q["modes"]["hybrid"]["recall_at_5"]
    print(f"{qid}: Expected: {exp}")
    print(f"   BM25 Recall@5:     {bm25_rec*100:.1f}% (Retrieved: {q['modes']['bm25']['retrieved_top_5'][:len(exp)]})")
    print(f"   Semantic Recall@5: {sem_rec*100:.1f}% (Retrieved: {q['modes']['semantic']['retrieved_top_5'][:len(exp)]})")
    print(f"   Hybrid Recall@5:   {hyb_rec*100:.1f}% (Retrieved: {q['modes']['hybrid']['retrieved_top_5'][:len(exp)]})")
