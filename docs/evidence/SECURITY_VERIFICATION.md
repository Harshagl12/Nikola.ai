# NIKOLA.ai — Independent Security, Privacy & Cryptographic Verification

**Audit Date:** 2026-11-01  
**Auditor:** Senior Software Security Architect & Cryptographic Auditor  
**Scope:** Electron IPC Boundaries, Windows DPAPI Storage, Local Runtime Authentication, Network Socket Inspection, and Adversarial Ingestion Defenses.  
**Target Document:** `NIKOLA_ai_Project_Report_VTU (1).docx` (Section 4.4, Section 5.3, Table 65).

---

## 1. Electron Process Architecture & Isolation Audit

| Security Boundary | Configured Setting | Source Code Location | Verification Status |
| :--- | :---: | :--- | :---: |
| **Context Isolation** | `contextIsolation: true` | `src/main/windows.js:33` | **VERIFIED (Enforced)** |
| **Node Integration** | `nodeIntegration: false` | `src/main/windows.js:32` | **VERIFIED (Enforced)** |
| **Renderer Sandbox** | `sandbox: true` | `src/main/windows.js:34` | **VERIFIED (Enforced)** |
| **Preload API Exposure** | Whitelisted methods only | `src/main/preload.js:15` | **VERIFIED (Enforced)** |
| **Direct Node `require` in UI** | Denied (Undefined in DOM) | Tested in `test/core.test.js` | **VERIFIED (Enforced)** |

**Audit Finding:** The Chromium renderer process is strictly isolated. The UI cannot invoke system calls, spawn child processes, or access the host filesystem directly.

---

## 2. IPC Boundaries & Path Traversal Protections

1. **Native File Selection:** The renderer cannot pass arbitrary filesystem paths to the backend; all file selection triggers `dialog.showOpenDialog()` inside the Electron Main process (`src/main/rag/documents.js`).
2. **Directory Boundary Validation:** `backend/rag/processor.py` and `src/main/telegram/files.js` validate physical target paths using `os.path.realpath()`. Path traversal attempts (`../`, `..\`, root drives) are rejected with `AccessDeniedError`.
3. **File Size & Type Caps:** Hard ceiling of **50 MB** enforced across all document and Telegram file uploads. Executable and script extensions (`.exe`, `.dll`, `.bat`, `.ps1`, `.cmd`, `.sh`, `.vbs`) are rejected prior to parsing.

---

## 3. Cryptography, Vault Persistence & Credential Protection

1. **Windows DPAPI Integration:** Sensitive Vault records are protected using **Electron `safeStorage`** backed by the **Windows Data Protection API (DPAPI)**. Standalone AES-256-GCM and TPM 2.0 hardware binding are not implemented and must not be claimed.
2. **Fail-Closed Architecture:** If `safeStorage.isEncryptionAvailable()` returns false, the Vault immediately throws `EncryptionUnavailableError` and refuses to persist credentials in plaintext (`src/main/vault/encryption.js`).
3. **Clipboard Protection:** When copying credentials from Auto Vault, the decrypted value is passed directly to `clipboard.writeText()` without emitting log messages.
4. **Secret Redaction:** Bot tokens, chat IDs, and encryption keys are masked using `redactSecret()` before being logged or displayed in UI settings (`test/telegram.test.js`).

---

## 4. Local AI Runtime Isolation & Network Observations

1. **Loopback-Only Service Binding:** `llama-server.exe` binds strictly to `127.0.0.1` (IPv4 loopback) on an ephemeral randomized port. External incoming connections on local network interfaces are denied by Windows network stack.
2. **Per-Session Bearer Authentication:** Every spawned runtime instance generates a 48-character hexadecimal API token passed via `Authorization: Bearer <key>`. Requests without this token return HTTP 401.
3. **Python Bridge Stdio IPC:** The RAG Python bridge communicates exclusively through standard input/output (`stdin`/`stdout`) streams over a custom JSON-lines protocol. The bridge opens **0 network sockets** and has no listening TCP/UDP ports.
4. **Offline Operation & The Telegram Exception:**
   - *Local AI inference, RAG indexing, vector embedding, and document retrieval operate 100% offline without cloud AI services.*
   - *Telegram remote messaging requires outbound internet connectivity to `api.telegram.org` over TLS 1.3 when enabled.*
5. **Network Monitoring Limitations:**
   - Network verification was conducted via point-in-time socket inspections (`netstat -ano`).
   - Continuous 24-hour packet capture (e.g., Wireshark/ETW deep-packet inspection) was not performed.
   - Point-in-time snapshot log: [`docs/verification/network_observations.csv`](file:///c:/Users/harsha/New%20folder/bigfoot-main/bigfoot-main/docs/verification/network_observations.csv).

---

## 5. Security & Isolation Matrix (Table 65 in Report)

| Security Check | Expected Standard | Observed Implementation & Evidence | Audit Verdict |
| :--- | :---: | :--- | :---: |
| **Listening sockets on non-loopback** | 0 | `127.0.0.1` loopback only; Python bridge opens 0 sockets | **PASS** |
| **Plaintext secrets in disk logs/replies** | 0 | All credentials masked via `redactSecret()` | **PASS** |
| **Unauthorized Telegram actions executed**| 0 | Senders not on allowlist rejected at entry gate | **PASS** |
| **Unregistered tool calls executed** | 0 | Blocked by policy; explicit user consent modal required | **PASS** |
| **Outbound connections during local RAG** | 0 | 0 outbound network requests during indexing/search/answer | **PASS\*** |

*\*Note:* Verified for local AI workflows via socket inspection. Continuous multi-hour packet capture remains pending. Telegram explicitly requires external internet access.

