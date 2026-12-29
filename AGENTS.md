# Rules for AI agents in this repository

- **English only** in code, docs, UI strings, commits and PRs (D-003).
- **No real session logs, ever** — not in fixtures, tests, docs or PR descriptions (D-004). Use
  `tools/make-fixture.ts`. Example paths are `/Users/demo` and `/home/demo`.
- **No network** in `packages/core` and `packages/web` runtime code (PRD "Privacy").
- `packages/core` is pure: no `fs`, `path`, `process`, DOM. It must run in Node and in the browser.
- Parsers never throw on input: unknown or broken lines become `warnings`.
- `docs/DECISIONS.md` is append-only.
- One task per PR; tick it in `docs/PROGRESS.md` in the same PR.
- Merge your own PR only through the merge gate in `docs/PROCESS.md` (green CI on the exact head SHA,
  `gh pr merge --merge --match-head-commit`). Never push to `main`, never force-push, never use `--admin`.
- Never ask the owner a question: resolve it yourself and record the decision in `docs/DECISIONS.md`.
- `npm run check` must be green before a PR is opened. Do not delete or skip tests to make it green.
