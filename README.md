# Agent Log Lens

**Find out what your coding agent actually did.** Agent Log Lens turns a JSONL session into a local overview, a step-by-step timeline, token and context charts, file and tool summaries, and links to places where the agent may have been stuck. It supports Claude Code, Codex CLI, and OpenClaw logs.

![20-second walkthrough of synthetic Agent Log Lens sessions](docs/assets/demo.gif)

The walkthrough uses only generated, synthetic sessions: a clean run, a repeated-command loop, and a subagent run. The same samples are bundled with the static viewer in `dist/`; open `dist/index.html` after building to try them without a log or an account.

**[Try the public demo](https://agent-log-lens-demo.leonr236.chatgpt.site/)** — open a synthetic sample or drop a local JSONL file. Parsing stays in your browser.

## Install and try it

Node.js 26 is required. The npm package is not published yet; run from source for now:

```sh
git clone https://github.com/RivkindLeon/agent-trace-viewer.git
cd agent-trace-viewer
npm ci
npm run build
node packages/cli/bin/atv.ts fixtures/claude-basic/session.jsonl
```

Replace the fixture path with your own `.jsonl` file. The CLI detects the source automatically:

```sh
node packages/cli/bin/atv.ts /path/to/session.jsonl
node packages/cli/bin/atv.ts /path/to/session.jsonl --json
node packages/cli/bin/atv.ts /path/to/session-directory
node packages/cli/bin/atv.ts open /path/to/session.jsonl
node packages/cli/bin/atv.ts export /path/to/session.jsonl -o trace.html
```

`open` serves the viewer on a random `127.0.0.1` port with the session preloaded. `export` creates a standalone HTML file with redaction on by default. It refuses to overwrite an existing output file; run `--help` for the full CLI usage.

## What you can inspect

- **Overview:** duration, turns, tool calls, tokens, cost when known, files changed, errors, and final answer.
- **Timeline:** agent steps in order, failed tools, collapsible subagent lanes, and a click-through step inspector.
- **Tokens & context:** request usage, cache reads, and compaction markers.
- **Files and tools:** touched paths, call counts, failures, and recorded durations.
- **Stuck:** repeated commands or failures, edit/revert cycles, long gaps, and context pressure, each linked to its timeline span.

## Supported formats

| Source | Typical session path |
| --- | --- |
| Claude Code | `~/.claude/projects/<project>/<session>.jsonl` |
| Codex CLI | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` |
| OpenClaw | Agent session-manager `.jsonl` files on the OpenClaw host |

Unknown records become parse warnings rather than crashing the viewer. See [the format and behavior spec](docs/TDD.md) for precise support and [the roadmap](docs/PROGRESS.md) for remaining launch work.

## Privacy

The viewer parses files in your browser and does not upload them. There are no accounts or analytics, and browser tests assert that opening and using the static viewer makes no HTTP or WebSocket requests. The CLI's `open` command binds only to loopback.

Export redacts recognized keys, tokens, private keys, `.env`-style assignments, email addresses, and home paths by default, then reports replacement counts. Redaction is best-effort: **review exported HTML before sharing it**. An unredacted export requires both `--no-redact` and `--confirm-unredacted`. No real session logs are committed here; all fixtures and the demo are synthetic.

## Development

Run `npm run check` for typechecking, the build, unit and browser tests, fixture guard, and the 5 MB performance gate. Architecture and product details are in [PRD](docs/PRD.md), [TDD](docs/TDD.md), [decisions](docs/DECISIONS.md), and [process](docs/PROCESS.md). MIT licensed.
