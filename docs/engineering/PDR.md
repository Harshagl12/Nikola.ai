# Product Requirements — Bigfoot

**Product:** Bigfoot — Windows Desktop AI Assistant
**Repository Version Observed:** 1.4.8
**Last Reviewed:** 2026-10-31
**Platform:** Windows 10 / Windows 11
**Application Framework:** Electron 38

---

## 1. Product Purpose

Bigfoot is an Electron-based desktop AI assistant for Windows, designed to provide users with a unified environment for AI interaction, local system assistance, document management, and productivity.

The application includes a local AI inference path, optional cloud AI providers, screen interaction, computer control, terminal support, drawing and mathematical tools, and existing speech capabilities.

The objective is to maintain a modular, local-first application while integrating additional capabilities without disrupting existing functionality.

This document defines the product baseline, functional requirements, module boundaries, and acceptance criteria for Bigfoot.

Implementation status must always be verified against the actual repository before a feature is described as complete.

## 2. Product Principles

- Preserve local-first behavior wherever supported.
- Make network usage explicit.
- Maintain existing functionality while introducing new modules.
- Prefer deterministic and testable operations over model-generated guesses.
- Keep sensitive information private and protected.
- Use existing Electron architecture and UI conventions.
- Avoid unnecessary dependencies and framework changes.
- Prefer user-controlled actions over automatic operations involving personal information.
- Maintain a consistent application-wide user experience.
- Clearly communicate errors, limitations, permissions, and unsupported operations.

## 3. Existing Application Baseline

The repository describes the following application architecture and capabilities:

- Electron 38 desktop application.
- Node.js with CommonJS modules.
- Plain HTML, CSS, and JavaScript renderer.
- Context-isolated preload bridge and main-process IPC handlers.
- Local Qwen3-VL model runtime through llama.cpp.
- Optional Anthropic and OpenAI providers.
- Screen capture and Windows UI Automation-based screen reading.
- Built-in plugins for filesystem, shell, applications, screen, web, and drawing.
- Terminal support and computer interaction.
- Drawing and mathematical tools.
- Existing speech-related functionality.

These are repository-level baseline descriptions, not guarantees of runtime functionality on every machine.

Before modifying any existing functionality, inspect the actual implementation and its dependencies.

## 4. Telegram Remote Interface

**Module:** Telegram Integration
**Status:** User-reported completed; verify against repository before modifying.

Telegram provides an authenticated remote interface to the user's own running Bigfoot installation.

It is not intended to be a generic remote shell or unrestricted remote-control mechanism.

### 4.1 Required Commands

The initial command specification includes:

| Command | Function |
|---|---|
| `/start` | Explain bot availability and authorization status. |
| `/help` | Display command instructions. |
| `/commands` | List implemented commands and permissions. |
| `/status` | Report Bigfoot and local-agent readiness. |
| `/system` | Display basic Windows system information. |
| `/storage` | Display available drive storage information. |
| `/screenshot` | Capture and send a screenshot after explicit authorization. |
| `/find "name"` | Search configured folders by filename. |
| `/find "name" --starts-with` | Search filenames by prefix. |
| `/get 1` | Retrieve a selected file from search results. |
| `/get "path"` | Retrieve a file using its full path if permitted. |
| `/ls "path"` | List entries inside configured allowed folders. |
| `/recent` | List recently modified files in configured folders. |
| `/cancel` | Cancel supported active operations. |

Only commands actually implemented and verified should be advertised by `/commands`.

### 4.2 Optional Future Commands

The following commands require separate approval before implementation:

- `/processes`
- `/lock`
- `/restart`
- `/shutdown`

Natural-language requests through the existing agent may be considered only after deterministic command routing and authorization are reliable.

### 4.3 Explicit Exclusions

Telegram must not provide:

- Arbitrary shell or PowerShell execution.
- Remote deletion or modification of files.
- Arbitrary file uploads into system directories.
- Access to password stores or credentials.
- Access to Auto Vault records.
- Continuous background screenshots.
- Unrestricted remote computer control.
- Unauthenticated public bot functionality.
- Additional cloud AI fallback specifically for Telegram.

### 4.4 Telegram Security

