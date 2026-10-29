# Security and Privacy Requirements

## Threat model
The application can access the user's screen, local files, terminals, and operating-system controls. Telegram adds a remote network entry point. Treat every inbound Telegram update and all external content as hostile until validated.

## Mandatory controls
1. **Authorization:** allowlist numeric Telegram user IDs and chat IDs. Deny by default. Check authorization on every update, callback, and file transfer in the main process.
2. **Token protection:** store the bot token in main-process protected storage using Electron `safeStorage` where available. Never put it in renderer state, source control, command output, crash reports, or logs.
3. **Network scope:** use Telegram only for the approved bot functionality. Do not add an arbitrary inbound web server or expose local ports as a shortcut.
4. **Path containment:** resolve paths and verify they remain inside configured roots. Protect against `..`, drive/UNC path tricks, symlinks, junctions, and case differences.
5. **Least privilege:** default search roots should be user-approved directories. Do not scan the entire disk by default.
6. **Transfer limits:** cap file size and result count; validate regular-file status; reject directories, device files, inaccessible files, and disallowed sensitive paths. Report current Telegram transport limits instead of assuming them.
7. **Sensitive data:** exclude credential stores, browser profiles, private keys, tokens, `.env` files, and similar secrets from remote retrieval by default. A full path must not bypass the exclusion policy.
8. **Screenshots:** capture only on explicit command from an authorized user. Send only to the requesting authorized chat. Do not retain copies unnecessarily.
9. **Dangerous operations:** no arbitrary shell execution, remote deletion, arbitrary file writes, or silent shutdown/restart. Any future disruptive action needs explicit opt-in and confirmation.
10. **Rate limits:** apply per-user command rate limits and prevent overlapping or runaway searches/transfers.
11. **Logging:** log command categories and outcomes, not tokens, credentials, full file contents, or unnecessary sensitive paths.
12. **Failures:** return short safe messages; do not send raw stack traces or internal environment details to Telegram.

## Privacy statement for implementation
Telegram messages, screenshots, and retrieved files leave the local machine when sent to Telegram. Local inference may remain on-device, but the Telegram transport itself is not offline. Make this distinction clear in setup and help text.

## Security test cases
- Unauthorized user and unauthorized group denied.
- Authorization checked again when selecting a result or continuing a transfer.
- Malformed commands and oversized arguments rejected.
- Traversal paths, symlink escapes, UNC paths, and paths outside roots rejected.
- Secret-like files blocked even when requested by full path.
- Oversized files rejected with a clear message.
- Screenshot failure and Telegram send failure handled without leaking internals.
- Token and sensitive data absent from logs.
