# Agent Log Lens — Technical Design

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

For M4.1, `npm run build` emits `dist/index.html`, `dist/app.js`, and `dist/app.css`. The worker is bundled
first and embedded as a Blob Worker source string inside `app.js`, keeping the static bundle to three files.
The main thread reads a selected or dropped local file with `File.text()` and sends its contents to the worker;
format detection and parsing happen in the worker. A worker response contains a normalized `Session` or a short
error. The Overview view derives its metrics from that session and ignores stale responses after a newer file
selection. No source log is uploaded or persisted.

For M4.2, the Timeline uses fixed 64 px rows and renders only the viewport plus five overscan rows. A mini
time axis positions each step relative to the session start/end. One header is inserted at the first step of
each subagent lane; lanes start collapsed and can be expanded without reordering steps. Tool failures use the
source's explicit `isError` flag. The row shows kind, timestamp, a short content/tool preview, and tool
duration when known; full content remains for the M4.3 inspector.

For M4.3, selecting a timeline step opens a local side panel with the full step text (including thinking),
formatted tool input, paired output, per-request usage, file touches, and source line numbers from `raw`.
Tool output is limited to 4,000 characters initially and has a reversible "Show all" control. An unpaired tool
shows that no result was recorded. The panel never inserts content as HTML.

For M4.4, `atv open <file>` parses the file once, binds a static server to `127.0.0.1` on a random port,
prints its URL, and attempts to open the default browser. Only `/`, `/app.js`, and `/app.css` are served.
The normalized session is placed in an inert JSON script tag in the HTML (with `<`, `>`, and `&` escaped);
the viewer reads it on load without `fetch`. The server rejects non-loopback Host headers and sends a restrictive
Content Security Policy. The process stays alive to serve the viewer until stopped.

For M4.5, `npm run check` also installs the pinned Playwright Chromium headless shell and runs browser smoke
tests against the built `file://` viewer. Every committed synthetic fixture is loaded through the file picker;
its displayed Overview totals are compared with `expected.json`, and each fixture with a tool step opens the
Step inspector. These tests run in CI after the build and fixture guard.

For M4.6, the build test rejects `fetch(`, `XMLHttpRequest`, and `WebSocket` in the production JS bundle.
Browser smoke records HTTP(S) requests while loading each fixture from `file://` and requires none. It also
checks that the preloaded loopback viewer makes no additional requests after its static assets have loaded,
including after Timeline and inspector interaction.

For M5.1, the Tokens & context tab uses hand-written SVG: stacked fresh-input/cache-read/cache-write/output
bars per recorded request, a white context boundary (input categories only), a cumulative-token line, and
vertical compaction markers. The x-axis follows normalized step order, so markers align with request steps even
when timestamps are missing or equal. A readable table exposes exact values. If a source has no per-request
usage, show an empty state without fabricating points from session totals. See D-007 for source-specific input
semantics; unit tests cover the arithmetic and browser tests cover each synthetic fixture.

For M5.2, Files groups only normalized `Step.files` evidence by exact path. Count read/edit/create/delete
touches independently; first and last touch are the earliest/latest recorded timestamps. Selecting a file lists
its touching steps in session order. A step link switches to Timeline, expands its subagent lane if necessary,
scrolls to and highlights the virtualized row, and opens the Step inspector. No operation is inferred from raw
tool text in the viewer; parser evidence remains authoritative.

For M5.3, Tools groups normalized tool steps by exact tool name (empty names display as "Unknown tool") and
sorts by call count descending, then name. A failure counts only when `tool.isError === true`. Total and median
duration use only finite, non-negative recorded `durationMs` values; calls without a valid duration still count
as calls and failures, but do not become zero-duration samples. Show the timed-call count and an unknown-duration
marker when no valid sample exists. No duration or error is inferred from tool output text.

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

