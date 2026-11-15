# AUTO_VAULT.md

# Bigfoot Auto Vault

## 1. Overview

Auto Vault is a local-first information and record management module inside the Bigfoot desktop application. It allows users to securely store, organize, retrieve, copy, and manage different types of personal information and documents from one centralized interface.

The module is designed to make frequently used information accessible without requiring users to repeatedly search through files, notes, or other applications.

Auto Vault is a manual, user-controlled system. Users decide what information to save, when to access it, and when to copy or transfer it.

**Core principle:** Store information locally, protect sensitive data, and give users complete control over how their records are accessed and used.

## 2. Product Goals

Auto Vault should:

- Provide a centralized location for different types of personal information.
- Support multiple data types instead of restricting users to predefined text fields.
- Allow users to create, edit, view, search, organize, and delete records.
- Support copying individual fields and complete records to the clipboard.
- Support drag-and-drop interactions for files and supported items.
- Protect sensitive information through secure local storage.
- Provide a simple and consistent interface that follows Bigfoot's existing design.
- Work independently without requiring cloud storage or external services.

## 3. User Interface and Navigation

### 3.1 Sidebar Placement

Auto Vault must appear in the Bigfoot application's main sidebar, immediately above the Models option.

The sidebar order should preserve the existing navigation structure while introducing Auto Vault in the requested position.

### 3.2 Auto Vault Main Interface

The main interface should provide:

- A record overview.
- Category navigation.
- Search functionality.
- A button to create a new record.
- Recently accessed records.
- Pinned or frequently used records.
- Record details and editing controls.
- File and attachment management.

The interface must follow the existing Bigfoot UI design system, including its spacing, typography, colors, icons, and interaction patterns.

Do not introduce a separate frontend framework or redesign unrelated modules to implement Auto Vault.

### 3.3 Record Details View

When a user opens a record, the interface should display its available fields and attachments.

Each field should support appropriate actions depending on its data type.

Examples:

- Copy field value.
- Edit field.
- Reveal or hide sensitive values.
- Open or preview supported attachments.
- Remove an attachment.
- Delete the record.

Sensitive values must remain masked by default.

## 4. Record Management

Auto Vault must support complete record management operations.

### 4.1 Create Records

Users must be able to create records with:

- A record title.
- A category.
- An optional description.
- One or more fields.
- Optional attachments.
- Custom field names.
- Appropriate field types.

Users should not be restricted to a fixed number of fields.

### 4.2 Edit Records

Users must be able to:

- Modify existing field values.
- Add new fields.
- Remove fields.
- Change field labels and supported types.
- Update categories.
- Add or remove attachments.
- Update record descriptions.

Changes must be saved safely without corrupting existing records.

### 4.3 View Records

Users must be able to open and inspect saved records.

Sensitive fields such as passwords and credentials must be masked by default and revealed only through an explicit user action.

### 4.4 Delete Records

Users must be able to delete individual records.

Deletion should require an appropriate confirmation to prevent accidental data loss.

### 4.5 Search and Organization

Auto Vault should support:

- Searching by record title.
- Searching by category.
- Searching by supported non-sensitive field values.
- Filtering records by category.
- Pinning frequently accessed records.
- Displaying recently accessed records.
- Sorting records where appropriate.

Sensitive values must not be exposed through search indexes, logs, or unintended search results.

## 5. Supported Data Types

Auto Vault should support different information types through a flexible field system.

| Data type | Purpose |
|---|---|
| Text | Names, labels, and short information |
| Long Text | Descriptions and detailed information |
| Email | Email addresses |
| Phone | Contact numbers |
| Number | Numeric values |
| Date | Dates and important events |
| Password | Passwords and sensitive credentials |
| Address | Residential and other addresses |
| URL | Website and reference links |
| Document | PDF and other supported files |
| Image | Images and photographs |
| Custom | User-defined information types |

The application should provide appropriate input controls and display formats based on the selected field type.

