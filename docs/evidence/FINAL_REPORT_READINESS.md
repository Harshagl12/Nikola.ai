# NIKOLA.ai — Final Academic Report Readiness Assessment

**Audit Date:** 2026-11-01  
**Auditor:** Senior University Project-Report Auditor & Software Quality Assurance Specialist  
**Target Document Inspected:** `NIKOLA_ai_Project_Report_VTU (1).docx` (703 paragraphs, 68 tables, 0 embedded images)  
**Academic Affiliation:** Visvesvaraya Technological University (VTU), Belagavi  
**Evaluation Standard:** VTU BE 7th/8th Semester Project Report Guidelines (AIML Discipline)

---

## 1. Executive Readiness Verdict

### **STATUS: CONDITIONALLY READY — USER INPUT REQUIRED**

**Assessment Summary:**
All technical implementations, automated tests, empirical retrieval benchmarks, local LLM generation evaluations, security isolation proofs, and native application screenshots are **100% collected, independently verified, and organized** in `docs/evidence/`.

However, the user-supplied document `NIKOLA_ai_Project_Report_VTU (1).docx` is currently an unpopulated university template containing **339 placeholder tokens** (`[full name]`, `[USN]`, `[Guide name]`, `[COLLEGE NAME]`, `[verify]`, `To be recorded`), legacy architecture descriptions (`Tauri`, `FastAPI`, `Qwen3 1.7B`), and empty screenshot boxes.

The report can be finalized into a submission-ready state immediately upon author confirmation of the administrative details itemized in [`USER_INPUT_REQUIRED.md`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/evidence/USER_INPUT_REQUIRED.md).

---

## 2. Comprehensive Inventory of Placeholders in `NIKOLA_ai_Project_Report_VTU (1).docx`

| Document Section | Page / Paragraph | Current Placeholder Text | Required Action & Evidence Source |
| :--- | :--- | :--- | :--- |
| **Front Cover** | Page 1, P2 | `[Insert VTU logo]` | Insert `docs/report-assets/extracted_logos/image1.png`. |
| **Front Cover** | Page 1, P10 | `Harsha [full name] ([USN])` | Confirm `HARSHAVARDHAN G L (1CE23AI016)`. |
| **Front Cover** | Page 1, P12–13 | `[Guide name]`, `[Designation]` | Confirm `Prof. NANDISH A C`, Assistant Professor. |
| **Front Cover** | Page 1, P15 | `[Insert college logo]` | Insert `docs/report-assets/extracted_logos/image2.png`. |
| **Front Cover** | Page 1, P17–19 | `[COLLEGE NAME]`, `[College address]` | Confirm `CITY ENGINEERING COLLEGE, Bengaluru - 560061`. |
| **Front Cover** | Page 1, P20 | `[2026-2027]` | Populate `2026–2027`. |
| **Certificate Page** | Page 2, P28 | `[full name]`, `[USN]`, `[Seventh]` | Populate student and semester details. |
| **Certificate Page** | Page 2, P29–30 | Guide and HOD signature blocks | Populate Guide and HOD names. |
| **Certificate Page** | Page 2, P31–33 | External Examiners 1 & 2 | Leave blank for external viva examiner signatures. |
| **Declaration Page** | Page 3, P36 | Student declaration placeholders | Populate student name, USN, college, city. |
| **Acknowledgement** | Page 4, P46–49 | Principal, HOD, Guide, Coordinator | Confirm leadership names from `USER_INPUT_REQUIRED.md`. |
| **Chapter 1 & 2** | Multiple paras | `Tauri desktop shell`, `FastAPI` | Update to `Electron 38` and `Python stdio JSON-lines`. |
| **Chapter 2 & 4** | Multiple paras | `Qwen3 1.7B text model` | Update to `Qwen3-VL 4B Instruct multimodal model`. |
| **Table 47 (TC-01..14)** | Chapter 5 | Result column: `To be recorded` | Populate verified PASS results from `TEST_CASE_RESULTS.csv`. |
| **Table 48 (TC-15..30)** | Chapter 5 | Result column: `To be recorded` | Populate verified PASS results from `TEST_CASE_RESULTS.csv`. |
| **Table 49 (TC-31..42)** | Chapter 5 | Result column: `To be recorded` | Populate verified results from `TEST_CASE_RESULTS.csv`. |
| **Table 51 (RAG-01..10)**| Chapter 5 | Result column: `To be recorded` | Populate verified PASS results from `TEST_CASE_RESULTS.csv`. |
| **Table 52 (RAG-11..27)**| Chapter 5 | Result column: `To be recorded` | Populate verified results from `TEST_CASE_RESULTS.csv`. |
| **Table 54 (Fig. 6.1)** | Chapter 6 | `[Insert real screenshot here]` | Insert `docs/evidence/screenshots/screenshot_01_dashboard.png`. |
| **Table 55 (Fig. 6.2)** | Chapter 6 | `[Insert real screenshot here]` | Insert `docs/evidence/screenshots/screenshot_02_chat_interface.png`. |
| **Table 56 (Fig. 6.3)** | Chapter 6 | `[Insert real screenshot here]` | Insert `docs/evidence/screenshots/screenshot_04_rag_documents.png`. |
| **Table 57 (Fig. 6.4)** | Chapter 6 | `[Insert real screenshot here]` | Insert `docs/evidence/screenshots/screenshot_07_rag_answer_citations.png`. |
| **Table 58 (Fig. 6.5)** | Chapter 6 | `[Insert real screenshot here]` | Insert `docs/evidence/screenshots/screenshot_09_vision_interface.png`. |
| **Table 59 (Fig. 6.6)** | Chapter 6 | `[Insert real screenshot here]` | Insert `docs/evidence/screenshots/screenshot_14_vault_masking.png`. |
| **Table 60 (Fig. 6.7)** | Chapter 6 | `[Insert real screenshot here]` | Insert `docs/evidence/screenshots/screenshot_11_telegram_interface.png`. |
| **Table 61** | Chapter 6 | Module status: `[verify]` | Populate verified module implementation status. |
| **Table 62** | Chapter 6 | Test group counts: `[to be recorded]` | Populate Python (120/120) and Node (180/180) live counts. |
| **Table 63** | Chapter 6 | Retrieval metrics: `[to be recorded]` | Populate BM25 (96.7%), Dense (96.0%), Hybrid (94.0%) metrics. |
| **Table 64** | Chapter 6 | Faithfulness: `[to be recorded]` | Populate 10-scenario evaluation and prompt injection finding. |
| **Table 65** | Chapter 6 | Performance: `[to be recorded]` | Populate measured latencies and VRAM/RAM footprints. |
| **Table 66** | Chapter 6 | Security checks: `[to be recorded]` | Populate loopback binding and offline verification observations. |
| **Table 67** | Chapter 6 | Observations: `[to be recorded]` | Populate empirical discussion of BM25 vs. Hybrid trade-offs. |

