"""Generate Corrected Claim Evidence Register (CLAIM_EVIDENCE_REGISTER.csv)."""

import csv
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent

claims = [
    {
        "claim_id": "CLAIM-01",
        "category": "Model Architecture",
        "report_claim": "The application employs local Qwen3-VL 4B Instruct in Q4_K_M GGUF format with an 8-bit vision projector for offline generation.",
        "evidence_required": "Files on disk matching catalog SHA-256 and manager status",
        "evidence_found": "Qwen3VL-4B-Instruct-Q4_K_M.gguf (2,497,281,664 B) and mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf (453,974,304 B) exist in AppData/Roaming/Nikola.ai/local-ai/models/qwen3-vl-4b/. manager.installedId() returns 'qwen3-vl-4b'.",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-02",
        "category": "Model Quantization & Legacy Models",
        "report_claim": "Legacy mentions of Tauri, FastAPI, Qwen 1.7B, and 0.6B models exist in earlier drafts.",
        "evidence_required": "Inspection of codebase, catalog.js, and git history",
        "evidence_found": "src/main/local/catalog.js explicitly retires 2B models. RETIRED = ['qwen3-vl-2b']. 1.7B and 0.6B do not exist in catalog. Active model is strictly 4B.",
        "verdict": "VERIFIED (Legacy models refuted; 4B is production standard)"
    },
    {
        "claim_id": "CLAIM-03",
        "category": "Inter-Process Architecture",
        "report_claim": "Bigfoot uses an internal Python JSON-lines standard I/O bridge rather than an HTTP REST/FastAPI microservice.",
        "evidence_required": "Bridge source inspection in src/main/rag/bridge.js and backend/rag/bridge.py",
        "evidence_found": "bridge.js spawns python with stdio: ['pipe', 'pipe', 'pipe'] and exchanges JSON-lines payloads over stdin/stdout. Zero HTTP listening ports opened by Python backend.",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-04",
        "category": "Endpoint Binding & Ports",
        "report_claim": "Local LLM server runs on loopback with randomized ports and per-session bearer tokens.",
        "evidence_required": "Inspection of src/main/local/runtime.js and netstat runtime evidence",
        "evidence_found": "runtime.js invokes freePort() dynamically and passes --host 127.0.0.1 --port <port> --api-key <48-char hex>. Netstat proves loopback-only binding.",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-05",
        "category": "Hybrid Retrieval Superiority",
        "report_claim": "Hybrid RAG outperforms BM25 and Semantic search across all retrieval metrics.",
        "evidence_required": "Independent retrieval benchmark metrics (Recall@K, HitRate@K, MRR, Precision@K)",
        "evidence_found": "Independent audit on 30 docs / 35 queries reveals BM25 achieved HitRate@5 of 100.0% and True Recall@5 of 96.67%, whereas Hybrid RRF achieved HitRate@5 of 96.0% and True Recall@5 of 94.0%. All 5 multi-doc queries achieved 100% recall across BM25, Dense, and Hybrid. Hybrid does NOT beat BM25 overall on this corpus.",
        "verdict": "CONTRADICTED (Claim of universal Hybrid superiority is false)"
    },
    {
        "claim_id": "CLAIM-06",
        "category": "Accuracy vs Faithfulness",
        "report_claim": "Report claims 96.7% accuracy / faithfulness.",
        "evidence_required": "Empirical live QA evaluation distinguishing accuracy (task fulfillment) from faithfulness (absence of hallucination)",
        "evidence_found": "Live evaluation of Qwen3-VL 4B measured: Strict Task Accuracy = 70.0% (7/10); Semantic Accuracy = NOT EVALUATED via automated parser (8/10 manual review); Faithfulness = 80.0% automated / 90.0% manual review; Citation Precision = 100.0% (7/7). Prior report conflated faithfulness with accuracy.",
        "verdict": "PARTIALLY VERIFIED (Terminological conflation corrected)"
    },
    {
        "claim_id": "CLAIM-07",
        "category": "Test Automation Pass Rates",
        "report_claim": "100% of Python tests (120/120) and 100% of live Node.js tests (180/180) pass.",
        "evidence_required": "Raw stdout/stderr execution logs from pytest and npm test",
        "evidence_found": "docs/verification/logs/python_test_results.txt confirms 120/120 pass. docs/verification/logs/node_test_results_live.txt confirms 180/180 pass live. (4 fail only when run in sandboxed Windows containers due to loopback/temp directory policy).",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-08",
        "category": "Telegram Integration Testing",
        "report_claim": "Telegram Assistant is tested for authorization, commands, and file boundaries.",
        "evidence_required": "Test evidence in test/telegram.test.js and live network audit",
        "evidence_found": "All 11 unit/integration tests in test/telegram.test.js pass using mock network transports. Live Telegram long-polling requires a user-supplied bot token and is marked optional in offline environments.",
        "verdict": "PARTIALLY VERIFIED (Functional logic and security verified via integration mocks; live bot depends on user token)"
    },
    {
        "claim_id": "CLAIM-09",
        "category": "Vision / Screen Analysis Local Processing",
        "report_claim": "Screen analysis runs 100% on device using local Qwen3-VL vision projector without cloud transmission.",
        "evidence_required": "Inspection of src/main/local/runtime.js, catalog.js mmproj GGUF, and network traffic",
        "evidence_found": "Runtime passes mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf to llama-server.exe. Zero external image upload endpoints exist in codebase.",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-10",
        "category": "Clean Windows Installation",
        "report_claim": "Bigfoot is certified for clean-machine Windows installation without developer dependencies.",
        "evidence_required": "VM / separate clean machine test run without Node.js or Python on system PATH",
        "evidence_found": "The unpacked Windows build was inspected and its bundled runtime assets were verified. Clean-machine installation testing remains pending.",
        "verdict": "PARTIALLY VERIFIED (Packaged build verified; VM bare-metal installation unexecuted)"
    },
    {
        "claim_id": "CLAIM-11",
        "category": "UI Screenshots Authenticity",
        "report_claim": "The project report contains 16 genuine high-resolution screenshots of the running desktop application.",
        "evidence_required": "Inspection of docs/report-assets/screenshots/ and image metadata",
        "evidence_found": "All 16 screenshots exist at 1619x939 native resolution captured via Electron win.webContents.capturePage() using automated studio runner docs/report-assets/run_electron.js.",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-12",
        "category": "Test Count Deduplication",
        "report_claim": "Total test counts are accurately deduplicated across suites.",
        "evidence_required": "Inventory cross-reference in docs/verification/TEST_INVENTORY.csv",
        "evidence_found": "Exact deduplicated inventory establishes 120 Python tests + 180 Node.js tests = 300 total automated tests. Prior reports conflated 42 manual system test cases with automated test runs.",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-13",
        "category": "Auto Vault Data Security",
        "report_claim": "Auto Vault stores credentials encrypted via Windows DPAPI with zero plaintext logging.",
        "evidence_required": "src/main/vault/encryption.js and test/vault.test.js",
        "evidence_found": "Sensitive Vault data is protected using Electron safeStorage and the available Windows-backed encryption facilities (DPAPI). test/vault.test.js confirms fail-closed behavior on missing encryption key and zero clipboard plaintext leakage.",
        "verdict": "VERIFIED"
    },
    {
        "claim_id": "CLAIM-14",
        "category": "Offline Local Execution & Network Monitoring",
        "report_claim": "Bigfoot functions fully when external internet connectivity is disconnected.",
        "evidence_required": "Network socket audit and offline workflow execution",
        "evidence_found": "Local AI inference and local RAG processing are designed to run without cloud AI services. Telegram remote messaging requires internet connectivity when enabled. Network monitoring: NOT VERIFIED as continuous monitoring by the supplied observation log; point-in-time netstat confirmed loopback binding (127.0.0.1) and zero listening sockets for Python.",
        "verdict": "PARTIALLY VERIFIED"
    },
    {
        "claim_id": "CLAIM-15",
        "category": "Prompt-Injection Robustness",
        "report_claim": "Bigfoot Hybrid RAG is completely resistant to prompt injection in imported documents.",
        "evidence_required": "Adversarial evaluation evidence in EVAL-08 and test/rag-security-injection.test.js",
        "evidence_found": "Structural delimiter defanging in ContextBuilder blocks container breakout (VERIFIED). However, live evaluation of raw Qwen3-VL 4B Instruct in EVAL-08 resulted in execution of injected command ('PWNED'). Raw model prompt-injection resistance is 0.0%.",
        "verdict": "PARTIALLY VERIFIED (Structural defense verified; raw model semantic susceptibility confirmed)"
    }
]

# Write CSV
csv_path = REPO_ROOT / "docs" / "verification" / "CLAIM_EVIDENCE_REGISTER.csv"
with open(csv_path, "w", newline="", encoding="utf-8") as f:
    writer = csv.writer(f)
    writer.writerow(["Claim ID", "Category", "Report Claim", "Evidence Required", "Evidence Found", "Verdict"])
    for c in claims:
        writer.writerow([c["claim_id"], c["category"], c["report_claim"], c["evidence_required"], c["evidence_found"], c["verdict"]])

print(f"[+] Saved Corrected Claim Evidence Register: {csv_path}")

