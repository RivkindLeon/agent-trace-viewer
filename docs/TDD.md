# Agent Trace Viewer — Technical Design

## Stack

- **TypeScript**, Node ≥ 26 runs `.ts` directly (type stripping) for the core, CLI and tests — no build step there.
- **Browser bundle:** `esbuild` (only build dependency) bundles `packages/web` into `dist/` (one HTML, one JS, one CSS).
- **UI:** Preact + plain CSS. Charts are hand-written SVG (no chart library). Timeline uses a virtualised list.
- **Tests:** `node --test` for core/CLI; Playwright (Chromium) smoke tests for the web bundle.
- `npm run check` = typecheck + unit tests + build + e2e. CI runs it on every push and PR.

## Layout

```
packages/core/     parsers, normalised model, analyses (pure, no DOM, no fs)
packages/cli/      `atv` command: summary, open, export (uses core + fs)
packages/web/      viewer UI (uses core in the browser)
fixtures/          synthetic sessions + expected outputs
tools/             fixture generator, size/perf scripts
```

`core` must run unchanged in Node and in the browser: no `fs`, no `path`, no Node globals. Input is a string or
an async iterable of lines.

## Normalised model

```ts
type Session = {
  source: 'claude-code' | 'codex' | 'openclaw' | 'unknown';
  id: string; title?: string; cwd?: string; gitBranch?: string;
  startedAt: string; endedAt: string;          // ISO
  models: string[];
  steps: Step[];                                // ordered by time, then file order
  usage: Usage;                                 // totals
  cost?: { usd: number; estimated: boolean };
  links: { kind: 'pr'; url: string }[];
  warnings: ParseWarning[];                     // unknown record types, bad lines — never throw
};

type Step = {
  id: string; parentId?: string;
  lane: 'main' | `subagent:${string}`;
  kind: 'user' | 'assistant' | 'thinking' | 'tool' | 'system' | 'compaction' | 'other';
  at: string; durationMs?: number;
  text?: string;                                // user/assistant/thinking
  tool?: { name: string; input: unknown; output?: string; isError?: boolean; callId: string };
  usage?: Usage;                                // for the model request that produced this step
  files?: { path: string; op: 'read' | 'edit' | 'create' | 'delete' }[];
  raw: number[];                                // source line numbers, for "show raw"
};

type ParseWarning = {
  kind: 'invalid-json' | 'unknown-record' | 'truncated-line' | 'unpaired-tool-call';
  line: number;  // 1-based source line; use the call's line for an unpaired call
  message: string;  // short human-readable description; no raw payloads or secrets
};

type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning?: number };
```

Rules:

- A tool call and its result become **one** `tool` step (paired by `tool_use_id` / `call_id`). An unpaired call
  is a step with no `output` and a warning.
- `durationMs` of a tool step = result timestamp − call timestamp.
- File operations are derived from tool inputs per agent (Claude Code `Read/Edit/Write`, Codex `apply_patch`
  and shell commands where unambiguous). Unknown → no `files`.
- Cost: use explicit cost records when present (Claude Code `cost-state`); otherwise a price table in
  `core/prices.ts` and mark `estimated: true`.

## Parsers

One module per source: `detect(firstLines): boolean` and `parse(lines): Session`. Known record types:

- **Claude Code:** `user`, `assistant` (content blocks `text`, `thinking`, `tool_use`), `user` with
  `tool_result`, `system`, `pr-link`, `cost-state`, `custom-title`, `isSidechain` → subagent lane. Ignore
  bookkeeping types (`file-history-*`, `api-request-*`, `queue-operation`, …) without warnings.
- **Codex:** `session_meta`, `turn_context` (model, effort), `response_item` (`message`, `reasoning`,
  `function_call`, `function_call_output`, `custom_tool_call(_output)`, `web_search_call`), `event_msg`
  (`token_count`, `agent_message`, `turn_aborted`).
- **OpenClaw:** to be specified from a captured sample (PROGRESS M2.4).

### Claude Code metadata mapping

For M1.4, use these observed metadata fields and deterministic mappings (records are processed in transcript order):

- `pr-link.prUrl` is a PR URL. Append `{ kind: 'pr', url: prUrl }` to `Session.links` when it is a valid URL;
  deduplicate by exact URL while preserving first-seen order.
- `custom-title.customTitle` is a session title. The last non-empty value wins; ignore missing or empty values.
- `cost-state.totalCostUSD` is a cumulative session total in USD, not a per-record increment. The last valid
  `cost-state` record wins; never sum multiple records. Set `estimated: false` when
  `hasUnknownModelCost` is false or absent, and `estimated: true` when it is true because the reported total
  may omit unpriced model usage. If there is no valid explicit total, use the price-table estimate above.

Use invented values for fixtures. For example, a fixture may contain a `pr-link` with `prUrl` set to
`https://github.com/example/demo/pull/12`, a `custom-title` with `customTitle` set to `Example session`,
and a `cost-state` with `totalCostUSD` set to `0.25` and `hasUnknownModelCost` set to `false`.

For Claude Code file operations, map successful `Read` to `read`, and successful `Edit` or `MultiEdit` to
`edit`. A successful `Write` maps to `edit` if earlier transcript evidence shows the same path already
existed (for example, a successful `Read`, `Edit`, or `Write` for that path); map it to `create` only when
the transcript explicitly shows that the path was missing before the write. If neither condition is proven,
omit the file operation rather than infer from the tool name. Ignore failed file-tool calls. Use synthetic
records only in fixtures.

## Analyses (`core/analyze/*`)

Pure functions `Session → Finding[]`, each with thresholds in one config object and unit tests:

- `repeatedCommand` — same tool + same normalised input ≥ 3 times within 20 steps.
- `sameFailure` — same tool error text (normalised: numbers, paths, hashes stripped) ≥ 2 times.
- `editRevert` — an edit whose new text equals an earlier edit's old text in the same file.
- `longGap` — no step for > 5 min while not waiting for the user.
- `contextPressure` — per-request input tokens > 80 % of the model's window (window table in `core/models.ts`).

## Redaction (`core/redact.ts`)

Applied to every string field on export. Patterns: common key prefixes (`sk-`, `ghp_`, `xox`, `AKIA`, …),
`-----BEGIN … PRIVATE KEY-----` blocks, `KEY=value` lines where the key name contains
`TOKEN|SECRET|PASSWORD|KEY`, e-mail addresses, `/Users/<name>`/`/home/<name>` → `~`. Returns the redacted
session plus a report (counts per pattern). Tests use planted fake secrets in fixtures.

## Export

`atv export` writes one HTML file with the viewer JS/CSS and the **already redacted** normalised session
inlined as JSON. It must open from `file://` with no network.

## Fixtures

- **Never commit real logs.** Fixtures are produced by `tools/make-fixture.ts` from small hand-written
  scenarios, in each agent's real record shapes, with invented content.
- Each fixture directory: `session.jsonl`, `expected.json` (overview numbers, step kinds, findings).
- A CI check fails if a fixture contains a home path that is not `/home/demo` or `/Users/demo`, or anything the
  redaction patterns match outside `fixtures/redaction/`.

## Performance

`tools/perf.ts` generates a 5 MB / 20 000-line synthetic session; parse + analyse must finish in < 1.5 s in
Node on CI. The timeline renders only visible rows.