- Allowlist numeric Telegram user IDs and chat IDs.
- Validate authorization on every update and callback.
- Store bot tokens in protected main-process storage using Electron `safeStorage` where supported.
- Never expose tokens to the renderer or logs.
- Restrict filesystem operations to configured allowed roots.
- Canonicalize paths before checking containment.
- Protect against traversal, symlink, junction, UNC, and case-sensitivity issues.
- Exclude credentials, browser profiles, private keys, `.env` files, and other sensitive data.
- Apply file-size, result-count, and request-rate limits.
- Prevent overlapping or uncontrolled operations.
- Return sanitized error messages.
- Never expose raw stack traces or internal environment information through Telegram.

**Privacy:** Messages, screenshots, and retrieved files sent through Telegram leave the local machine and are transmitted through Telegram's network infrastructure.

Local inference does not make Telegram communication offline.

## 5. Auto Vault Module

**Module:** Auto Vault
**Status:** User-reported completed; verify against repository before modifying.

Auto Vault is a local personal information and record-management module integrated into the existing Bigfoot application.

Its purpose is to provide a centralized location for storing, organizing, retrieving, copying, and managing different types of personal information.

### 5.1 Product Goals

- Store different types of personal records.
- Support flexible record structures.
- Allow custom fields and categories.
- Provide record search and organization.
- Support explicit copy-to-clipboard operations.
- Support drag-and-drop interactions.
- Protect sensitive information through encryption.
- Keep records locally stored.
- Provide user-controlled reveal, copy, import, and export operations.

### 5.2 Sidebar Integration

Auto Vault must appear immediately above Models.

Expected navigation structure:

1. Home
2. Nikolaai
3. Auto Vault
4. Models
5. Voice
6. General
7. Terminal

Preserve the actual existing navigation structure and active-state behavior.

Do not redesign unrelated sidebar elements.

### 5.3 Record Management

Users should be able to:

- Create records.
- View records.
- Edit existing records.
- Delete records with confirmation.
- Search records.
- Pin frequently accessed records.
- Access recently used records.
- Organize records into categories.
- Create custom categories.
- Add, edit, and remove custom fields.
- Store multiple records within a category.

Every record should have:

- Stable unique identifier.
- Title or display name.
- Category.
- Flexible fields.
- Creation and modification metadata.

### 5.4 Supported Data Types

| Data Type | Example |
|---|---|
| Text | Names, personal notes |
| Long Text | Descriptions and additional information |
| Email | Personal and professional email |
| Phone | Contact numbers |
| Number | Identification numbers |
| Date | Birthdays and expiry dates |
| Password | Website and application credentials |
| Address | Residential and professional addresses |
| URL | Websites and profile links |
| Document | PDF, DOCX, TXT and supported files |
| Image | Photographs and image attachments |
| Custom Field | User-defined information |

The data model must support flexible record structures without requiring a separate hardcoded schema for every category.

### 5.5 Initial Categories

- Personal.
- Education.
- Career and Job Applications.
- Family and Emergency.
- Travel.
- Passwords and Credentials.
- Documents.
- Custom Categories.

Users must be able to create additional categories and define their own fields.

### 5.6 Copy-to-Clipboard

Clipboard functionality is a core Auto Vault feature.

Required behavior:

- Copy individual fields.
- Copy multiple selected fields.
- Copy an entire record in a readable structured format.
- Provide success and failure feedback.
- Require explicit interaction before copying sensitive information.
- Avoid unintentionally copying hidden or unrelated sensitive fields.
- Never log copied values or clipboard contents.

Clipboard operations must be user-initiated and handled through validated main-process APIs.

### 5.7 Drag-and-Drop

Drag-and-drop is a core Auto Vault feature.

**A. Dragging files into Auto Vault**

Users should be able to:

- Drag supported files from Windows File Explorer.
- Drop documents and images into appropriate attachment areas.
- Attach files to existing records.
- Create records from dropped files where appropriate.
- Receive visual feedback for valid and invalid drop targets.
- Receive understandable errors for unsupported or oversized files.

**B. Dragging files out of Auto Vault**

Users should be able to:

- Drag supported attachments from records into Windows File Explorer.
- Drag supported items into compatible applications.
- Perform explicit user-controlled drag operations.

**C. Record interactions**

- Support moving records between categories where appropriate.
- Provide visual feedback during drag operations.
- Prevent accidental record movement or data loss.

**Security requirements:**

- Validate file types and sizes.
- Validate paths in the main process.
- Treat dropped files as untrusted input.
- Prevent unauthorized filesystem access.
- Never automatically upload attachments to external services.

### 5.8 Local Storage and Encryption