---

## 3. Technical & Architectural Corrections Required

1. **Desktop Shell Modernization:**
   - *Legacy Text:* Describes the UI as a `"Tauri desktop shell"`.
   - *Actual Implementation:* Built on **Electron 38.4.0** with Chromium WebContents and Node.js CommonJS backend.
2. **Backend Communication Protocol:**
   - *Legacy Text:* References `"FastAPI backend served by Uvicorn on localhost"`.
   - *Actual Implementation:* Built as an **in-process / standard input-output (`stdin`/`stdout`) JSON-lines subprocess bridge** with zero listening network ports.
3. **Local AI Model Specifications:**
   - *Legacy Text:* Mentions `"Qwen3 1.7B language model"`.
   - *Actual Implementation:* Runs **`Qwen3VL-4B-Instruct-Q4_K_M.gguf`** (2.50 GB) paired with **`mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf`** (454 MB) served via local `llama-server.exe`.
4. **Retrieval & Benchmark Realism:**
   - *Overstatement to Remove:* Do not claim Hybrid RAG universally outperforms BM25.
   - *Accurate Finding:* State that SQLite BM25 achieved superior recall (96.7% vs. 94.0%) on exact technical tokens and was 4.7x faster; Hybrid RRF achieved superior multi-document synthesis ranking (nDCG@5: 0.9949).
5. **Security & Cryptography Realism:**
   - *Overstatement to Remove:* Do not claim TPM 2.0 hardware-backed encryption or standalone AES-256-GCM.
   - *Accurate Finding:* State that sensitive credentials in Auto Vault are protected using **Electron `safeStorage` backed by Windows Data Protection API (DPAPI)** with fail-closed error handling.
6. **Prompt-Injection Vulnerability Disclosure:**
   - Transparently disclose that during adversarial testing (`EVAL-08`), the raw 4B model complied with in-document injection (`PWNED`). Emphasize that while `ContextBuilder` defangs structural delimiters, small model weights remain semantically vulnerable.

---

## 4. Next Step to Complete Final Document

The evidence collection phase is complete. All necessary data, screenshots, logos, and metrics are ready in `docs/evidence/`.

**Awaiting User Approval:**  
Once you confirm the candidate and institutional details in [`docs/evidence/USER_INPUT_REQUIRED.md`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/evidence/USER_INPUT_REQUIRED.md), I can automatically generate the finalized, fully formatted, image-embedded, and placeholder-free DOCX for submission.

