# Development Workflow for AI-Assisted Changes

## Before coding
1. Read `AGENTS.md` and the relevant engineering docs.
2. Inspect `git status --short` and the current branch.
3. Trace existing code paths and identify reusable modules.
4. Write a short plan: files to change, interfaces, security implications, and tests.
5. Ask before adding a dependency, changing frameworks, or expanding scope.

## While coding
- Work in a focused feature branch when Git is available.
- Implement a vertical slice rather than scaffolding many unused abstractions.
- Keep secrets and privileged operations in the main process.
- Add tests alongside each service or behavior.
- Do not change unrelated UI, formatting, or existing behavior.
- Keep planned features clearly distinguished from implemented features.

## Before finishing
Run the most relevant tests, then the full suite if dependencies and environment permit. Useful repository command:
```bash
npm test
```
For Windows-native, Electron, Telegram, screen capture, or filesystem integration, distinguish automated unit tests from manual tests. Do not claim a runtime integration test based on a mocked unit test.

Review:
```bash
git diff --check
git diff --stat
git status --short
```

## Required `CURRENT_STAGE.md` checkpoint
Create/update the repository-root `CURRENT_STAGE.md` after each feature task:
- Current goal and status.
- Summary of changes.
- Files created/changed.
- Tests/commands actually run and results.
- Security decisions and known risks.
- Known limitations and unverified behavior.
- Exact next step.

## Definition of done
A task is done only when its acceptance criteria are implemented, relevant tests are added and run where possible, security boundaries are checked, docs/checkpoint are updated, and remaining limitations are explicitly reported.
