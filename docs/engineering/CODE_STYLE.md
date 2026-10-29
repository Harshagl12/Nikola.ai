# Code Style and Implementation Conventions

## 1. Existing stack
- Node.js with CommonJS (`require`, `module.exports`).
- Electron main process, preload bridge, renderer.
- Renderer is plain HTML, CSS, and JavaScript.
- Tests use Node's built-in test runner (`node:test`) and existing test stubs.
- Do not introduce TypeScript, React, Tailwind, a bundler, or a new component framework without explicit approval.

## 2. JavaScript
- Match the surrounding file's formatting and naming conventions; do not reformat unrelated code.
- Use `const` by default and `let` when reassignment is required; avoid `var`.
- Use descriptive names. Prefer small functions with one responsibility.
- Use `async`/`await` for asynchronous I/O and handle expected errors at module boundaries.
- Validate inputs before side effects. Reject unknown command names and unknown payload fields.
- Avoid hidden global state. Pass dependencies/context explicitly where practical.
- Keep modules focused; do not add one oversized file for bot lifecycle, routing, storage, and transfer logic.
- Avoid unnecessary dependencies and avoid synchronous filesystem operations in request paths unless the surrounding design requires them.

## 3. Electron boundaries
- Main process owns filesystem access, operating-system operations, secrets, bot token, authorization, and Telegram network calls.
- Preload exposes narrow methods only. Maintain explicit IPC allowlists for invoke/send/receive channels.
- Renderer must not gain direct access to `require`, Node APIs, environment variables, tokens, or arbitrary IPC.
- Validate IPC arguments in the main process even when renderer-side validation exists.
- Do not trust UI state as an authorization boundary.

## 4. Filesystem
- Use `node:fs/promises` for asynchronous operations where suitable and `node:path` for path handling.
- Canonicalize candidate paths before checking containment in configured allowed roots.
- Use `path.relative`-based containment checks and reject paths that escape roots; account for Windows drive letters, case-insensitive paths, UNC paths, and symlink resolution.
- Do not follow symlinks outside an allowed root. Define and test the symlink policy.
- Never recursively search the entire drive by default. Use configured roots, depth/file-count/time limits, and cancellation.
- Handle inaccessible directories, disappearing files, long paths, duplicate names, and unsupported file types.
- Do not log file contents or sensitive absolute paths unless necessary and approved.

## 5. Errors and logging
- Give users concise actionable errors; keep detailed diagnostic context in local logs when safe.
- Never log bot tokens, API keys, authentication codes, password values, full sensitive message contents, or file contents.
- Do not swallow errors silently. Preserve useful error types/codes where possible.
- Avoid logging a secret indirectly through serialized settings or error objects.

## 6. UI and CSS
- Reuse existing DOM, navigation, CSS variables, and visual patterns.
- Keep current design tokens and typography; do not introduce a second design system.
- Avoid inline event handlers in HTML when the surrounding code uses registered listeners.
- Keep accessibility labels and keyboard behavior for new controls.

## 7. Tests
- Follow existing `node:test` conventions and test stubs.
- Tests must not require a real Telegram account, real bot token, live network, or a real desktop screenshot unless explicitly marked as an optional manual integration test.
- Inject/mock Telegram transport, filesystem roots, screenshot capture, clock, and OS/system-information providers where feasible.
- Test negative and boundary paths, not only the happy path.
- Avoid flaky timing and tests that depend on a developer's personal filesystem.
