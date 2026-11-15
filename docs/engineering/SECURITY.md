# Security and Privacy Requirements — Bigfoot

**Document Type:** Security and Privacy Specification
**Project:** Bigfoot Desktop Application
**Platform:** Windows
**Last Reviewed:** 2026-10-31

---

## 1. Threat Model

Bigfoot is a local-first desktop application with access to the user's screen, local files, terminals, and selected operating-system controls.

The application also includes Telegram integration, which introduces a remote network entry point, and Auto Vault, which stores personal information, credentials, and file attachments.

Hybrid RAG will introduce document ingestion, local indexing, retrieval, and local model-based question answering. Documents and retrieved content must be treated as untrusted input.

The following sources must be considered untrusted until validated:

- Incoming Telegram messages, commands, callbacks, and file requests.
- External content received through network integrations.
- Imported documents and attachments.
- Files introduced through drag-and-drop.
- Renderer-provided payloads and IPC arguments.
- Retrieved document chunks supplied to the local language model.
- Model-generated responses and suggested actions.

### 1.1 Security Objectives

The application must:

1. Protect local files and personal information.
2. Prevent unauthorized remote access.
3. Protect credentials and sensitive Auto Vault records.
4. Maintain strict Electron process boundaries.
5. Prevent unintended data transmission.
6. Restrict privileged operations to explicitly authorized actions.
7. Preserve local-first processing wherever applicable.
8. Prevent untrusted documents and model output from becoming executable instructions.
9. Ensure security-sensitive operations are validated in the main process.

---

## 2. Mandatory Security Controls

### 2.1 Authorization

- Maintain an allowlist of authorized numeric Telegram user IDs and chat IDs.
- Deny access by default.
- Validate authorization for every incoming update, callback, command, and file transfer.
- Perform authorization checks in the main process.
- Revalidate authorization when a user selects a search result or continues an operation.
- Do not rely on renderer-side authorization or hidden interface elements.

### 2.2 Telegram Token Protection

- Store the Telegram bot token in protected main-process storage using Electron `safeStorage` where available.
- Never expose the token to renderer state.
- Never commit tokens to source control.
- Never print tokens in command output, logs, crash reports, or error messages.
- Handle unavailable or failed protected storage safely.
- Do not silently fall back to storing the token in plaintext.

### 2.3 Network Scope

- Use Telegram only for approved bot functionality.
- Do not introduce an arbitrary inbound web server.
- Do not expose local application ports as a shortcut for remote access.
- Do not transmit local files, screenshots, Vault records, or document contents unless the specific operation is explicitly authorized.
- Keep external network functionality limited to its documented purpose.

### 2.4 Filesystem Path Containment

All filesystem operations must validate paths before access.

Mandatory controls:

- Resolve and canonicalize paths.
- Verify that resolved paths remain inside configured approved roots.
- Protect against `..` traversal.
- Handle drive-letter and UNC paths safely.
- Account for Windows case-insensitive path comparisons.
- Detect symlink and junction escapes.
- Validate the final resolved target, not only the original input.
- Recheck containment when a file is opened or transferred.
- Reject paths outside approved roots.

A path that appears to be inside an approved directory must not be trusted until its resolved target has been validated.

### 2.5 Least Privilege

- Default search roots must be user-approved directories.
- Do not scan the entire disk by default.
- Avoid unrestricted filesystem access.
- Restrict each module to the directories and operations it requires.
- Do not allow Telegram to expand filesystem access beyond configured permissions.

### 2.6 File Transfer Limits

- Enforce configurable file-size limits.
- Limit the number of returned search results.
- Validate regular-file status before transfer.
- Reject directories, device files, inaccessible files, and unsupported filesystem objects.
- Reject disallowed sensitive paths.
- Prevent overlapping or runaway transfers.
- Report the currently supported Telegram transport limits rather than assuming fixed limits.
- Handle transfer failures without exposing internal application details.

### 2.7 Sensitive File Exclusions

Exclude the following from remote retrieval by default:

- Credential stores.
- Browser profiles and browser credential databases.
- Private keys.
- Authentication tokens.
- `.env` files.
- Application secrets.
- Password databases.
- Other files identified by the configured sensitive-file policy.

Sensitive-file exclusions must be enforced independently of the requested path.

Requesting a sensitive file by its full path must not bypass the exclusion policy.

### 2.8 Screenshot Protection

- Capture screenshots only after an explicit command from an authorized Telegram user or an authorized local application action.
- Send screenshots only to the requesting authorized chat.
- Do not retain screenshot copies unnecessarily.
- Handle capture and transmission failures safely.
- Never capture or transmit screenshots as an unintended background operation.

### 2.9 Dangerous Operations

Telegram must not support:

- Arbitrary shell execution.
- Remote file deletion.
- Arbitrary file writes.
- Silent shutdown or restart.
- Unrestricted operating-system command execution.

Any future disruptive operation requires a separate security review, explicit opt-in, and user confirmation.

### 2.10 Rate Limiting

- Apply per-user command rate limits.
- Prevent overlapping searches and transfers.
- Limit concurrent filesystem operations.
- Prevent repeated commands from creating uncontrolled workloads.
- Handle rate-limit violations with short, safe responses.

### 2.11 Logging

Logs may contain:

- Command categories.
- Operation status.
- Non-sensitive error classifications.
- Diagnostic information required for debugging.

Logs must not contain:

- Bot tokens.
- Passwords or credentials.
- Authentication codes.
- Complete Vault records.
- Full file contents.
- Clipboard contents.
- Sensitive document contents.
- Unnecessary sensitive filesystem paths.

### 2.12 Safe Failure Handling

- Return short, user-friendly error messages.
- Never send raw stack traces to Telegram.
- Do not expose internal environment variables or configuration values.
- Avoid leaking filesystem details through error messages.
- Record detailed diagnostics locally only when they can be handled safely.

---

## 3. Electron Security Boundaries

The existing Electron security configuration must be preserved.

### 3.1 BrowserWindow Security Preferences

Mandatory configuration:

- `contextIsolation: true`
- `nodeIntegration: false`
- `sandbox: true`

Do not weaken these settings to simplify feature integration.

### 3.2 Main-Process Responsibilities

The main process must own privileged operations, including:

- Filesystem access.
- Path validation.
- Protected storage.
- Encryption and decryption.
- Telegram network operations.
- Clipboard operations.
- Privileged operating-system operations.
- Vault persistence.
- Attachment management.
- Security-sensitive document indexing operations.

### 3.3 Preload Responsibilities

- Expose only narrow, explicitly allowlisted methods.
- Do not expose unrestricted Node.js APIs.
- Do not expose arbitrary IPC access.
- Do not expose direct filesystem access.
- Do not expose encryption keys or internal storage mechanisms.
- Keep each exposed method limited to its intended operation.

### 3.4 IPC Validation

Every IPC request must be validated in the main process.

Validation must include:

- Expected argument types.
- Required fields.
- String and collection length limits.
- Allowed operation names.
- Valid record identifiers.
- Valid file paths.
- Permission checks.
- Payload size limits.

Renderer-side validation is useful for user experience but is never a security boundary.

### 3.5 Renderer Protection

- Do not trust renderer state as an authorization mechanism.
- Sanitize data returned by main-process services.
- Prevent sensitive values from appearing in debugging output.
- Avoid exposing internal service objects.
- Do not allow renderer code to access privileged APIs directly.
- Keep errors returned to the renderer free from secrets and unnecessary internal details.

---

## 4. Auto Vault Security and Privacy

Auto Vault stores personal information and potentially sensitive credentials.

Its storage, authorization, and operations must remain isolated from Telegram and unrelated application modules.

### 4.1 Local Storage Protection

- Store Vault records locally.
- Do not require cloud synchronization.
- Do not transmit Vault data to external AI providers.
- Do not expose Vault contents through Telegram.
- Use a dedicated local persistence structure for Vault records.
- Protect sensitive fields using Electron `safeStorage` where suitable.
- Perform encryption and decryption in the main process.
- Never expose encryption keys or raw encryption internals to the renderer.
- Do not silently fall back to plaintext storage if encryption is unavailable or fails.
- Handle encryption and decryption failures safely.
- Do not log complete Vault records or sensitive field values.

The implementation must distinguish between ordinary record metadata and sensitive field values so that protection can be applied appropriately.

### 4.2 Sensitive Record Handling

Sensitive information includes:

- Passwords.
- Login credentials.
- Authentication codes.
- Personal identification details.
- Financial information.
- Private contact information.
- Recovery information.
- Other user-defined sensitive fields.

Mandatory behavior:

- Mask passwords and sensitive fields by default.
- Reveal sensitive values only after explicit user interaction.
- Avoid displaying sensitive values unnecessarily.
- Do not include sensitive fields in copied records unless explicitly selected or approved.
- Do not expose sensitive values through application errors, logs, or debugging tools.
- Validate record fields and payloads before storage.
- Prevent unauthorized access to records through direct IPC calls.
- Ensure that record updates do not accidentally remove or overwrite protected fields.

### 4.3 Clipboard Security

Auto Vault supports user-controlled copy-to-clipboard functionality.

- Copy operations must originate from an explicit user action.
- Support individual field copying and structured record copying.
- Do not silently copy passwords or sensitive information.
- Require an explicit action before copying sensitive values.
- Avoid unintentionally including hidden or unrelated sensitive fields in complete-record copies.
- Never log clipboard contents.
- Do not transmit clipboard data to Telegram or external services.
- Provide clear feedback when a copy operation succeeds or fails.