The data model should remain extensible so additional field types can be introduced without redesigning the entire module.

## 6. Categories

Auto Vault should provide predefined categories while allowing users to create custom categories.

Initial categories:

1. Personal
2. Education
3. Career / Job Applications
4. Family / Emergency
5. Travel
6. Passwords / Credentials
7. Documents
8. Custom

Users should be able to assign records to categories and organize their information accordingly.

The category system must not prevent users from creating records containing different combinations of data types.

## 7. Clipboard Integration

Clipboard functionality is a core feature of Auto Vault.

### 7.1 Copy Individual Fields

Users must be able to copy individual field values using an explicit copy action.

Examples:

- Copy an email address.
- Copy a phone number.
- Copy an address.
- Copy a password.
- Copy a website URL.

### 7.2 Copy Multiple Fields

Where appropriate, users should be able to select multiple fields and copy their values together in a readable format.

### 7.3 Copy Complete Records

Users should be able to copy a complete record in a structured, readable format.

The copied content should preserve field labels and values.

### 7.4 Clipboard Security

- Clipboard access must happen only after an explicit user action.
- Sensitive information must never be copied automatically.
- Password fields must require a deliberate copy action.
- Clipboard content must not be written to application logs.
- The application should not silently transmit clipboard contents.
- Clipboard clearing, if implemented, must not interfere with unrelated clipboard content without clear user consent.

## 8. Drag-and-Drop Integration

Drag-and-drop is another core interaction requirement.

### 8.1 Drag Files into Auto Vault

Users should be able to drag supported files from Windows File Explorer into the Auto Vault interface.

Examples include:

- PDF documents.
- Images.
- Text documents.
- Other explicitly supported file formats.

The application allows users to associate dropped files with an existing record or create a new record containing the attachment.

### 8.2 Drag Attachments Out

Supported attachments and files can be dragged directly out of Auto Vault into external Windows applications (e.g., Windows File Explorer, Chrome, Word, Desktop, Slack, VS Code) using Electron's native event.sender.startDrag({ file, icon }) via vault:attachment-drag-out. The main process resolves the canonical, validated storage path within the application's secure vault attachments directory. Internal raw storage paths are never leaked to or controlled by the renderer.

### 8.3 Drag Field Values and Records

- Individual field rows feature an explicit drag handle allowing users to drag values (emails, phone numbers, URLs, addresses, IDs) directly into compatible external applications and browser input fields via standard text/plain and text/uri-list data transfers.
- Masked sensitive fields drag masked values unless explicitly revealed by the user.
- Record cards can be dragged out into text editors or external applications to drop a clean text summary of the record, or dropped onto category chips to reassign categories.

### 8.4 Drag Records Between Categories

Users should be able to move records between categories through drag-and-drop where the interface supports category-based organization.

### 8.5 Drag-and-Drop Validation

All dropped files must be treated as untrusted input.

The application must:

- Validate file types.
- Enforce configurable file-size limits.
- Validate file paths.
- Prevent unauthorized path traversal.
- Handle unsupported files gracefully.
- Avoid executing dropped files.
- Avoid automatically opening potentially unsafe files.
- Prevent duplicate or incomplete attachment operations from corrupting records.

Drag-and-drop must not become a mechanism for unrestricted filesystem access.

## 9. Local Storage and Data Architecture

Auto Vault must follow a local-first architecture.

### 9.1 Storage Requirements

- Store records on the user's local machine.
- Avoid mandatory cloud storage.
- Avoid external database services.
- Keep record metadata and attachments organized.
- Support reliable record updates and deletion.
- Handle application restarts without losing saved information.

### 9.2 Data Model

The record structure should support flexible fields rather than relying on a fixed database schema for every possible information type.

A conceptual record may contain:

- Record ID.
- Record title.
- Category ID.
- Description.
- Created timestamp.
- Updated timestamp.
- Custom fields.
- Attachment references.
- Pinned status.
- Last accessed timestamp.

Each field may contain:

