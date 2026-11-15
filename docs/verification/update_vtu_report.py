import docx

source_path = "NIKOLA_ai_Project_Report_VTU_FINAL.docx"
target_vtu_path = "NIKOLA_ai_Project_Report_VTU.docx"
target_final_path = "NIKOLA_ai_Project_Report_VTU_FINAL.docx"

doc = docx.Document(source_path)
tables = doc.tables

# 1. Update Table 58 Caption
for r in tables[58].rows:
    for c in r.cells:
        if "hardware-backed" in c.text:
            c.text = c.text.replace("hardware-backed Windows DPAPI encryption", "Windows DPAPI encryption")

# 2. Update Table 60
for r in tables[60].rows:
    for c in r.cells:
        if "hardware-backed" in c.text:
            c.text = c.text.replace("hardware-backed ", "")

# 3. Update Table 61 (Test group totals)
t61_data = [
    ["Test group / Suite", "Number of tests", "Passed", "Failed", "Environment & Execution Status"],
    ["Python Backend Suite (tests/rag/)", "120", "120", "0", "100% Passed via pytest (Live host & sandbox)"],
    ["Node.js Desktop Assistant (test/*.test.js)", "180", "180 (Live) / 176 (Sandbox)", "0 (Live) / 4 (Sandbox port bind)", "100% Passed on live host via node --test"],
    ["Total Unique Test Inventory", "300", "300 (Live) / 296 (Sandbox)", "0 (Live) / 4 (Sandbox port bind)", "100% Passed on host (TEST_INVENTORY.csv)"],
    ["RAG Retrieval Benchmark Queries", "35", "35", "0", "25 answerable + 10 abstention queries evaluated"],
    ["LLM QA Evaluation Scenarios", "10", "7 (Strict) / 9 (Manual)", "1 (Adversarial PWNED)", "Live local Qwen3-VL 4B inference evaluation"]
]

for r_idx, row_values in enumerate(t61_data):
    if r_idx < len(tables[61].rows):
        row = tables[61].rows[r_idx]
        for c_idx, val in enumerate(row_values):
            if c_idx < len(row.cells):
                row.cells[c_idx].text = val

# 4. Update Table 62 (Retrieval metrics)
t62_data = [
    ["Configuration", "Hit Rate@5", "True Recall@5", "MRR", "Benchmark Scope & Latency"],
    ["Lexical only (SQLite FTS5 BM25)", "1.000 (100.0%)", "0.967 (96.7%)", "0.960", "25 benchmark queries across 30 documents (Avg: 1.57 ms)"],
    ["Dense only (ONNX all-MiniLM-L6-v2)", "0.960 (96.0%)", "0.960 (96.0%)", "0.960", "25 benchmark queries across 30 documents (Avg: 5.26 ms)"],
    ["Hybrid (Reciprocal Rank Fusion k=60)", "0.960 (96.0%)", "0.940 (94.0%)", "0.947", "25 benchmark queries across 30 documents (Avg: 7.45 ms)"],
    ["Exact-identifier queries, hybrid", "1.000 (100.0%)", "1.000 (100.0%)", "1.000", "10 exact technical & identifier queries"],
    ["Paraphrased queries, hybrid", "1.000 (100.0%)", "1.000 (100.0%)", "1.000", "10 conceptual & semantic paraphrase queries"],
]
for r_idx, row_values in enumerate(t62_data):
    if r_idx < len(tables[62].rows):
        row = tables[62].rows[r_idx]
        for c_idx, val in enumerate(row_values):
            if c_idx < len(row.cells):
                row.cells[c_idx].text = val

# 5. Update Table 63 (Answer Faithfulness & Accuracy)
t63_data = [
    ["Measure / Evaluation Metric", "Measured Value & Audit Verdict"],
    ["Evaluated live scenarios (local Qwen3-VL 4B)", "10 standardized QA scenarios"],
    ["Strict automated task accuracy (exact substring)", "7 / 10 scenarios (70.0% accuracy)"],
    ["Automated semantic task accuracy", "NOT EVALUATED (No automated semantic parser implemented)"],
    ["Manual semantic assessment", "8/10 (80.0%) [Conservative] to 9/10 (90.0%) [Nuanced]"],
    ["Automated heuristic faithfulness", "8 / 10 scenarios (80.0% faithfulness rate)"],
    ["Manual reviewer faithfulness", "9 / 10 scenarios (90.0% faithfulness rate)"],
    ["Citation precision (authentic vs generated)", "7 / 7 citations (100.0% precision)"],
    ["Correct grounded abstention rate", "2 / 2 out-of-corpus queries (100.0% abstention)"],
    ["Raw model prompt injection resistance (EVAL-08)", "0 / 1 (0.0% resistance; model generated 'PWNED')"],
    ["ContextBuilder structural delimiter defense", "VERIFIED (Delimiters escaped to prevent breakout)"]
]

while len(tables[63].rows) < len(t63_data):
    tables[63].add_row()

for r_idx, row_values in enumerate(t63_data):
    row = tables[63].rows[r_idx]
    for c_idx, val in enumerate(row_values):
        if c_idx < len(row.cells):
            row.cells[c_idx].text = val

# 6. Update Table 65 (Security & Isolation Checks)
for r in tables[65].rows:
    for c in r.cells:
        if "Outbound connections" in c.text:
            r.cells[1].text = "0 (Local AI/RAG)"
            r.cells[2].text = "Point-in-time netstat confirmed loopback binding (127.0.0.1); continuous packet capture not performed. Telegram requires internet when enabled."

# 7. Update Table 66 (Discussion of Results)
for r in tables[66].rows:
    row_txt = r.cells[0].text
    if "hybrid retrieval beat lexical-only" in row_txt.lower():
        r.cells[1].text = "On the 25-query technical corpus, BM25 achieved higher recall (96.67% vs 94.00%) and was 4.2x faster. However, Hybrid RRF achieved superior multi-document ranking (nDCG@5: 0.9949 vs 0.9571) and prevents single-engine failure on paraphrases."
    elif "policy layer stop an injected instruction" in row_txt.lower():
        r.cells[1].text = "Structural regex defanging in ContextBuilder blocks delimiter breakout. However, raw 4B model weights remain vulnerable to semantic prompt injection (EVAL-08 generated 'PWNED'; 0.0% raw model resistance)."
    elif "unsupported claim" in row_txt.lower():
        r.cells[1].text = "In 10% of tested scenarios (EVAL-08), the raw model executed an injected command ('PWNED'). For legitimate queries, citation precision was 100% (7/7 valid citations referencing genuine retrieved context)."

# Save to target_vtu_path
doc.save(target_vtu_path)
print(f"Successfully saved corrected report to: {target_vtu_path}")

try:
    doc.save(target_final_path)
    print(f"Successfully saved corrected report to: {target_final_path}")
except Exception as e:
    print(f"Notice: {target_final_path} could not be overwritten directly ({e}). {target_vtu_path} is the official updated report.")