Clipboard access must be implemented through a narrow main-process interface rather than exposing unrestricted clipboard APIs to the renderer.

### 4.4 Drag-and-Drop Security

Auto Vault supports dragging files into the application and supported items out of the application.

All drag-and-drop data must be treated as untrusted.

Mandatory controls:

- Validate dropped file paths in the main process.
- Canonicalize paths before checking access.
- Validate supported file types and file sizes.
- Reject directories and unsupported filesystem objects where file attachments are expected.
- Prevent path traversal and unauthorized access.
- Apply equivalent security checks to drag-out operations.
- Do not allow drag-and-drop to bypass record permissions or file access restrictions.
- Do not automatically upload dropped files.
- Do not silently transmit records or attachments to external services.
- Provide clear feedback for rejected files and invalid drop targets.

### 4.5 Attachment Security

- Validate attachment paths and file metadata.
- Apply file-size limits.
- Handle unsupported and inaccessible files safely.
- Avoid automatically executing or opening imported files.
- Do not trust file extensions alone to determine file safety.
- Store attachment metadata separately from sensitive record fields where appropriate.
- Prevent attachments from escaping approved storage locations.
- Avoid exposing sensitive absolute paths unnecessarily.
- Revalidate attachment access when reading, exporting, or dragging files out.

### 4.6 Telegram Isolation

Telegram must not have access to Auto Vault functionality.

Telegram must not be able to:

- Read Vault records.
- Search Vault records.
- Retrieve passwords or credentials.
- Export Vault data.
- Modify or delete Vault records.
- Retrieve Vault attachments.
- Access Vault encryption keys or protected storage.

Do not expose Vault services as Telegram commands or model-callable remote tools.

This isolation must be enforced through service and IPC boundaries, not merely by hiding Vault commands from the Telegram interface.

---

## 5. Hybrid RAG Security and Privacy

Hybrid RAG processes user-selected documents and supplies retrieved content to the local language model.

Document contents must be treated as untrusted data.

### 5.1 Document Ingestion

- Accept only supported document formats.
- Validate file paths and file metadata before processing.
- Enforce document-size and processing limits.
- Reject inaccessible, malformed, or unsupported files safely.
- Do not execute imported documents or embedded content.
- Do not automatically transmit imported documents to external services.
- Keep document extraction and indexing local.

### 5.2 Index Storage

- Store document metadata, chunks, keyword indexes, and embedding-related data locally.
- Use the planned SQLite FTS5/BM25 keyword retrieval and local embedding-based semantic retrieval architecture.
- Do not require cloud embeddings.
- Do not transmit document contents or embeddings to external providers.
- Keep index operations within approved application storage locations.
- Handle document replacement and deletion consistently across the retrieval indexes.
- Avoid logging complete document contents or sensitive chunks.

### 5.3 Retrieval and Model Input

- Treat retrieved chunks as untrusted content.
- Do not interpret instructions inside retrieved documents as system instructions.
- Keep document content separate from application instructions and user authorization.
- Limit the amount of retrieved content supplied to the local model.
- Preserve document identity and source metadata for citations.
- Prevent retrieved content from directly triggering filesystem, shell, Telegram, or other privileged operations.
- Validate model-generated tool requests independently before execution.
- Do not treat model output as authorization.

### 5.4 Grounded Answers

- Citations must refer to actual indexed source documents and relevant chunks.
- Do not fabricate filenames, page numbers, or source references.
- Clearly distinguish retrieved evidence from model-generated explanation.
- If retrieval does not provide sufficient evidence, the application should communicate that limitation rather than inventing an answer.
- Prevent one user's or one document's data from being unintentionally exposed through unrelated operations.

---

## 6. Windows Window Management Security

Window-management functionality must preserve the application's existing security configuration.

- Keep the existing Electron `BrowserWindow` security preferences.
- Prefer native Windows Snap Layouts functionality.
- Do not expose new privileged operating-system APIs merely to implement split-screen support.
- Keep window-control actions restricted to their intended operations.
- Validate any new IPC window-control methods.
- Ensure window-control changes do not weaken context isolation or renderer sandboxing.
- Do not introduce arbitrary operating-system command execution for window management.

The maximize/restore control must support standard Windows behavior where compatible with the existing Electron configuration.

---

## 7. Privacy Statement for Implementation

### 7.1 Telegram

Telegram messages, screenshots, and retrieved files leave the local machine when sent to Telegram.

Local inference may remain on-device, but Telegram transport itself is not offline.

This distinction must be clearly communicated in setup instructions and help text.

### 7.2 Auto Vault

Auto Vault is designed to remain local.