For M3.2, estimates use standard published API token rates reviewed on 2026-12-28
([Anthropic](https://platform.claude.com/docs/en/about-claude/pricing),
[OpenAI](https://platform.openai.com/pricing/)). Estimate only when the entire session has exactly one model
listed in `core/prices.ts` and nonzero usage; unknown or mixed-model sessions have no cost rather than a guessed
allocation. Preserve an explicit `cost-state` even if an estimate would be possible. Claude Code and OpenClaw
`input` counters are treated as fresh input; Codex `input` includes its cache counters, so subtract those before
pricing fresh input. Reasoning is a subset of output and is never priced again. Cache writes use the shortest
published TTL; subscription billing, cloud premiums, batch/priority tiers, long-context rates, and tool-specific
charges are not inferred. The CLI prefixes every `estimated: true` cost with `~`.

## Parsers

One module per source: `detect(firstLines): boolean` and `parse(lines): Session`. Known record types:

- **Claude Code:** `user`, `assistant` (content blocks `text`, `thinking`, `tool_use`), `user` with
  `tool_result`, `system`, `pr-link`, `cost-state`, `custom-title`, `isSidechain` → subagent lane. Ignore
  bookkeeping types (`file-history-*`, `api-request-*`, `queue-operation`, …) without warnings.
- **Codex:** `session_meta`, `turn_context` (model, effort), `response_item` (`message`, `reasoning`,
  `function_call`, `function_call_output`, `custom_tool_call(_output)`, `web_search_call`), `event_msg`
  (`token_count`, `agent_message`, `turn_aborted`).
- **OpenClaw:** JSONL with a `session` header followed by session-manager entries (`message`, `model_change`,
  `compaction`, `reset`, `branch_summary`, `custom`, `custom_message`, `label`, `session_info`, and
  `thinking_level_change`; see the mapping below).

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

### Codex record mapping

Codex rollout JSONL stores records as `{ type, payload, timestamp }`. Apply these mappings in source-line order:

- `session_meta` supplies the session id and start time when present. `turn_context.model` updates the model
  for subsequent response items; it does not itself create a step.
- `response_item.message` creates a `user` step for role `user`, or an `assistant` step for role `assistant`.
  Extract `input_text` and `output_text` content blocks in their existing order and join their text with `\n`.
  Ignore non-text content blocks. An empty text result does not create a step.
- `response_item.reasoning` creates a `thinking` step. Join text from `summary[*].text` when a non-empty
  summary exists; otherwise join `content[*].text`. Never include encrypted reasoning content.
- `response_item.function_call` creates a pending `tool` step keyed by `call_id`, with `name` as the tool
  name and `arguments` parsed as JSON when valid (otherwise preserve the string as input).
  `function_call_output` pairs by `call_id`; its `output` becomes the tool output.
- `response_item.custom_tool_call` and `custom_tool_call_output` follow the same pairing rule using `call_id`,
  with `name` and `input` on the call and `output` on the result.
- For a paired tool output, set `isError` only when a JSON object in the output contains explicit structured
  failure evidence (`is_error: true`, `success: false`, or `status: "failed"`). Do not infer failure from words
  such as “error” in plain output text. An output without a matching call is ignored and adds
  `unpaired-tool-call` at its line.
- `response_item.web_search_call` is a self-contained tool record, not a call/output pair. Create a `tool`
  step named `web_search`, use `action` as its input, and serialize `{ status }` as its output string when
  status is present. A `completed` status is complete without a separate output record; `in_progress`,
  `incomplete`, `failed`, or missing status leaves the step without output and adds `unpaired-tool-call` at the
  record line. `failed` sets `isError: true`.
- `event_msg.agent_message` is a presentation projection of assistant text, not an additional assistant step.
  Use `response_item.message` as the canonical source and ignore `agent_message` to avoid duplicate text.
- `event_msg.turn_aborted` does not create a step or a warning; the normalized model has no turn-outcome field.
  Any tool call lacking an output remains an unpaired call and receives the generic warning above.
- `event_msg.token_count.info.total_token_usage` is a cumulative session snapshot. The latest valid snapshot
  owns `Session.usage`; never sum cumulative snapshots. `last_token_usage` is the latest response increment,
  attached to the last non-user step emitted since the preceding token-count snapshot. If the cumulative
  snapshot has not changed, ignore the repeated `last_token_usage` (Codex may rebroadcast it with rate-limit
  updates). Map `input_tokens` → `input`, `output_tokens` → `output`, `cached_input_tokens` → `cacheRead`,
  `cache_write_input_tokens` → `cacheWrite`, and `reasoning_output_tokens` → `reasoning`. Reasoning is a subset
  of output and is not added to it. Missing optional counters are zero.

Use only synthetic values and fixture records for tests; never commit a real Codex rollout.

### OpenClaw session mapping

The OpenClaw source is the server's session-manager JSONL format. The first record is a header:
`{ type: 'session', version?, id, timestamp, cwd, parentSession? }`. Later records are session entries with
`{ type, id, parentId, timestamp, ... }`. `parentId` records transcript ancestry; it does not reorder entries.
Use each entry's ISO `timestamp` as the step time and preserve source-line order for ties. Header `id`,
`timestamp`, and `cwd` populate session id, start time, and working directory. Header `parentSession`, when
present, makes every step in this single-session file use lane `subagent:<parentSession>`; otherwise use
`main`. `appendMode: 'side'` is persistence metadata, not proof of a subagent lane.

- `message` contains an `AgentMessage`. A user message creates a `user` step from string content or text blocks.
  An assistant message creates `assistant` and `thinking` steps from its `text` and `thinking` blocks in order;
  ignore image and opaque provider-replay blocks. Use its `model` as the authoritative model for that message.
  `toolCall` blocks create pending tool steps keyed by `id`, with `name` and `arguments` as tool name/input.
  The separate `toolResult` message pairs by `toolCallId`; its text content is joined with newlines and its
  `isError` flag is authoritative. Tool duration is result-entry timestamp minus call-entry timestamp. A
  result without a pending call is ignored and warns `unpaired-tool-call` at the result line; a call without a
  result is retained without output and warns at the call line. Do not infer errors from result text.
- Assistant `usage` is per response. Map `input`, `output`, `cacheRead`, and `cacheWrite` to the normalized
  usage fields; `reasoning` is absent unless the source explicitly adds it. Sum these counters once per
  assistant message for session totals. Do not map monetary `cost` into `Session.cost` because OpenClaw's
  usage cost is provider/runtime accounting, not an explicit user-billed session total.
- `model_change` updates the model for subsequent assistant messages until a message's own `model` overrides
  it. `session_info.name` updates the title; last non-empty name wins. Deduplicate models in first-seen order.
- `compaction` creates a `compaction` step with its `summary` text. `reset`, `branch_summary`, `custom`,
  `label`, and `thinking_level_change` are known control/metadata records and are ignored without warnings.
  `custom_message` creates an `other` step only when `display` is true and it has visible text; otherwise ignore
  it. Do not parse `details`, `custom.data`, image payloads, or provider replay state.
- Unknown record types produce an `other` step when they have a valid timestamp and an
  `unknown-record` warning. Invalid JSON produces `invalid-json`; an incomplete final JSON line produces
  `truncated-line`. Known records missing required fields are ignored and produce `unknown-record` rather than
  throwing. Never include raw payloads in warnings.

Fixture `openclaw-basic` must be generated from invented header/entry values by `tools/make-fixture.ts` and
contain a user prompt, an assistant response with thinking and one tool call, a paired tool result, a final
assistant response with usage, a model change, and a compaction marker. `expected.json` records its normalized
overview and step kinds. Real server logs may be inspected locally to confirm record shapes, but must never be
copied, redacted, or derived into the repository.

## Analyses (`core/analyze/*`)

Pure functions `Session → Finding[]`, each with thresholds in one config object and unit tests:

- `repeatedCommand` — same tool + same normalised input ≥ 3 times within 20 steps.
- `sameFailure` — same tool error text (normalised: numbers, paths, hashes stripped) ≥ 2 times.
- `editRevert` — an edit whose new text equals an earlier edit's old text in the same file.
- `longGap` — no step for > 5 min while not waiting for the user.
- `contextPressure` — per-request input tokens > 80 % of the model's window (window table in `core/models.ts`).

For M5.4, `repeatedCommand` and `sameFailure` return findings with `{ kind, stepIds, summary }`.
`stepIds` are in session order for the later UI span link; summaries contain the tool name and count, never
raw input or error text. `analyzeSession` combines findings in first-step order. `repeatedCommand` compares
exact tool names and canonical JSON inputs (object keys sorted, string line endings normalized and surrounding
whitespace trimmed), with at least three matching calls whose first-to-last step-index distance is at most 20.
It does not collapse internal whitespace, which could change a shell command's meaning. `sameFailure` requires
an explicit `isError` flag and nonempty output, then compares lowercased output with paths, hex hashes, numbers,
and whitespace normalized; it does not infer failures from text. `atv --json` adds a derived `findings` array to
the normalized Session object. The parsers continue to return the base Session, and the web UI can run the same
pure analyzer when the Stuck panel is implemented.

For M5.5, `editRevert` examines successful, paired Claude Code `Edit` and `MultiEdit` replacements with an
authoritative normalized `edit` file touch. A later replacement in the same exact path reverts an earlier one
when its `new_string` equals the earlier `old_string`; incomplete or failed edits, `Write` operations, and
patch hunks without explicit replacement strings are not guessed. `longGap` compares adjacent normalized steps
and reports strictly more than five minutes without a recorded step, subtracting known tool duration and
excluding gaps after an assistant text step (waiting for the next user). Invalid timestamps are ignored.
`contextPressure` examines only per-request `Step.usage` when the session has exactly one model in the known
window table. Codex `input` already includes cache tokens; Claude Code and OpenClaw context is
`input + cacheRead + cacheWrite` (D-007). Flag strictly more than 80% of the window, not equality; unknown and
mixed models are omitted instead of guessed. All three analyses return `{ kind, stepIds, summary }` findings
with no input text or paths in the summary.

For M5.6, the Stuck tab runs the same pure `analyzeSession` as CLI JSON on the in-memory normalized session.
It lists findings in analyzer order or an explicit empty state. Selecting a finding switches to Timeline, expands
lanes containing span steps, and scrolls the first evidence step into the virtualized viewport. Every step between
the first and last evidence steps is highlighted as the span, including intervening steps that were not direct
evidence. The inspector remains closed until a step is clicked, so the highlight is immediately visible.
Findings never expose raw tool input or error text in their summaries.

## Redaction (`core/redact.ts`)

Applied to every string field on export. Patterns: common key prefixes (`sk-`, `ghp_`, `xox`, `AKIA`, …),
`-----BEGIN … PRIVATE KEY-----` blocks, `KEY=value` lines where the key name contains
`TOKEN|SECRET|PASSWORD|KEY`, e-mail addresses, `/Users/<name>`/`/home/<name>` → `~`. Returns the redacted
session plus a report (counts per pattern). Tests use planted fake secrets in fixtures.

For M6.1, `redactSession` returns a new normalized Session and `{ counts }` report; it never mutates the input.
It recursively visits all string values and object keys, including nested tool input, warnings, links, and file
paths. It also replaces the entire value under an object key containing `TOKEN|SECRET|PASSWORD|KEY`, even when
the value is not a string. Redaction order is private-key blocks (including an unterminated begin marker),
secret assignments, credential prefixes, e-mail addresses, then home paths. Each replacement increments that
pattern's count once; matches hidden by an earlier replacement are not counted again. Report keys are
`privateKey`, `secretAssignment`, `secretField`, `credentialPrefix`, `email`, and `homePath`. Synthetic fixture
`redaction` plants each pattern, but uses only `/home/demo` and `/Users/demo` paths.

## CLI overview (M3.1)

`atv [--json] <session.jsonl>` detects and parses one supported source. Unknown formats and read failures
exit non-zero with a short diagnostic on stderr. `--json` emits the complete normalized `Session` as JSON,
without a wrapper or summary prose. The default plain-text overview reports source, session id, optional title,
models, start/end/duration, user-step turns, tool calls, token counters, unique changed-file paths (excluding
reads), explicit tool errors, parse-warning count, optional known cost, the last assistant text (one line,
truncated to 160 characters), and PR links. Price-table estimation follows the M3.2 rule above; absent cost is omitted.

For M3.3, `atv <directory>` scans only direct `.jsonl` files and prints a table of start date (UTC), source,
duration, normalized input/output counters, cost if present, and title, newest start time first. Other files and
nested directories are ignored. Unsupported or unreadable JSONL files are skipped with a count on stderr;
unexpected parser failures remain errors. An empty result prints a short message. `--json` is valid only for a
single file, not a directory.

## Demo build

The static `dist/` viewer includes three normalized sessions generated at build time from
`tools/make-fixture.ts`: a clean run, a repeated-command loop, and a subagent run. The
sessions live in `demo.js`, separate from `app.js`, so redacted single-file exports omit
them entirely. The landing page offers one-click sample buttons without fetching or uploading data. Opening
a sample resets the active view and cancels any in-flight local-file parse response.
The viewer remains usable at a 390 px mobile viewport, with sample buttons stacked
and tabs horizontally scrollable without widening the document.

For M7.3, the public demo is a static ChatGPT Site. `npm run demo:package` builds the viewer and prepares
`release/demo-site/` with exactly `index.html`, `app.js`, `app.css`, `demo.js`, and a static hosting manifest.
The Site source repository receives that payload; publishing uses the Sites saved-version deployment flow.
The demo must load without login, serve all four assets, show three synthetic samples, and fit a 390 px viewport.
Tests verify the deployment payload is byte-for-byte identical to the built viewer; a live Chromium smoke check
verifies the published URL separately from the local `file://` tests.

## Export

`atv export` writes one HTML file with the viewer JS/CSS and the **already redacted** normalised session
inlined as JSON. It must open from `file://` with no network.

For M6.2, `atv export <file> -o <out.html>` reads the built static viewer assets, inlines CSS and JS, and embeds
the normalized session as escaped inert JSON. The default applies `redactSession` first and prints category
counts. `--no-redact` is accepted only together with `--confirm-unredacted`; neither the normal `open` command
nor the viewer silently disables redaction. Export refuses to overwrite an existing output file. The single HTML
uses a restrictive meta Content Security Policy allowing only its inline assets and Blob worker, with
`connect-src 'none'`. The output is created with mode `0600` on POSIX. M6.3 verifies the file in a browser
and checks planted secrets are absent.

For M6.3, the browser test exports the generated redaction fixture, reads the HTML to assert every planted
marker is absent, opens it via `file://` in Chromium, checks the preloaded overview and a redacted user step in
the inspector, and records requests during load and interaction. Any HTTP(S) or WebSocket request, page error,
or external JS/CSS asset fails the test.

## Fixtures

- **Never commit real logs.** Fixtures are produced by `tools/make-fixture.ts` from small hand-written
  scenarios, in each agent's real record shapes, with invented content.
- Each fixture directory: `session.jsonl`, `expected.json` (overview numbers, step kinds, findings).
- A CI check fails if a fixture contains a home path that is not `/home/demo` or `/Users/demo`, or anything the
  redaction patterns match outside `fixtures/redaction/`.

## npm release validation

M7.5 validates the generated standalone `release/` package with `npm publish --dry-run --json`,
compares its file list to `npm pack --dry-run`, and installs the tarball into a clean temporary
prefix. Both `atv` and `agent-log-lens` bins must run; the latter is exercised through offline
`npx --no-install` so the smoke test does not depend on registry publication. Dry-run is not
publication: a registry-authenticated publish and a registry-backed `npx` check remain separate
gates. Never publish the private workspace `packages/cli` package.

## Performance

`tools/perf.ts` generates a 5 MB / 20 000-line synthetic session; parse + analyse must finish in < 1.5 s in
Node on CI. The timeline renders only visible rows.

For M6.4, `tools/make-fixture.ts` generates the large Codex rollout in memory (never committed as a log).
`npm run perf` checks exactly 20,000 records, 5–6 MiB, 10,000 normalized steps, no warnings/findings, and
parse plus analysis below 1.5 s in an isolated Node process. `npm run check` includes that gate. Browser smoke
loads the same generated input, scrolls the Timeline to the middle and end, and requires at most 30 rendered
step rows and each scroll update within three seconds.