- Field ID.
- Field name.
- Field type.
- Field value.
- Sensitive-field indicator.
- Optional display metadata.

The actual storage format and database implementation must be selected after inspecting the existing Bigfoot repository and its storage conventions.

This document describes the required architecture and behavior; it does not claim that a particular database or schema has already been implemented.

### 9.3 Attachment Storage

Attachments should be stored locally using controlled application-managed storage.

The system should maintain references between records and their attachments.

Attachment handling must support:

- Safe file naming.
- File-type validation.
- File-size validation.
- Duplicate handling.
- Attachment removal.
- Consistent metadata.
- Safe access to stored files.

Deleting a record should handle its associated attachments according to a clearly defined deletion policy.

## 10. Security and Privacy

Auto Vault may contain personal information, credentials, and sensitive documents. Security must be considered a core requirement rather than an optional enhancement.

### 10.1 Sensitive Data Protection

- Sensitive values must be protected at rest.
- Use Electron's `safeStorage` where supported for encryption of sensitive values.
- Encryption and decryption operations must remain in the trusted main process.
- Sensitive values must be masked by default.
- Revealing sensitive values must require an explicit action.
- Plaintext sensitive values must not appear in logs or diagnostic output.

If secure storage is unavailable or encryption fails, the application must not silently fall back to storing sensitive values in plaintext. It should communicate the limitation and prevent unsafe storage of those values.

### 10.2 Electron Security Boundaries

Auto Vault must preserve Bigfoot's existing Electron security architecture:

- `contextIsolation: true`
- `nodeIntegration: false`
- `sandbox: true`
- Explicit preload APIs.
- IPC allowlists.
- Main-process validation.
- No unrestricted renderer access to Node.js or the filesystem.

All storage and sensitive operations must be exposed through narrowly scoped, validated IPC operations.

### 10.3 Privacy

- Auto Vault data must remain local.
- No automatic cloud uploads.
- No automatic external AI processing.
- No hidden transfer of stored records.
- No unnecessary collection of personal information.
- No sensitive values in logs or error messages.

### 10.4 Telegram Isolation

Telegram integration must remain separate from Auto Vault.

Telegram must not be able to:

- Read Auto Vault records.
- Search Auto Vault data.
- Export Vault contents.
- Access Vault attachments.
- Modify or delete Vault records.
- Retrieve stored passwords or credentials.

Auto Vault must not expose its data through Telegram commands or remote messaging workflows.

## 11. Application Integration

Auto Vault must integrate with Bigfoot without affecting existing modules.

Integration requirements:

- Add Auto Vault to the sidebar above Models.
- Follow the existing navigation and view-switching mechanism.
- Preserve the existing Vision module.
- Preserve Telegram functionality.
- Preserve existing Models functionality.
- Use the existing Electron main-process and preload architecture.
- Avoid unnecessary changes to unrelated application modules.

Auto Vault must operate as an independent module with clearly defined responsibilities.

## 12. Suggested Module Responsibilities

The implementation should separate responsibilities to keep the module maintainable.

| Component | Responsibility |
|---|---|
| Auto Vault UI | Record overview, categories, forms, and interactions |
| Record Manager | Create, read, update, delete, and organize records |
| Field Manager | Manage flexible field types and values |
| Storage Layer | Persist records and metadata locally |
| Encryption Service | Protect sensitive values |
| Attachment Manager | Validate and manage local attachments |
| Clipboard Service | Perform explicit copy operations |
| Drag-and-Drop Handler | Manage validated file and item transfers |
| IPC Layer | Secure communication between renderer and main process |

These are logical responsibilities, not mandatory separate files. The actual file structure should follow the repository's existing conventions.

## 13. Error Handling

Auto Vault must handle common failures without crashing the application.

Examples:

- Failed record creation.
- Failed record updates.
- Storage unavailable.
- Encryption failure.
- Unsupported file type.
- File exceeds size limit.
- Invalid file path.
- Failed attachment import.
- Failed clipboard operation.
- Missing or corrupted attachment.
- Invalid field value.
- Duplicate record or attachment conflicts.

