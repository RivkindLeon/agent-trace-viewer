# Decisions

Append-only journal. Entries are never edited or removed; a changed decision is a new entry that says which
one it replaces.

## D-001 — 2026-11-25 — Local-first, no server

Logs contain code, paths and sometimes secrets. Parsing happens in the CLI or in the browser; nothing is
uploaded. This is also the main selling point against hosted observability tools.

## D-002 — 2026-11-25 — TypeScript, Node 26 type stripping, esbuild only for the browser

Same approach as Leon's other projects: no build step for core/CLI/tests; one small build dependency for the
web bundle. Preact for UI, hand-written SVG charts.

## D-003 — 2026-11-25 — Repository language is English

Portfolio project for an international audience: code, docs, UI, commits in English.

## D-004 — 2026-11-25 — Synthetic fixtures only

Real session logs are never committed, not even redacted. Fixtures are generated from invented scenarios in
the agents' real record shapes. Real logs are used only locally for manual checks.

## D-005 — 2026-11-25 — Nightly agent implements, never merges

The `codex` agent on the OpenClaw server takes one task per night, opens a PR with `npm run check` green and
stops. Merge after review (process in `PROCESS.md`).

## D-006 — 2026-11-25 — Public repository from day one, MIT

Answers Q-2. The repository is public from the first commit: the portfolio value includes the visible history of a
project built by a nightly agent. Consequences: everything in the repo, including PR descriptions and fixtures, is
public — the no-real-logs rule (D-004) matters even more; branch protection with a required CI check becomes
available (PROGRESS M0.5).

## D-007 — 2026-12-28 — Token chart context semantics

Show one point for each normalized step carrying request usage. For Codex, `input` already includes cache
tokens, so fresh input is `max(0, input - cacheRead - cacheWrite)`; for Claude Code and OpenClaw, `input` is
fresh input. Per-request context is fresh input + cache read + cache write, excluding output. Cumulative tokens
add these input categories and output once per recorded request. A mismatch between per-request increments and
the session total is possible when a source exposes only cumulative usage; the chart does not invent missing
request records. Compaction markers use their step positions and do not reset cumulative usage.

## D-008 — 2026-12-29 — Derived findings in CLI JSON

M5.4 findings are computed from normalized steps rather than stored by parsers. The CLI's `--json` object
includes a derived `findings` array so synthetic fixtures can verify detection end to end; parsers keep their
base Session contract. Each finding holds ordered step IDs and a summary without raw command inputs or error
text. M5.6 can use the same pure analyzer for links and highlighted spans in the viewer.

## Open questions

- **Q-1** Final name (candidates: `tracelens`, `agentscope`, `replaykit`, `atv`) — needs an npm/GitHub name check. (Leon)
- **Q-3** Demo hosting: GitHub Pages vs the OpenClaw server behind Caddy. (Leon)

## D-007 — 2026-12-29 — Nightly agent merges its own PRs (replaces D-005)

Owner decision: the nightly `codex` agent works fully autonomously. It resolves questions itself (recorded here),
fixes red CI, self-reviews and merges its own PRs once the merge gate in `PROCESS.md` is green. No human review.

## D-009 — 2026-12-30 — Conservative evidence for M5.5 findings

Detect edit reversions only from explicit successful replacement strings on normalized edit steps, not inferred
patch text or a file's final state. Do not label ordinary user wait or accounted tool execution as a long gap.
When a request's model cannot be identified uniquely from the normalized session, omit context-pressure findings
rather than assign an arbitrary context window. The first window table includes only model IDs verified against
official provider documentation on 2026-12-30; unknown models produce no pressure finding.

## D-010 — 2026-12-30 — Redact nested keys and secret-named fields

Export redaction must cover arbitrary normalized tool input, not just displayed text. Recursively redact string
keys as well as values, and replace values of secret-named object fields in full. An unterminated private-key
begin marker consumes the remainder of that string. These conservative rules may hide benign data but prevent
partial disclosure of opaque tool inputs. The report counts replacements by category, without recording matches.

## D-011 — 2026-12-30 — Explicit unredacted export and no overwrite

`atv export` defaults to redacted HTML. An unredacted file requires both `--no-redact` and
`--confirm-unredacted` in the same invocation; there is no interactive prompt, so scripted use remains explicit.
Exports use exclusive creation and refuse to replace any existing file, including the source log. The redaction
report prints category counts only. This chooses a reversible safe default without blocking local sharing.

## D-012 — 2026-12-30 — Final name: Agent Log Lens (answers Q-1)

Use **Agent Log Lens** as the public product name and `agent-log-lens` as the intended unscoped npm package.
On 2026-12-30, the npm registry returned 404 for `agent-log-lens`, while `tracelens`, `agentscope`, `atv`, and
`agent-trace-viewer` were occupied. A GitHub repository-name search found no exact `agent-log-lens` match;
availability is not a reservation, so M7.5 must recheck before publishing. Keep the existing repository URL,
internal workspace package scope, and `atv` command stable; add `agent-log-lens` as a CLI bin alias. This
avoids breaking current users or changing repository settings while making the launch name concrete.

## D-013 — 2026-12-30 — Publish a standalone CLI bundle, not the workspace package

The private `packages/cli` workspace is for development, not the npm artifact: its initial dry run removed
both executable bins and omitted the private core dependency. Build a separate `release/` package with a
bundled Node 26 CLI and the static viewer assets, then check its tarball and installed command on a clean
temporary prefix. Keep `release/` generated and ignored. Version 0.1.0 is a reversible pre-release default;
actual npm publication remains pending registry authentication and a final self-review.

## D-014 — 2026-12-31 — Host the public demo as a static ChatGPT Site (answers Q-3)

GitHub Pages was unavailable without changing repository settings or adding a workflow, which this job must
not do. The owner has an available static Sites host, so the four-file `dist/` viewer is published publicly at
https://agent-log-lens-demo.leonr236.chatgpt.site/. This is a reversible hosting choice: the site contains only
build artifacts and synthetic samples, while local files are still parsed entirely in the browser. The Site's
source repository is separate from this GitHub repository; `npm run demo:package` prepares the exact static
payload and hosting manifest for future updates. No server runtime, credentials, or real logs are deployed.
