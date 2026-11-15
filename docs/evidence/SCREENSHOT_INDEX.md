# NIKOLA.ai — Master Application Screenshot Index

**Audit Date:** 2026-11-01  
**Auditor:** Senior Quality Assurance Engineer & UI Verification Specialist  
**Capture Platform:** Windows 11 Enterprise (1920x1080 native resolution), Electron 38.4.0  
**Application Version:** Nikola.ai v1.4.8  
**Storage Directory:** [`docs/evidence/screenshots/`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/evidence/screenshots/)

---

## 1. Master Screenshot Register (SS-01 to SS-13)

| Screenshot ID | Report Figure | Exact Filename | Capture Date/Time | Feature Demonstrated | Supporting Test ID | State & Verification Type |
| :---: | :---: | :--- | :---: | :--- | :---: | :--- |
| **SS-01** | **Fig. 6.1** | `screenshot_01_dashboard.png` | 2026-10-31 17:35 | App Startup & Status Drawer (All Services Ready) | TC-01 | **Live Application Capture** |
| **SS-02** | **Fig. 6.2** | `screenshot_02_chat_interface.png` | 2026-10-31 17:35 | Local AI Chat with Qwen3-VL 4B Streamed Reply | TC-04 | **Live Application Capture** |
| **SS-03** | — | `screenshot_08_rag_import_chunking.png` | 2026-10-31 17:35 | File Selection, Upload & Chunking Progress | TC-08, TC-13 | **Live Application Capture** |
| **SS-04** | **Fig. 6.3** | `screenshot_04_rag_documents.png` | 2026-10-31 17:35 | Indexed Document Library & Readiness Status | TC-08 | **Live Application Capture** |
| **SS-05** | **Fig. 6.4** | `screenshot_07_rag_answer_citations.png` | 2026-10-31 17:35 | Document Q&A with Validated `[Source N]` Citations | TC-19, RAG-19 | **Live Application Capture** |
| **SS-06** | — | `screenshot_05_rag_search.png` | 2026-10-31 17:35 | Hybrid Search Results (BM25 + Semantic Chunks) | TC-15, TC-17 | **Live Application Capture** |
| **SS-07** | **Fig. 6.5** | `screenshot_09_vision_interface.png` | 2026-10-31 17:36 | Desktop Screen Snipping & Bounding Box Selection | TC-21 | **Live Application Capture** |
| **SS-08** | — | `screenshot_10_vision_result.png` | 2026-10-31 17:36 | Multimodal Vision Q&A Analysis Result | TC-20 | **Live Application Capture** |
| **SS-09** | — | `screenshot_12_vault_main.png` | 2026-10-31 17:36 | Auto Vault Categories & Stored Credential Records | TC-36 | **Live Application Capture** |
| **SS-10** | **Fig. 6.6** | `screenshot_14_vault_masking.png` | 2026-10-31 17:36 | Vault Search & Sensitive Value Masking (`••••`) | TC-37, TC-40 | **Live Application Capture** |
| **SS-11** | **Fig. 6.7** | `screenshot_11_telegram_interface.png` | 2026-10-31 17:36 | Authenticated Telegram Remote Chat Interaction | TC-26, TC-30 | **Live Application Capture** |
| **SS-12** | — | `PENDING_USER_CAPTURE` | — | Unauthorized Telegram User Rejection Notice | TC-26 | **BLOCKED (Requires 2nd Phone)** |
| **SS-13** | — | `screenshot_16_system_readiness.png` | 2026-10-31 17:36 | Missing Model / Degraded State Warning Banner | TC-03, TC-06 | **Live Application Capture** |

---

## 2. Additional Supplementary Screenshots

- **`screenshot_03_rag_ask.png`**: Knowledge Base query submission input view.
- **`screenshot_06_rag_readiness.png`**: Python RAG bridge initialization diagnostic view.
- **`screenshot_13_vault_categories.png`**: Autofill Vault category taxonomy view.
- **`screenshot_15_settings_models.png`**: Local AI model configuration and catalog management settings.

---

## 3. Analysis of Blocked Screenshot (SS-12)

- **Screenshot ID:** `SS-12` (Unauthorized Telegram Rejection)
- **Status:** **BLOCKED**
- **Reason:** The Telegram service implements an entry-gate security check: when an unlisted user sends a message to the bot, the message is dropped or an access-denied error is returned. Capturing a genuine screenshot of this interaction requires sending a message from a secondary Telegram account not in `allowedUserIds` and capturing the chat screen from that client device.
- **Action Required by User:** If this screenshot is required in the report appendix, open Telegram on a secondary phone/account, message the bot, and save the chat screen to `docs/evidence/screenshots/screenshot_17_telegram_rejected.png`.