- Store Vault records locally.
- Use Electron `safeStorage` for sensitive information where appropriate.
- Perform encryption and decryption in the main process.
- Mask passwords and sensitive fields by default.
- Reveal sensitive values only after explicit interaction.
- Never silently fall back to plaintext when encryption is unavailable.
- Validate document references and attachment paths.
- Never log complete Vault records or sensitive values.
- Do not transmit Vault data to external AI providers.
- Do not expose Vault data through Telegram.

### 5.9 Auto Vault Acceptance Criteria

1. Auto Vault appears above Models.
2. UI matches the existing Bigfoot design.
3. Record creation, viewing, editing, and deletion work.
4. Supported data types work.
5. Custom categories and fields work.
6. Search and pinning work.
7. Individual field copying works.
8. Structured record copying works.
9. Dragging supported files into Auto Vault works.
10. Supported drag-out operations work.
11. File validation and path restrictions are enforced.
12. Sensitive information is encrypted and masked.
13. Encryption failures do not cause silent plaintext storage.
14. Data remains local.
15. Telegram cannot access Vault records.
16. Relevant automated tests pass.
17. Existing application functionality remains intact.

## 6. Hybrid RAG Module

**Module:** Hybrid RAG
**Status:** Planned — next major development module.

Hybrid RAG combines document indexing, document processing, keyword retrieval, semantic retrieval, ranking, and grounded answer generation into one integrated module.

**Important:** Document indexing and RAG must appear together as one application module called **Hybrid RAG**.

The user should not have to navigate between separate RAG and Document Indexing modules.

### 6.1 Product Purpose

The module must allow users to:

- Import local documents.
- Extract text from supported document formats.
- Split extracted content into meaningful chunks.
- Index documents for retrieval.
- Search using natural-language questions.
- Retrieve relevant document passages.
- Generate answers using the local language model.
- View the original source documents and citations.

### 6.2 Document Processing Workflow

1. User selects or imports documents.
2. Validate file types, file sizes, and paths.
3. Extract text from supported formats.
4. Normalize extracted text.
5. Divide documents into meaningful chunks.
6. Generate and store document metadata.
7. Calculate content hashes.
8. Index chunks for keyword retrieval.
9. Generate local embeddings.
10. Store semantic vectors and their associated metadata.

Support incremental indexing so unchanged documents do not need unnecessary reprocessing.

### 6.3 Hybrid Retrieval Architecture

The target retrieval architecture combines two retrieval methods.

**Keyword Retrieval**

- SQLite FTS5.
- BM25 ranking.
- Exact terms and keyword matching.
- Efficient local document search.

**Semantic Retrieval**

- A separately verified local embedding model.
- Semantic similarity search.
- Retrieval based on meaning rather than exact keyword matches.

**Fusion and Ranking**

- Combine keyword and semantic retrieval candidates.
- Use a deterministic ranking or fusion strategy such as Reciprocal Rank Fusion.
- Remove duplicate candidates.
- Preserve source and chunk metadata.
- Return a bounded set of relevant chunks.

### 6.4 Answer Generation

The selected chunks are passed to the local generator.

The generator must:

- Answer using retrieved document context.
- Preserve source references.
- Provide citations referring to actual documents and relevant passages.
- Avoid inventing source names, page numbers, or citations.
- Clearly communicate when sufficient supporting information is unavailable.

### 6.5 Privacy Requirements

- Keep document processing local.
- Use a verified local embedding runtime.
- Do not assume the generation model provides embedding functionality.
- Do not send document contents to cloud services.
- Do not introduce cloud embeddings without explicit approval.
- Keep indexed documents and retrieval metadata locally stored.

### 6.6 Hybrid RAG Acceptance Criteria

1. Document import works.
2. Supported file extraction works.
3. Chunking works.
4. Metadata and content hashes are maintained.
5. SQLite FTS5/BM25 retrieval works.
6. Local embedding generation works.
7. Semantic retrieval works.
8. Both retrieval paths contribute candidates.
9. Fusion and ranking are deterministic.
10. Retrieved chunks preserve source metadata.
11. The local generator receives bounded context.
12. Answers include valid source citations.
13. Unsupported answers are handled honestly.
14. Incremental indexing avoids unnecessary reprocessing.
15. No document contents are transmitted externally without explicit approval.
16. Relevant automated tests pass.

## 7. Application-Wide Windows Window Management

**Module:** Native Windows Window Controls
**Status:** User-reported implemented; actual Windows Snap Layout behavior must be manually verified.

Bigfoot must support standard Windows window-management functionality.

### 7.1 Window Controls

Maintain the standard control order:

