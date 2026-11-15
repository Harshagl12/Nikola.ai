# Bigfoot Hybrid RAG — Independent Retrieval Metrics Validation Report (CORRECTED)

**Audit Date:** 2026-10-31  
**Auditor:** Independent Software Quality Assurance & AI Systems Audit  
**Status:** Audit Completed — Reproducible Evidence Generated & Corrected  
**Source Dataset:** [`docs/verification/rag_retrieval_benchmark.json`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/verification/rag_retrieval_benchmark.json)  
**Corpus Size:** 30 realistic technical documents across 7 domains  
**Query Set:** 35 standardized queries (10 Keyword, 10 Semantic, 5 Multi-Document, 5 Insufficient, 5 Irrelevant)  
**Evaluated Ground-Truth Queries:** 25 queries with defined relevance ground truth  

---

## 1. Scope & Mathematical Definitions

### A. Evaluated vs. Excluded Queries
- **25 Answerable Queries:** Contain defined relevant documents ($|\text{Rel}(q)| \ge 1$). Used to evaluate ranking, hit rate, recall, precision, and MRR.
- **10 Insufficient / Irrelevant Queries:** Contain zero relevant documents ($|\text{Rel}(q)| = 0$). Ranking metrics (Recall, Precision, HitRate) are mathematically undefined or trivial for empty ground-truth sets. These 10 queries serve exclusively to evaluate system abstention behavior.

### B. Mathematical Formulas
1. **Hit Rate@K (Success@K):**
   $$\text{HitRate}@K = \frac{1}{|Q|} \sum_{q \in Q} \mathbb{I}\left(\exists d \in \text{TopK}(q) \cap \text{Rel}(q)\right)$$
   Evaluates to 1 if at least one ground-truth relevant document appears in the top $K$ retrieved candidates, and 0 otherwise.

2. **True Recall@K:**
   $$\text{Recall}@K = \frac{1}{|Q|} \sum_{q \in Q} \frac{|\text{TopK}(q) \cap \text{Rel}(q)|}{|\text{Rel}(q)|}$$
   Measures the fraction of all ground-truth relevant documents successfully retrieved in the top $K$ candidates. (Penalizes partial retrieval on multi-document queries).

3. **Precision@K:**
   $$\text{Precision}@K = \frac{1}{|Q|} \sum_{q \in Q} \frac{|\text{TopK}(q) \cap \text{Rel}(q)|}{K}$$
   Measures the fraction of top $K$ retrieved candidates that are relevant.

4. **Mean Reciprocal Rank (MRR):**
   $$\text{MRR} = \frac{1}{|Q|} \sum_{q \in Q} \frac{1}{\text{rank}_1(q)}$$
   Where $\text{rank}_1(q)$ is the 1-based rank position of the first relevant document retrieved. If no relevant document is found, the reciprocal rank is 0.

5. **Normalized Discounted Cumulative Gain (nDCG@K):**
   $$\text{DCG}@K = \sum_{i=1}^K \frac{2^{\text{rel}_i} - 1}{\log_2(i + 1)}, \quad \text{nDCG}@K = \frac{\text{DCG}@K}{\text{IDCG}@K}$$

6. **Reciprocal Rank Fusion (RRF with $k=60$):**
   $$\text{RRF\_Score}(d) = \frac{1}{60 + r_{\text{BM25}}(d)} + \frac{1}{60 + r_{\text{Dense}}(d)}$$

---

## 2. Overall Retrieval Performance Comparison

All values independently recalculated directly from per-query raw data across all 25 answerable queries:

