# Progress

One line per task. Tick it (`[x]`) in the same PR that completes it, with the PR number.
Work the earliest open milestone first, one task per night. A milestone is done when all its tasks are ticked
**and** its "Done when" check has passed. Tasks marked **(Leon)** or **(Claude)** are not for the nightly agent —
skip them and take the next one.

## M0 — Foundation

- [x] M0.1 Specs: PRD, TDD, PROGRESS, DECISIONS, PROCESS, AGENTS (Claude) (initial commit)
- [x] M0.2 Workspace: root `package.json` with workspaces `packages/*`; `tsconfig.base.json`; empty `core`, `cli`,
      `web` packages with one passing test each; scripts `typecheck`, `test`, `check` (PR #1)
- [x] M0.3 CI: `.github/workflows/ci.yml` runs `npm ci && npm run check` on push and PR (Node 26) (PR #2)
- [x] M0.4 Fixture guard: `tools/check-fixtures.ts` (TDD "Fixtures" rules), wired into `check` (PR #3)
- [x] M0.5 Branch protection on `main`: required CI check from M0.3, PRs only (Claude)
      (GitHub branch protection; PR #23 verified red with a failing test, then green after the fix)

Done when: a PR with a deliberately failing test goes red, and green after the fix.

## M1 — Claude Code parser and normalised model

- [x] M1.1 Types for the normalised model (`core/model.ts`) exactly as in TDD (PR #6)
- [x] M1.2 `tools/make-fixture.ts` + fixture `claude-basic` (prompt → thinking → 3 tool calls → answer) (PR #7)
- [x] M1.3 Claude Code parser: messages, thinking, tool call/result pairing, durations, usage per request (PR #8)
- [x] M1.4 Subagent lanes (`isSidechain`), `pr-link`, `custom-title`, `cost-state`; fixture `claude-subagent` (PR #11)
- [x] M1.5 File operations from `Read`/`Edit`/`Write`/`MultiEdit`; fixture `claude-files` (PR #14)
- [x] M1.6 Robustness: bad JSON lines, unknown types, truncated last line → warnings, never throw; fixture `claude-broken` (PR #15)

Done when: all Claude Code fixtures match `expected.json`; Claude runs the parser on 3 real local sessions
(not committed) and reports warnings count = 0 for known types.

## M2 — More sources

- [x] M2.1 Format detection (`core/detect.ts`) with tests on all fixtures (PR #16)
- [x] M2.2 Codex parser (TDD record list); fixtures `codex-basic`, `codex-aborted` (PR #19)
- [x] M2.3 Codex file operations from `apply_patch`; fixture `codex-patch` (PR #20)
- [x] M2.4 Capture the OpenClaw session format from the server, write it into TDD, build a synthetic fixture (Claude) (PR #22)
- [x] M2.5 OpenClaw parser per M2.4 (PR #23)

Done when: one real session from each source parses with no unknown-type warnings (checked by Claude, logs not committed).

## M3 — CLI summary

- [x] M3.1 `atv <file>`: overview block (TDD Session totals) as plain text; `--json` prints the normalised session (PR #24)
- [x] M3.2 Cost: `cost-state` when present, else `core/prices.ts` estimate marked `~` (PR #25)
- [x] M3.3 `atv <dir>`: table of all sessions in a directory (date, source, duration, tokens, cost, title), newest first (PR #26)

Done when: `atv ~/.claude/projects/<p>/` lists real sessions with sensible numbers (Claude checks 2 by hand).

## M4 — Web viewer

- [x] M4.1 `packages/web` skeleton: esbuild bundle, drag-and-drop / file picker, parse in a Web Worker, Overview view (PR #27)
- [x] M4.2 Timeline: virtualised rows, time axis, colour by kind, subagent lanes collapsible, failed tools marked (PR #28)
- [x] M4.3 Step inspector: side panel with full content, raw line numbers, truncation with "show all" (PR #29)
- [x] M4.4 `atv open <file>`: serves the bundle on 127.0.0.1 with a random port and the session preloaded (PR #30)
- [x] M4.5 Playwright smoke: load each fixture, overview numbers equal `expected.json`, click a tool step, inspector opens (PR #31)
- [x] M4.6 No-network test: bundle contains no `fetch`/`XMLHttpRequest`/`WebSocket`; e2e asserts zero requests after load ([PR #32](https://github.com/RivkindLeon/agent-trace-viewer/pull/32))

Done when: Leon opens a real bad night of the `codex` agent and finds the stuck part (Leon).

## M5 — Insights

- [x] M5.1 Tokens & context chart (SVG): input/cache/output per request, compaction markers ([PR #33](https://github.com/RivkindLeon/agent-trace-viewer/pull/33))
- [x] M5.2 Files view with links to steps ([PR #34](https://github.com/RivkindLeon/agent-trace-viewer/pull/34))
- [x] M5.3 Tools view: calls, failures, total/median duration ([PR #35](https://github.com/RivkindLeon/agent-trace-viewer/pull/35))
- [x] M5.4 Analyses `repeatedCommand`, `sameFailure` with fixtures `stuck-repeat`, `stuck-same-failure` ([PR #36](https://github.com/RivkindLeon/agent-trace-viewer/pull/36))
- [x] M5.5 Analyses `editRevert`, `longGap`, `contextPressure` with fixtures ([PR #39](https://github.com/RivkindLeon/agent-trace-viewer/pull/39))
- [x] M5.6 Stuck panel in the UI: findings list, click → timeline jumps and highlights the span ([PR #40](https://github.com/RivkindLeon/agent-trace-viewer/pull/40))

Done when: each finding fixture shows exactly its expected findings in CLI `--json` and in the UI.

## M6 — Share

- [x] M6.1 `core/redact.ts` + report; fixture `redaction` with planted fake secrets of every pattern ([PR #41](https://github.com/RivkindLeon/agent-trace-viewer/pull/41))
- [x] M6.2 `atv export <file> -o out.html`: single file, redacted by default, `--no-redact` needs confirmation flag ([PR #42](https://github.com/RivkindLeon/agent-trace-viewer/pull/42))
- [x] M6.3 Export e2e: open from `file://`, zero network requests, no planted secret present in the HTML ([PR #43](https://github.com/RivkindLeon/agent-trace-viewer/pull/43))
- [x] M6.4 Performance: `tools/perf.ts` 5 MB session < 1.5 s parse+analyse in CI; timeline scroll stays responsive ([PR #44](https://github.com/RivkindLeon/agent-trace-viewer/pull/44))

Done when: Claude exports a real session, greps the HTML for the user's name, home path and known key prefixes — nothing found.

## M7 — Public launch

- [x] M7.1 Final name, npm package name check (Leon) ([PR #45](https://github.com/RivkindLeon/agent-trace-viewer/pull/45))
- [x] M7.2 Demo site: build `dist/` with 3 bundled synthetic samples (good run, looping run, subagents); mobile layout ([PR #46](https://github.com/RivkindLeon/agent-trace-viewer/pull/46))
- [x] M7.3 Deploy demo (static hosting decision — Leon), link in README
      ([PR #50](https://github.com/RivkindLeon/agent-trace-viewer/pull/50)). Public static Site:
      https://agent-log-lens-demo.leonr236.chatgpt.site/. HTTP assets and 390 px Chromium smoke passed;
      a check on Leon's physical phone remains unverified.
- [x] M7.4 README: what/why, 20-second GIF, install, privacy section, supported formats ([PR #47](https://github.com/RivkindLeon/agent-trace-viewer/pull/47))
- [x] M7.5a `npm publish --dry-run` on the standalone release; verify package contents and an offline
      clean-prefix `npx agent-log-lens` invocation ([PR #51](https://github.com/RivkindLeon/agent-trace-viewer/pull/51)).
      The initial `packages/cli` dry run omitted both bins; PR #48 added the standalone release package.
      The 2027-01-02 dry run passed.
- [ ] M7.5b Publish `agent-log-lens@0.1.0` to npm and verify registry-backed `npx` on a clean machine.
      On 2027-01-02 `npm whoami` returned ENEEDAUTH and the protected secret store was empty;
      `npm view agent-log-lens version` returned 404. No live publish was attempted. Do not publish the
      private workspace package.
- [x] M7.6 Launch post draft: "What I learned reading 100 nights of my coding agent" (Claude drafts, Leon edits) ([PR #49](https://github.com/RivkindLeon/agent-trace-viewer/pull/49); empirical claims and links explicitly await verification before publication)

Done when: the demo link works on Leon's phone; `npx <name> <file>` works on a clean machine.