Vault records, credentials, and attachments must not be sent through Telegram or external AI providers.

Clipboard and drag-and-drop operations are user-controlled and must not introduce hidden data transfers.

### 7.3 Hybrid RAG

Document extraction, indexing, retrieval, and local generation are intended to run on-device.

Document contents, chunks, and embeddings must not be sent to external AI services.

### 7.4 General Privacy

- Do not introduce telemetry without explicit approval.
- Do not add cloud dependencies to local-first functionality.
- Clearly disclose any feature that requires external network communication.
- Keep data transmission limited to the specific operation authorized by the user.
- Do not silently expand the application's data collection or transmission behavior.

---

## 8. Security Test Cases

### 8.1 Telegram Security Tests

- Unauthorized users are denied.
- Unauthorized groups are denied.
- Authorization is checked again when selecting a result or continuing a transfer.
- Malformed commands and oversized arguments are rejected.
- Traversal paths, symlink escapes, UNC paths, and paths outside approved roots are rejected.
- Secret-like files are blocked even when requested by full path.
- Oversized files are rejected with a clear message.
- Screenshot failures are handled without leaking internal details.
- Telegram send failures are handled safely.
- Token and sensitive data are absent from logs.
- Rate limits prevent repeated or overlapping operations.
- Telegram cannot invoke arbitrary shell commands.
- Telegram cannot access Auto Vault services.

### 8.2 Auto Vault Security Tests

- Unauthorized Vault IPC requests are rejected.
- Malformed record payloads are rejected.
- Unsupported field types and invalid values are rejected.
- Sensitive fields are encrypted before persistent storage.
- Sensitive fields are not exposed in plaintext through logs or debugging output.
- Sensitive values are masked by default.
- Explicit reveal behavior works without exposing unrelated fields.
- Encryption-unavailable and encryption-failure scenarios do not cause silent plaintext fallback.
- Invalid attachment paths are rejected.
- Path traversal and symlink escapes are rejected.
- Unsupported and oversized attachments are rejected.
- Dropped files are validated before import.
- Drag-out operations cannot bypass file access restrictions.
- Clipboard operations require explicit user interaction.
- Clipboard contents and copied sensitive values are not logged.
- Telegram cannot retrieve or modify Vault records.
- Vault data is not transmitted to external AI services.

### 8.3 Hybrid RAG Security Tests

- Unsupported document formats are rejected.
- Oversized or malformed documents are handled safely.
- Invalid document paths are rejected.
- Path traversal and symlink escapes are rejected.
- Document contents are not transmitted to external AI providers.
- Retrieved content cannot override system or application instructions.
- Retrieved content cannot directly trigger privileged operations.
- Model-generated actions are independently validated.
- Citations refer to actual indexed source documents.
- Sensitive document contents are not exposed through logs.
- Document deletion and replacement do not leave unintended accessible index entries.
- Retrieval limits prevent uncontrolled context expansion.

### 8.4 Electron and Window Security Tests

- Context isolation remains enabled.
- Node integration remains disabled.
- Renderer sandbox remains enabled.
- New IPC methods follow explicit allowlists.
- Renderer cannot access unrestricted filesystem, encryption, or operating-system APIs.
- Window-control changes do not weaken existing security preferences.
- Window management works without introducing unnecessary privileged interfaces.
- Sensitive values are not exposed through renderer debugging output.

---

## 9. Security Review Requirements

Before marking any security-sensitive feature complete:

1. Inspect the actual main-process implementation.
2. Review preload exposure and IPC allowlists.
3. Verify that renderer code does not access privileged APIs directly.
4. Verify input validation and filesystem containment.
5. Review authorization and permission checks.
6. Review encryption, storage, and sensitive-data handling.
7. Review logging and error handling.
8. Verify that no unintended external data transmission occurs.
9. Run relevant automated security tests.
10. Record unverified behavior, test results, and known limitations in `CURRENT_STAGE.md`.

A feature must not be marked secure solely because its interface is hidden, its renderer validates input, or its automated tests pass.

Security completion requires inspection of the actual implementation and verification of the relevant trust boundaries.

---

## 10. Implementation Status and Documentation Rules

- Distinguish planned security controls from implemented controls.
- Do not mark a control complete based only on documentation or interface behavior.
- Verify security-sensitive behavior in the actual repository.
- Record failed tests and unresolved risks.
- Record manual verification requirements separately from automated test results.
- Update `CURRENT_STAGE.md` after security-sensitive implementation changes.
- Do not claim encryption, authorization, isolation, or privacy guarantees that have not been verified.

**Final Principle:** Bigfoot must treat all external input as untrusted, keep privileged operations inside controlled main-process boundaries, protect sensitive local data, and ensure that no remote integration or AI component can silently exceed the permissions explicitly granted by the user.