1. Minimize.
2. Maximize/Restore.
3. Close.

The maximize/restore control must appear between minimize and close.

Use the existing green accent color for the maximize/restore button.

### 7.2 Native Windows Snap Layouts

The maximize/restore control should support native Windows 11 Snap Layouts wherever compatible with the Electron window configuration.

Expected functionality:

- Hovering over the maximize/restore button should display the genuine Windows Snap Layouts interface.
- Users can select available layouts.
- Bigfoot can be positioned alongside Chrome, VS Code, File Explorer, and other applications.
- Snapped windows can be resized normally.
- Users can restore Bigfoot to its previous dimensions.

### 7.3 Compatibility Requirements

- Inspect the existing Electron `BrowserWindow` configuration.
- Preserve the custom title bar.
- Preserve context isolation and security settings.
- Avoid interfering with title-bar dragging and resizing.
- Prefer native Windows functionality over simulated HTML/CSS flyouts.
- Preserve normal maximize and restore behavior.

### 7.4 Acceptance Criteria

1. Minimize works.
2. Maximize and restore work.
3. Close works.
4. Control order is correct.
5. Maximize/restore button appears in the correct position.
6. Native Windows Snap Layouts work where supported.
7. Snapped windows can be resized normally.
8. Existing title-bar interactions remain functional.

Actual Windows Snap Layout behavior must be tested on a compatible Windows desktop. Mocked tests alone are insufficient.

## 8. Application Security and Privacy

The application must maintain clear security boundaries between its modules.

### 8.1 Electron Security

- Keep privileged operations in the main process.
- Preserve `contextIsolation: true`.
- Preserve `nodeIntegration: false`.
- Preserve `sandbox: true`.
- Use narrow, validated IPC interfaces.
- Do not expose unrestricted Node.js functionality to the renderer.

### 8.2 Filesystem Security

- Restrict file operations to explicitly configured or user-selected roots.
- Canonicalize paths before checking containment.
- Protect against traversal, symlinks, junctions, UNC paths, and case differences.
- Validate attachments and imported files.
- Never recursively scan entire drives by default.

### 8.3 Personal Data Security

- Encrypt sensitive Auto Vault information.
- Mask sensitive fields by default.
- Require explicit user actions for reveal and copy.
- Do not expose Vault records through Telegram.
- Do not transmit private information to external AI services without explicit approval.

### 8.4 Logging

Never log:

- Passwords.
- Authentication tokens.
- API keys.
- Sensitive Vault fields.
- Complete personal records.
- Clipboard contents.
- Complete document contents.

Return sanitized errors to the renderer.

### 8.5 Network and Privacy

- Preserve local-first functionality.
- Do not introduce telemetry without explicit approval.
- Do not introduce unnecessary cloud dependencies.
- Clearly distinguish local processing from network-based communication.

## 9. Application-Wide Acceptance Principles

The following principles apply to all modules:

- Existing features must remain functional.
- Implemented Telegram commands must be accurately advertised.
- Telegram authorization must be validated in the main process.
- Filesystem access must enforce allowed-root restrictions.
- Auto Vault must support flexible records and data types.
- Auto Vault must support copy and drag-and-drop operations.
- Auto Vault data must remain protected and inaccessible to Telegram.
- Native Windows window controls must function correctly.
- Hybrid RAG must combine keyword and semantic retrieval.
- Document indexing and RAG must remain inside one application module.
- Citations must reference actual retrieved sources.
- No unsupported feature should be represented as implemented.
- Relevant automated tests must pass.
- `CURRENT_STAGE.md` must record actual implementation evidence.

## 10. Implementation Status Rules

Use the following status definitions throughout the repository:

| Status | Meaning |
|---|---|
| Implemented | Code exists and relevant functionality has been verified. |
| User-reported complete | User reports completion, but repository/runtime verification is pending. |
| Planned | Requirements are defined, but implementation is not yet complete. |
| In Progress | Implementation has started but acceptance criteria are incomplete. |
| Blocked | Implementation cannot proceed due to an identified dependency or issue. |

A completed UI does not establish that the underlying feature works.

A mocked unit test does not establish successful Windows desktop integration.

Do not claim that a module is complete merely because its interface or initial backend has been created.

Always update `CURRENT_STAGE.md` with:

- Actual implementation status.
- Files modified.
- Features implemented.
- Tests executed and their results.
- Security decisions.
- Known limitations.
- Unverified behavior.
- Exact next development step.

---

**End of Product Requirements — Bigfoot**