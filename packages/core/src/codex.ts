import type { ParseWarning, Session, Step, Usage } from './model.ts';
import { estimateSessionCost } from './prices.ts';

type RecordValue = Record<string, unknown>;
type Lines = string | Iterable<string> | AsyncIterable<string>;

const object = (value: unknown): RecordValue | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as RecordValue : undefined;
const string = (value: unknown): string | undefined => typeof value === 'string' ? value : undefined;
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const counter = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

function usage(value: unknown): Usage | undefined {
  const raw = object(value);
  if (!raw || typeof raw.input_tokens !== 'number' || !Number.isFinite(raw.input_tokens) || raw.input_tokens < 0 ||
      typeof raw.output_tokens !== 'number' || !Number.isFinite(raw.output_tokens) || raw.output_tokens < 0) return undefined;
  const result: Usage = {
    input: counter(raw.input_tokens), output: counter(raw.output_tokens),
    cacheRead: counter(raw.cached_input_tokens), cacheWrite: counter(raw.cache_write_input_tokens),
  };
  if (raw.reasoning_output_tokens !== undefined) result.reasoning = counter(raw.reasoning_output_tokens);
  return result;
}

function textBlocks(value: unknown): string {
  return array(value).map(item => {
    const block = object(item);
    return block && ['input_text', 'output_text'].includes(string(block.type) ?? '') ? string(block.text) : undefined;
  }).filter((part): part is string => typeof part === 'string' && part.length > 0).join('\n');
}

function reasoningText(payload: RecordValue): string {
  const summary = array(payload.summary).map(item => string(object(item)?.text))
    .filter((part): part is string => typeof part === 'string' && part.length > 0).join('\n');
  if (summary) return summary;
  return array(payload.content).map(item => string(object(item)?.text))
    .filter((part): part is string => typeof part === 'string' && part.length > 0).join('\n');
}

function outputText(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value) ?? '';
}

function structuredFailure(output: string): boolean {
  try {
    const value = object(JSON.parse(output));
    return value?.is_error === true || value?.success === false || value?.status === 'failed';
  } catch { return false; }
}

function patchFiles(input: unknown): Step['files'] {
  const patch = typeof input === 'string' ? input : string(object(input)?.patch);
  if (!patch) return [];
  const lines = patch.trimEnd().split(/\r?\n/);
  if (lines[0] !== '*** Begin Patch' || lines.at(-1) !== '*** End Patch') return [];
  const files: NonNullable<Step['files']> = [];
  for (const line of lines) {
    if (line.startsWith('*** Move to:')) {
      // A move does not fit a single edit operation on the original path.
      if (files.at(-1)?.op === 'edit') files.pop();
      continue;
    }
    const directive = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);
    if (!directive) continue;
    const path = directive[2]!.trim();
    if (!path) continue;
    files.push({ path, op: directive[1] === 'Add' ? 'create' : directive[1] === 'Delete' ? 'delete' : 'edit' });
  }
  return files;
}

function applyPatchFiles(step: Step): void {
  if (step.tool?.name !== 'apply_patch' || step.tool.isError) return;
  const output = step.tool.output;
  // A paired result alone does not establish that the patch was applied.
  if (!output || !/^Success\./.test(output)) return;
  const files = patchFiles(step.tool.input);
  if (files?.length) step.files = files;
}

function linesOf(lines: Lines): AsyncIterable<{ text: string; terminated: boolean }> {
  if (typeof lines === 'string') return (async function* () {
    const terminated = /\r?\n$/.test(lines);
    const parts = lines.split(/\r?\n/);
    if (terminated) parts.pop();
    for (let index = 0; index < parts.length; index++) {
      yield { text: parts[index]!, terminated: index < parts.length - 1 || terminated };
    }
  })();
  return (async function* () {
    for await (const text of lines) yield { text, terminated: /\r?\n$/.test(text) };
  })();
}

export function detectCodex(firstLines: string | Iterable<string>): boolean {
  const lines = typeof firstLines === 'string' ? firstLines.split(/\r?\n/) : firstLines;
  for (const line of lines) {
    try {
      const record = object(JSON.parse(line));
      if (record && ['session_meta', 'turn_context', 'response_item', 'event_msg'].includes(string(record.type) ?? '') &&
          object(record.payload)) return true;
    } catch { /* Continue past malformed lines. */ }
  }
  return false;
}

