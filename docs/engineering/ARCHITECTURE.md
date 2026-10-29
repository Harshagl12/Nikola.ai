# Architecture — Current Baseline and Planned Integration

**Important:** Sections labeled “Current” describe the inspected repository baseline. Sections labeled “Planned” are target design, not proof of implementation.

## 1. Current application structure
- `src/main/main.js` — Electron startup and service wiring.
- `src/main/ipc.js` — main-process IPC handlers.
- `src/main/preload.js` — renderer bridge and explicit channel allowlists.
- `src/main/windows.js` — BrowserWindow configuration and security preferences.
- `src/main/agent.js` — provider-agnostic agent loop, approvals, and tool execution.
- `src/main/controller.js` — orchestration for assistant tasks and UI-facing behavior.
- `src/main/llm/` — local and optional cloud provider implementations.
- `src/main/local/` — local model catalog, download, hardware checks, runtime, and speech-related support.
- `src/main/plugins/` — plugin registry, management, validation, and built-in tools.
- `src/main/plugins/builtin/` — existing app, file, screen, shell, web, drawing, and related tools.
- `src/main/capture.js` and `src/main/screenread.js` — screen capture and UI Automation reading.
- `src/main/settings.js` — settings persistence; existing API secrets use Electron `safeStorage` where applicable.
- `src/renderer/` — HTML/CSS/JS user interface.
- `test/` — Node built-in test suites and Electron stubs.

## 2. Security boundaries
The app uses Electron's context-isolated preload bridge; inspected window configuration sets `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Preserve these properties. The renderer is not a trusted place to store secrets or make final authorization decisions.

The plugin system can run code with significant application access. Do not use a model-callable plugin alone as the security boundary for Telegram authorization, secret storage, or restricted file retrieval.

## 3. Planned Telegram module boundaries
Suggested separation; inspect existing APIs and tests before choosing exact filenames or adapting names to current conventions.

- **Bot lifecycle/service:** starts/stops the Telegram client, handles polling/webhook strategy, network errors, and shutdown.
- **Secret/config service:** obtains the bot token from protected main-process storage; token is never sent to renderer or logs.
- **Authorization service:** checks both configured Telegram user ID and chat ID before any command or callback.
- **Command router:** parses only known commands and validates arguments; `/commands` lists only implemented commands.
- **System information service:** returns bounded OS, memory, uptime, and storage information.
- **Screenshot adapter:** calls the existing capture facility after authorization; returns image bytes/file only to the requesting authorized chat.
- **File search service:** searches configured roots with bounded depth, time, count, and cancellation.
- **File transfer service:** validates a selected search result or supplied path, checks file size and type policy, and sends the file to Telegram.
- **Audit logger:** records command type, result, and time without secrets or unnecessary file contents.
- **Tests:** inject fake Telegram transport and mocked system/file/screenshot providers.

Prefer reusing `capture.js`, `settings.js`, and safe existing filesystem utilities where appropriate; do not duplicate them without a reason. Exact integration points must be verified against current source before coding.

## 4. Request flow
1. Telegram update arrives.
2. Validate sender ID and chat ID.
3. Parse a known command and validate arguments.
4. Apply command-specific authorization and limits.
5. Execute a narrow service operation.
6. Sanitize the result and send the response/file only to the authorized chat.
7. Record a privacy-safe outcome.
8. Handle failure without leaking stack traces, secrets, tokens, or arbitrary local data.

Do not route every Telegram message directly to an agent with unrestricted tools. Deterministic commands should execute through a narrow router. Natural-language agent requests, if added later, must use a separate explicit allowlist of capabilities.

## 5. Planned future modules
### Autofill Vault
A dedicated main-process service, isolated persistence schema, and narrow IPC API. Sensitive fields should be encrypted with `safeStorage` where supported. Telegram should have no Vault read methods.

### Hybrid RAG
Target retrieval flow:
1. Ingest supported local documents from user-selected/configured roots.
2. Extract text, chunk it, and track content hashes for incremental updates.
3. Retrieve candidates using SQLite FTS5/BM25.
4. Retrieve semantic candidates using a verified local embedding model/runtime.
5. Fuse/rank candidates (for example, Reciprocal Rank Fusion).
6. Build a bounded context with source metadata.
7. Ask the selected local generator to answer from context and cite the actual sources.

The current Qwen3-VL generation runtime must not be assumed to provide embedding vectors. Choose and verify a compatible local embedding model separately. Never return invented citations.

## 6. Architecture decision rules
- Keep integrations modular and use explicit interfaces.
- Keep Telegram as a remote transport, not a second agent implementation.
- Share the existing agent request interface only after reviewing its permission/tool model.
- Keep privileged operations out of model-generated free-form command execution.
- Do not add cloud dependencies or telemetry without explicit approval.