Errors should be understandable to users while avoiding the exposure of sensitive information.

Failed operations should not leave partially saved or corrupted records.

## 14. Testing Requirements

### 14.1 Record Management Tests

- Create a record.
- View a record.
- Update a record.
- Delete a record.
- Add and remove custom fields.
- Change record categories.
- Search records.
- Pin and unpin records.

### 14.2 Data Type Tests

- Save and retrieve each supported field type.
- Validate email and phone fields where appropriate.
- Handle long-text values.
- Handle date values.
- Protect password fields.
- Handle custom field types.

### 14.3 Clipboard Tests

- Copy an individual field.
- Copy multiple selected fields.
- Copy a complete record.
- Verify explicit user action is required.
- Verify sensitive values are not logged.

### 14.4 Drag-and-Drop Tests

- Import supported files.
- Reject unsupported files.
- Reject files exceeding configured limits.
- Handle duplicate attachments.
- Associate attachments with records.
- Remove attachments safely.
- Test supported drag-out behavior.
- Move records between categories.

### 14.5 Security Tests

- Verify sensitive values are encrypted at rest.
- Verify sensitive fields are masked by default.
- Verify reveal actions are explicit.
- Verify encryption failures do not cause plaintext fallback.
- Verify renderer cannot access unrestricted filesystem operations.
- Verify IPC validates requests.
- Verify Telegram cannot access Vault records or attachments.

### 14.6 Regression Tests

Verify that Auto Vault changes do not break:

- Vision.
- Telegram.
- Models.
- Existing navigation.
- Application startup.
- Existing settings.
- Window controls.

## 15. Acceptance Criteria

Auto Vault can be considered functionally complete when:

1. Auto Vault appears above Models in the sidebar.
2. Users can create, view, edit, and delete records.
3. Users can create records with multiple supported data types.
4. Users can add custom fields.
5. Users can organize records using predefined and custom categories.
6. Users can search, pin, and access recent records.
7. Users can explicitly copy individual fields.
8. Users can copy multiple fields and complete records.
9. Users can drag supported files into Auto Vault.
10. Users can associate attachments with records.
11. Supported attachments can be dragged out safely.
12. Records can be moved between categories through supported drag-and-drop interactions.
13. Sensitive information is masked by default and securely protected at rest.
14. Failed encryption does not result in silent plaintext storage.
15. Auto Vault works without cloud storage or external AI services.
16. Telegram cannot access Auto Vault data.
17. Existing Bigfoot modules continue to function.
18. Automated tests cover core functionality, security, and regression scenarios.

## 16. Implementation Guidelines

Implementation must follow these rules:

- Inspect the existing repository before creating or modifying files.
- Follow the current Electron and plain JavaScript architecture.
- Reuse existing UI patterns and components where possible.
- Do not introduce unnecessary dependencies.
- Do not migrate the frontend to React, TypeScript, or another framework without approval.
- Do not introduce a Chrome extension or browser form-injection system.
- Do not implement automatic form inspection, automatic form filling, or automatic form submission.
- Keep all record operations user-controlled.
- Implement and test one functional area at a time.
- Preserve existing module functionality.
- Update `CURRENT_STAGE.md` after implementation work with completed features, modified files, tests, and remaining tasks.

## 17. Implementation Status

This document defines the intended Auto Vault requirements and implementation direction.

The presence of a requirement in this document does not mean that the feature is already implemented.

Every feature must be verified against the actual repository and tested before being marked complete.

Maintain clear distinctions between:

- **Planned:** Defined in this document but not yet implemented.
- **In Progress:** Implementation has started but is not complete.
- **Implemented:** Code exists and the relevant functionality has been verified.
- **Tested:** Relevant automated or manual tests have passed.

The implementation status must be maintained in `CURRENT_STAGE.md`.

---

**End of AUTO_VAULT.md**