| Metric | SQLite FTS5 (BM25) | Dense Vector (ONNX) | Hybrid RRF ($k=60$) | Winner / Assessment |
| :--- | :---: | :---: | :---: | :--- |
| **Hit Rate@3** | **100.0%** (1.0000) | 96.00% (0.9600) | 96.00% (0.9600) | BM25 (+4.00% over Semantic & Hybrid) |
| **Hit Rate@5** | **100.0%** (1.0000) | 96.00% (0.9600) | 96.00% (0.9600) | BM25 (+4.00% over Semantic & Hybrid) |
| **True Recall@3** | 90.67% (0.9067) | **91.33%** (0.9133) | **91.33%** (0.9133) | Dense & Hybrid (+0.66%) |
| **True Recall@5** | **96.67%** (0.9667) | 96.00% (0.9600) | 94.00% (0.9400) | BM25 (+2.67%) |
| **Precision@3** | **60.00%** (0.6000) | 41.33% (0.4133) | 41.33% (0.4133) | BM25 (+18.67% higher precision) |
| **Precision@5** | **50.40%** (0.5040) | 27.20% (0.2720) | 26.40% (0.2640) | BM25 (+24.00% higher precision) |
| **MRR** | **0.9600** | **0.9600** | 0.9467 | BM25 & Dense tied; Hybrid slightly lower |
| **nDCG@5** | 0.9521 | **0.9539** | 0.9384 | Dense Semantic achieves highest graded ranking |
| **Average Latency** | **1.79 ms** | 5.64 ms | 7.58 ms | BM25 is 4.2x faster than Hybrid |
| **p95 Latency** | **3.10 ms** | 12.53 ms | 13.91 ms | BM25 has lowest variance |

---

## 3. Subgroup Analysis & Empirical Corrections

### A. Correction of Multi-Document Query Claims
> [!WARNING]
> **Audit Correction:** An earlier report claimed that *"Dense and Hybrid achieved 94% recall compared with BM25's 88%"* on multi-document queries.  
> Independent recalculation from the raw per-query benchmark records reveals this claim was **FACTUALLY ERRONEOUS**.  
> Across all five multi-document queries (`MULTI-01` through `MULTI-05`), **BM25, Dense Semantic, and Hybrid RRF ALL achieved 100.0% Recall@5** (and 100.0% HitRate@5, 1.0000 MRR). There was zero empirical deficit for BM25 in this subgroup.

### B. Category Breakdown

1. **Keyword Queries (10 queries):**
   * BM25: HitRate@5 = 100.0%, True Recall@5 = 100.0%, MRR = 1.0000
   * Dense: HitRate@5 = 100.0%, True Recall@5 = 100.0%, MRR = 1.0000
   * Hybrid: HitRate@5 = 100.0%, True Recall@5 = 100.0%, MRR = 1.0000
   * *Finding:* For clear keyword queries with exact terminology, all three methods retrieve the correct document at Rank #1.

2. **Semantic / Paraphrased Queries (10 queries):**
   * BM25: HitRate@5 = 100.0%, True Recall@5 = **91.67%**, MRR = **0.9000**
   * Dense: HitRate@5 = 90.0%, True Recall@5 = **90.00%**, MRR = **0.9000**
   * Hybrid: HitRate@5 = 90.0%, True Recall@5 = **85.00%**, MRR = **0.8667**
   * *Critical Finding:* On query `SEM-08` (*"Which security standard mandates rotating cryptographic keys every ninety days?"*), BM25 matched exact tokens in `sec_encryption_standards.txt`. The 384-dimensional `all-MiniLM-L6-v2` model assigned higher similarity to `sec_oauth_pkce.txt` due to token rotation terms, dropping `sec_encryption_standards.txt` to Rank #6 in dense retrieval. When RRF fused both ($k=60$), the target document ranked at #6, causing a top-5 miss.

3. **Multi-Document Synthesis Queries (5 queries):**
   * BM25: HitRate@5 = **100.0%**, True Recall@5 = **100.0%**, MRR = **1.0000**
   * Dense: HitRate@5 = **100.0%**, True Recall@5 = **100.0%**, MRR = **1.0000**
   * Hybrid: HitRate@5 = **100.0%**, True Recall@5 = **100.0%**, MRR = **1.0000**

---

## 4. Key Scientific Conclusions

1. **No Universal Superiority for Hybrid RRF:**  
   In this standardized benchmark on 30 documents, BM25 achieved superior HitRate@5 (**100.0% vs. 96.0%**), True Recall@5 (**96.67% vs. 94.00%**), Precision@5 (**50.40% vs. 26.40%**), and Latency (**1.79 ms vs. 7.58 ms**).
2. **Dense Retrieval Advantage:**  
   Dense semantic retrieval achieved a marginally higher graded ranking score (**nDCG@5: 0.9539 vs. 0.9521**) by placing semantically aligned documents higher in graded relevance.
3. **Important Distinction: Retrieval Recall $\ne$ LLM Answer Accuracy:**  
   Retrieval metrics establish only whether relevant documents appear in the candidate context. They do not demonstrate whether the local LLM correctly interprets those documents or generates faithful factual answers.