/** Parse a Codex rollout without filesystem, DOM, or network access. */
export async function parseCodex(lines: Lines): Promise<Session> {
  const session: Session = {
    source: 'codex', id: '', startedAt: '', endedAt: '', models: [],
    steps: [], usage: emptyUsage(), links: [], warnings: [],
  };
  const pending = new Map<string, { step: Step; line: number }>();
  const timestamps: string[] = [];
  let lineNumber = 0;
  let malformed: { line: number; terminated: boolean } | undefined;
  let lastSnapshot: Usage | undefined;
  let lastSnapshotStep = 0;

  const warn = (kind: ParseWarning['kind'], line: number, message: string): void => {
    session.warnings.push({ kind, line, message });
  };

  for await (const { text: line, terminated } of linesOf(lines)) {
    lineNumber++;
    if (malformed) {
      warn('invalid-json', malformed.line, 'Invalid JSON record');
      malformed = undefined;
    }
    let record: RecordValue | undefined;
    try { record = object(JSON.parse(line)); } catch {
      malformed = { line: lineNumber, terminated };
      continue;
    }
    if (!record) {
      warn('unknown-record', lineNumber, 'Record is not an object');
      continue;
    }
    const at = string(record.timestamp) ?? '';
    if (at && !Number.isNaN(Date.parse(at))) timestamps.push(at);
    const payload = object(record.payload);
    const makeStep = (kind: Step['kind'], more: Partial<Step> = {}): Step => {
      const step: Step = {
        id: `line-${lineNumber}`, lane: 'main', kind, at, raw: [lineNumber], ...more,
      };
      session.steps.push(step);
      return step;
    };
    const type = string(record.type);
    if (type === 'session_meta' && payload) {
      session.id ||= string(payload.id) ?? '';
      session.cwd ||= string(payload.cwd);
      session.startedAt ||= string(payload.timestamp) ?? '';
    } else if (type === 'turn_context' && payload) {
      const model = string(payload.model);
      if (model && !session.models.includes(model)) session.models.push(model);
    } else if (type === 'response_item' && payload) {
      const itemType = string(payload.type);
      if (itemType === 'message') {
        const role = string(payload.role);
        const text = textBlocks(payload.content);
        if (text && (role === 'user' || role === 'assistant')) makeStep(role, { text });
      } else if (itemType === 'reasoning') {
        const text = reasoningText(payload);
        if (text) makeStep('thinking', { text });
      } else if (itemType === 'function_call' || itemType === 'custom_tool_call') {
        const callId = string(payload.call_id);
        if (!callId) {
          warn('unpaired-tool-call', lineNumber, 'Tool call has no call id');
          continue;
        }
        let input: unknown = itemType === 'function_call' ? payload.arguments : payload.input;
        if (itemType === 'function_call' && typeof input === 'string') {
          try { input = JSON.parse(input); } catch { /* Preserve unparseable arguments. */ }
        }
        const step = makeStep('tool', { tool: { name: string(payload.name) ?? 'unknown', input, callId } });
        pending.set(callId, { step, line: lineNumber });
      } else if (itemType === 'function_call_output' || itemType === 'custom_tool_call_output') {
        const callId = string(payload.call_id);
        const call = callId ? pending.get(callId) : undefined;
        if (!call?.step.tool) {
          warn('unpaired-tool-call', lineNumber, 'Tool result has no matching call');
          continue;
        }
        const output = outputText(payload.output);
        call.step.tool.output = output;
        call.step.tool.isError = structuredFailure(output);
        applyPatchFiles(call.step);
        call.step.raw.push(lineNumber);
        const duration = Date.parse(at) - Date.parse(call.step.at);
        if (Number.isFinite(duration) && duration >= 0) call.step.durationMs = duration;
        pending.delete(callId!);
      } else if (itemType === 'web_search_call') {
        const status = string(payload.status);
        const complete = status === 'completed';
        const step = makeStep('tool', {
          tool: { name: 'web_search', input: payload.action,
            ...(complete ? { output: JSON.stringify({ status }) } : {}),
            ...(status === 'failed' ? { isError: true } : {}), callId: `web-search-${lineNumber}` },
        });
        if (!complete) warn('unpaired-tool-call', lineNumber, 'Web search did not complete');
      } else {
        warn('unknown-record', lineNumber, 'Unknown response item type');
        makeStep('other');
      }
    } else if (type === 'event_msg' && payload) {
      if (payload.type === 'token_count') {
        const info = object(payload.info);
        const total = usage(info?.total_token_usage);
        if (total) {
          const changed = !lastSnapshot || JSON.stringify(total) !== JSON.stringify(lastSnapshot);
          session.usage = total;
          if (changed) {
            const increment = usage(info?.last_token_usage);
            if (increment) {
              for (let index = session.steps.length - 1; index >= lastSnapshotStep; index--) {
                const step = session.steps[index]!;
                if (step.kind !== 'user') { step.usage = increment; break; }
              }
            }
          }
          lastSnapshot = total;
          lastSnapshotStep = session.steps.length;
        }
      } else if (payload.type === 'agent_message' || payload.type === 'turn_aborted') {
        // Presentation projection and outcome metadata do not add steps.
      } else {
        warn('unknown-record', lineNumber, 'Unknown event type');
        makeStep('other');
      }
    } else {
      warn('unknown-record', lineNumber, 'Unknown record type');
      makeStep('other');
    }
  }

  if (malformed) warn(malformed.terminated ? 'invalid-json' : 'truncated-line', malformed.line,
    malformed.terminated ? 'Invalid JSON record' : 'Incomplete final JSON record');
  for (const { line } of pending.values()) warn('unpaired-tool-call', line, 'Tool call has no result');
  session.warnings.sort((a, b) => a.line - b.line);
  timestamps.sort();
  session.startedAt ||= timestamps[0] ?? '';
  session.endedAt = timestamps.at(-1) ?? session.startedAt;
  session.steps.sort((a, b) => a.at.localeCompare(b.at) || a.raw[0]! - b.raw[0]!);
  const cost = estimateSessionCost(session);
  if (cost) session.cost = cost;
  return session;
}
