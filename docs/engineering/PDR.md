# Product Requirements — Bigfoot

**Status:** Working baseline for integration work  
**Product:** Bigfoot, a Windows desktop assistant  
**Repository version observed:** 1.4.8  
**Last reviewed:** 2026-10-29

## 1. Product purpose
Bigfoot is an Electron desktop assistant for Windows. The existing product includes a local AI path, optional cloud AI providers, screen interaction, computer control, terminals, drawing/math tools, and existing speech capabilities. This document records the baseline and the currently requested Telegram expansion; it does not claim planned features have already been implemented.

## 2. Product principles
- Preserve local-first behavior where supported and make network use explicit.
- Keep existing features working while adding modular capabilities.
- Prefer deterministic, testable operations for system information and file operations over model guesses.
- Make access to the user's system explicit, authorized, observable, and limited.
- Use the existing UI and Electron patterns; avoid unnecessary framework or dependency changes.
- Report unavailable permissions, unsupported file types, oversized transfers, and failures honestly.

## 3. Existing baseline
The README and source tree describe:
- Electron 38 desktop application, Node.js/CommonJS main process, plain HTML/CSS/JavaScript renderer.
- Context-isolated preload bridge and main-process IPC handlers.
- Local Qwen3-VL model runtime via llama.cpp and optional Anthropic/OpenAI providers.
- Screen capture and Windows UI Automation-based screen reading.
- Built-in tools/plugins for files, shell, apps, screen, web, and drawing.
- Terminal support, computer interaction, drawing and math tools.
- Existing speech-related features. These remain part of the inherited application; Telegram work must not expand or redesign them.

These are repository-level baseline claims from README/source inspection, not a guarantee that every feature works on every machine. Validate behavior with tests or runtime checks before relying on it.

## 4. First planned feature: Telegram remote interface
Telegram should provide an authenticated, limited remote interface to the user's own running Bigfoot installation. It is not a generic remote shell.

### P0 — required first release
1. `/start`: explain bot availability and authorization result without exposing secrets.
2. `/help` and `/commands`: show the implemented commands, syntax, permissions, and examples.
3. `/status`: report bot/Bigfoot/local-agent readiness without leaking paths or secrets unnecessarily.
4. `/system`: basic Windows OS, hostname policy, uptime, CPU/RAM information where reliable.
5. `/storage`: free and total space per available drive, with used percentage.
6. `/screenshot`: capture the desktop only when explicitly requested and send it to the authorized Telegram chat. Warn that it can contain sensitive information.
7. `/find "name"`: search configured roots for filenames containing the supplied text.
8. `/find "name" --starts-with`: search configured roots for filenames beginning with the supplied text.
9. `/get 1`: send a selected file from the latest authorized search results.
10. `/get "C:\\path\\file.pdf"`: retrieve a file by full path, only if the resolved path is inside an allowed root.
11. `/ls "path"`: list entries only inside configured allowed roots.
12. `/recent`: list recently modified files inside configured roots.
13. `/cancel`: cancel an active supported search/transfer where cancellation is possible.
14. Clear responses for no matches, multiple matches, permission errors, inaccessible paths, and transfer failures.

### P1 — optional after P0 is stable
- `/processes`: safe process summary; do not expose command-line arguments, tokens, or other sensitive process details.
- `/lock`: lock the Windows session after explicit authorization and clear confirmation.
- `/restart` and `/shutdown`: only if the user explicitly approves implementation; require a second confirmation, a short timeout, and clear cancellation instructions.
- Natural-language requests routed through the existing agent, only after deterministic command routing and authorization are proven reliable.

### Explicit exclusions for the first release
- Arbitrary shell, PowerShell, or command execution through Telegram.
- Remote deletion, file modification, uploads from Telegram into arbitrary system paths, or bulk filesystem export.
- Access to password stores, API keys, credentials, browser profiles, or other secrets.
- Background/continuous screenshots or surveillance.
- Telegram voice-message transcription or speech synthesis as part of this module.
- Cloud model fallback added specifically for Telegram.
- Public unauthenticated bot operation.

## 5. Future planned modules
These are intended future work and must remain marked **planned** until implementation is verified.

### Autofill Vault
Local categorized records with explicit user-controlled copy/reveal behavior. Sensitive fields require protected storage. No browser extension, form inspection, automatic form injection, or automatic submission unless the user separately approves a scope change. Telegram must not be able to retrieve Vault secrets.

### Hybrid RAG
Target design: SQLite FTS5/BM25 keyword retrieval plus local embedding-based semantic retrieval, fuse/rank results, then provide selected chunks to the local generator with source citations. Do not assume the current generation model supports embeddings. Do not claim hybrid retrieval exists until code, dependency/runtime compatibility, and tests confirm it. No cloud embeddings unless explicitly approved.

## 6. Acceptance principles
- Implemented commands are listed by `/commands`; no fake or placeholder commands.
- Sensitive operations validate authorization in the main process, not only in the UI or prompt.
- All file operations enforce allowed-root checks after canonical path resolution.
- Search and transfer work with spaces and quoted paths.
- File retrieval returns the actual file through Telegram, not just a path.
- Tests cover authorization denial, malformed input, no match, duplicate matches, disallowed paths, missing files, oversized files, cancellation, and Telegram/network failures.
- `CURRENT_STAGE.md` records evidence and actual test results.
