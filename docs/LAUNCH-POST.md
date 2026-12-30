# Launch post draft: What I learned reading 100 nights of my coding agent

> **Editorial status — not ready to publish.** The title's “100 nights” and all first-person empirical claims need verification against a real, privately held sample. No real logs were available to this drafting run, and none belong in this repository. Replace the bracketed evidence slots with checked, anonymized observations, or change the title and claims to match the actual sample size. Add the public demo URL only after M7.3 is live. This is a draft for Leon to edit, not a report of completed research.

---

# What I learned reading 100 nights of my coding agent

At the end of a coding-agent run, I usually see the part I asked for: a summary, a test result, maybe a commit. That is not the same thing as knowing how the run went. A clean final answer can hide twenty minutes of retries; a failed run can still contain a useful trail of experiments.

I wanted to look at the trail. Over **[verify count: 100]** nights, I reviewed **[verify source agents and date range]** session logs. I expected a scoreboard of successes and failures. What I found was a set of questions that a final message could not answer on its own.

## “Done” is an outcome, not a path

The most useful unit of analysis was often not the whole session but a span: the same command invoked again, an edit applied and then reversed, or a long gap between visible steps. None of those patterns proves the agent was stuck. Retrying after a meaningful change can be exactly right. But when I could see the steps beside the final answer, I could ask whether each retry added information.

**[Insert one verified, anonymized run: initial goal → repeated span → what changed, if anything → final outcome. Do not paste raw prompts or tool outputs.]**

## Time and tokens tell different stories

A slow run might be waiting on a tool, making many model requests, or spending time in a subagent. Those feel identical from the outside. In a timeline, they are different shapes. Pairing tool calls with results and keeping token usage by request let me separate “the model thought longer” from “the test suite ran longer” and “the same work was attempted again.”

**[Insert checked numbers for one run or aggregate. Define whether input includes cached tokens before comparing sources; omit cost if model pricing is uncertain.]**

## A flag should point to evidence, not pronounce a verdict

I built simple detectors for repeated commands, repeated failures, edit/revert cycles, long gaps, and context pressure. Their job is to take me to a span worth reading. They do not grade the agent. A repeated command after a fix is different from three identical commands against unchanged code; an edit/revert can be exploration rather than waste. The interpretation belongs to the person looking at the work.

**[Insert a verified counterexample where a flagged span was reasonable. This keeps the post honest about false positives.]**

## Subagents change the shape of the story

A flat list can make parallel or delegated work look like a confusing sequence. Separating a subagent into its own lane makes it easier to follow when the main run handed work away and what came back. That distinction matters when attributing time, errors, and the final result.

**[Insert a checked subagent example if the reviewed sample actually contains one; otherwise remove this section.]**

## The log is useful because it is private

Session logs can contain prompts, source paths, tool inputs, and credentials. I did not want understanding the run to require uploading that material. Agent Log Lens parses a local file in the browser, has no accounts or analytics, and can export one redacted HTML file for sharing. Redaction is best-effort: I still review an export before sending it anywhere.

The tool now opens Claude Code, Codex CLI, and OpenClaw JSONL sessions. It shows an overview, timeline and inspector, token/context view, files, tools, and links from stuck-pattern findings back to the relevant steps. The **[synthetic demo URL after M7.3]** will let anyone try those views without exposing a real session; the [source and install instructions](https://github.com/RivkindLeon/agent-trace-viewer) are public.

My takeaway is not that every agent run needs a forensic review. It is that, when a run surprises me, I need a way to ask **what actually happened** before I decide what to change next.

---

## Pre-publication checklist for the editor

- Verify the count, date range, sources, and every empirical example against private logs; change the title if it was not 100 nights.
- Anonymize examples and check them for names, paths, prompts, credentials, and proprietary code. Do not commit raw logs.
- Replace all bracketed evidence slots or remove the unsupported section.
- Add and test the public demo URL after M7.3; confirm install wording after M7.5 publication.
