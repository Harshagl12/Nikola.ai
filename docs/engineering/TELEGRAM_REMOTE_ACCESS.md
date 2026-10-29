# Telegram Remote Access — Implementation Specification

**Status:** Planned; not yet implemented or runtime-verified.

## Goal
Let an explicitly authorized user interact with their own running Bigfoot Windows installation from Telegram, with file retrieval as the primary workflow.

## Commands and semantics

| Command | Behavior |
|---|---|
| `/start` | Explain authorization and setup state. Do not disclose token/config details. |
| `/help` | Short usage guide. |
| `/commands` | List only commands that are implemented and enabled, with syntax and permission notes. |
| `/status` | Report Bigfoot/bot/local-agent readiness. Avoid secrets and unnecessary path disclosure. |
| `/system` | Return supported OS, uptime, CPU and memory metrics. |
| `/storage` | Return free/total space and used percentage for each accessible drive. |
| `/screenshot` | Capture the current desktop on demand and send it to the requesting authorized chat. |
| `/folders` | List the exact allowed search roots and their filesystem availability. |
| `/find "text"` | Search filenames containing the literal text in configured roots. |
| `/find "text" --starts-with` | Search filenames beginning with the literal text in configured roots. |
| `/get 1` | Send a file identified by the most recent search result number for that same authorized chat/user. |
| `/get "C:\\path\\file.pdf"` | Send a file by full path only after canonical path and policy checks. |
| `/ls "path"` | List entries inside configured roots; reject paths outside roots. |
| `/recent` | List a bounded number of recently modified files from configured roots. |
| `/processes` | Optional P1: safe process summary without command-line arguments or sensitive details. |
| `/cancel` | Cancel a cancellable active search or transfer. |

Do not advertise optional commands until implemented. Do not add arbitrary shell/PowerShell commands.

## File-search behavior
- Support spaces and quoted names.
- Search filename only by default; do not inspect file contents.
- `--starts-with` is case-insensitive on Windows unless source/runtime behavior requires a documented alternative.
- Return a bounded result list with a stable, short result number, filename, size, modification time, and a safely formatted path.
- Store search results per authorized chat/user, with expiry and a maximum count.
- Revalidate the chosen path at retrieval time; a search result is not permanent authorization.
- Search configured roots only, with maximum depth, file count, elapsed time, and cancellation limits.
- Exclude sensitive directories and secret-like files by default.
- Clearly distinguish “no matches,” “partial search due to limits/permissions,” and “search failed.”

## File-transfer behavior
- Send the actual file through Telegram.
- Recheck authorization, root containment, file existence, file type, file size, and sensitive-file policy immediately before upload.
- Do not allow a numbered result belonging to one user/chat to be fetched by another.
- Handle Telegram API size limits, timeout, interruption, and network errors.
- Avoid temporary copies when possible; if temporary files are required, clean them up reliably.
- Do not silently zip folders or recursively export directory trees.

## Setup and configuration
- Bot token must be entered/configured through a secure main-process-controlled path and stored protected where supported.
- Authorized Telegram user ID and chat ID must be configured explicitly.
- Allowed search roots must be user-selected/configured and visible in setup/help.
- Do not place real credentials in `.env` committed to the repository, tests, fixtures, screenshots, or docs.
- Decide polling/webhook mode based on the local desktop use case; avoid opening inbound ports unless explicitly approved. Document retry/backoff and shutdown behavior.

## Acceptance tests
- `/commands` lists exact implemented commands.
- Authorized request works; unauthorized user and group fail closed.
- Prefix and contains searches differ correctly.
- Quoted filenames and paths containing spaces parse correctly.
- Multiple matches are numbered; `/get N` sends the selected file.
- Results cannot be reused across different chats/users.
- Full path cannot escape allowed roots, including via traversal and symlinks.
- Secret files and blocked locations cannot be retrieved by name or full path.
- Screenshot is captured only on request and only sent to the authorized requester.
- Storage values are sourced from OS APIs, not estimated.
- Network errors, timeouts, cancellation, missing files and oversized files are handled.
