import type { ParseWarning, Session, Step, Usage } from './model.ts';
import { estimateSessionCost } from './prices.ts';

type RecordValue = Record<string, unknown>;
type Lines = string | Iterable<string> | AsyncIterable<string>;

const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const object = (value: unknown): RecordValue | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as RecordValue
    : undefined;
const string = (value: unknown): string | undefined => typeof value === 'string' ? value : undefined;
const number = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
const validCost = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const validUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); }
  catch { return false; }
};
const blocks = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

function lineIterator(lines: Lines): AsyncIterable<{ text: string; terminated: boolean }> {
  if (typeof lines === 'string') {
    return (async function* () {
      const terminated = /\r?\n$/.test(lines);
      const parts = lines.split(/\r?\n/);
      if (terminated) parts.pop();
      for (let index = 0; index < parts.length; index++) {
        yield { text: parts[index]!, terminated: index < parts.length - 1 || terminated };
      }
    })();
  }
  return (async function* () {
    for await (const text of lines) yield { text, terminated: /\r?\n$/.test(text) };
  })();
}

function messageUsage(message: RecordValue): Usage | undefined {
  const raw = object(message.usage);
  if (!raw) return undefined;
  return {
    input: number(raw.input_tokens),
    output: number(raw.output_tokens),
    cacheRead: number(raw.cache_read_input_tokens),
    cacheWrite: number(raw.cache_creation_input_tokens),
  };
}

function addUsage(total: Usage, usage: Usage): void {
  total.input += usage.input;
  total.output += usage.output;
  total.cacheRead += usage.cacheRead;
  total.cacheWrite += usage.cacheWrite;
}

function replaceUsage(total: Usage, previous: Usage, next: Usage): void {
  total.input += next.input - previous.input;
  total.output += next.output - previous.output;
  total.cacheRead += next.cacheRead - previous.cacheRead;
  total.cacheWrite += next.cacheWrite - previous.cacheWrite;
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(part => {
    if (typeof part === 'string') return part;
    const block = object(part);
    return block ? string(block.text) ?? '' : '';
  }).join('\n');
  return '';
}

type FileState = 'present' | 'missing';

function filePath(input: unknown): string | undefined {
  const path = string(object(input)?.file_path);
  return path?.trim() ? path : undefined;
}

function fileOperation(
  step: Step,
  output: string,
  isError: boolean,
  states: Map<string, FileState>,
): void {
  const name = step.tool?.name;
  if (!name || !['Read', 'Edit', 'MultiEdit', 'Write'].includes(name)) return;
  const path = filePath(step.tool?.input);
  if (!path) return;

  if (isError) {
    // A failed read is evidence of absence only when its result says so explicitly.
    if (name === 'Read' && /\b(?:ENOENT|file does not exist|no such file)\b/i.test(output)) {
      states.set(path, 'missing');
    }
    return;
  }

  if (name === 'Read') step.files = [{ path, op: 'read' }];
  else if (name === 'Edit' || name === 'MultiEdit') step.files = [{ path, op: 'edit' }];
  else if (states.get(path) === 'present') step.files = [{ path, op: 'edit' }];
  else if (states.get(path) === 'missing') step.files = [{ path, op: 'create' }];
  states.set(path, 'present');
}

export function detectClaude(firstLines: string | Iterable<string>): boolean {
  const lines = typeof firstLines === 'string' ? firstLines.split(/\r?\n/) : firstLines;
  for (const line of lines) {
    try {
      const record = object(JSON.parse(line));
      if (record && typeof record.type === 'string' &&
          typeof record.sessionId === 'string' &&
          ['user', 'assistant', 'system'].includes(record.type)) return true;
    } catch { /* A bad first line does not rule out a Claude session. */ }
  }
  return false;
}

/** Parse Claude Code JSONL without reading files or relying on Node APIs. */
export async function parseClaude(lines: Lines): Promise<Session> {
  const session: Session = {
    source: 'claude-code', id: '', startedAt: '', endedAt: '', models: [],
    steps: [], usage: emptyUsage(), links: [], warnings: [],
  };
  const calls = new Map<string, { step: Step; line: number }>();
  const fileStates = new Map<string, FileState>();
  const requests = new Map<string, { usage: Usage; step?: Step }>();
  const timestamps: string[] = [];
  let lineNumber = 0;
  let malformed: { line: number; terminated: boolean } | undefined;

  for await (const { text: line, terminated } of lineIterator(lines)) {
    lineNumber++;
    if (malformed) {
      session.warnings.push({ kind: 'invalid-json', line: malformed.line, message: 'Invalid JSON record' });
      malformed = undefined;
    }
    let record: RecordValue | undefined;
    try { record = object(JSON.parse(line)); } catch {
      malformed = { line: lineNumber, terminated };
      continue;
    }
    if (!record) {
      session.warnings.push({ kind: 'unknown-record', line: lineNumber, message: 'Record is not an object' });
      continue;
    }

    const type = string(record.type);
    const at = string(record.timestamp) ?? '';
    if (at && !Number.isNaN(Date.parse(at))) timestamps.push(at);
    session.id ||= string(record.sessionId) ?? '';
    session.cwd ||= string(record.cwd);
    session.gitBranch ||= string(record.gitBranch);
    const uuid = string(record.uuid) ?? `line-${lineNumber}`;
    const parentId = string(record.parentUuid);
    const lane: Step['lane'] = record.isSidechain === true
      ? `subagent:${string(record.agentId) ?? 'unknown'}` : 'main';
    let blockNumber = 0;
    const step = (kind: Step['kind'], more: Partial<Step> = {}): Step => {
      const result: Step = {
        id: `${uuid}:${blockNumber++}`, lane, kind, at,
        raw: [lineNumber], ...more,
      };
      if (parentId) result.parentId = parentId;
      session.steps.push(result);
      return result;
    };

    if (type === 'user' || type === 'assistant') {
      const message = object(record.message);
      if (!message) continue;
      const firstStepIndex = session.steps.length;
      const content = message.content;
      if (type === 'user' && typeof content === 'string') {
        step('user', { text: content });
      } else {
        for (const item of blocks(content)) {
          const block = object(item);
          if (!block) continue;
          switch (block.type) {
            case 'text':
              step(type === 'user' ? 'user' : 'assistant', { text: string(block.text) ?? '' });
              break;
            case 'thinking':
              step('thinking', { text: string(block.thinking) ?? '' });
              break;
            case 'tool_use': {
              const callId = string(block.id);
              if (!callId) break;
              const toolStep = step('tool', {
                tool: { name: string(block.name) ?? 'unknown', input: block.input, callId },
              });
              calls.set(callId, { step: toolStep, line: lineNumber });
              break;
            }
            case 'tool_result': {
              const callId = string(block.tool_use_id);
              const call = callId ? calls.get(callId) : undefined;
              if (!call?.step.tool) break;
              call.step.tool.output = contentText(block.content);
              call.step.tool.isError = block.is_error === true;
              fileOperation(call.step, call.step.tool.output, call.step.tool.isError, fileStates);
              call.step.raw.push(lineNumber);
              const duration = Date.parse(at) - Date.parse(call.step.at);
              if (Number.isFinite(duration) && duration >= 0) call.step.durationMs = duration;
              calls.delete(callId!);
              break;
            }
          }
        }
      }
      if (type === 'assistant') {
        const model = string(message.model);
        if (model && !session.models.includes(model)) session.models.push(model);
        const usage = messageUsage(message);
        if (usage) {
          const requestId = string(message.id);
          const previous = requestId ? requests.get(requestId) : undefined;
          if (previous) replaceUsage(session.usage, previous.usage, usage);
          else addUsage(session.usage, usage);
          // A request can span records and produce several blocks. Count and
          // display its usage once, updating it when a later record revises it.
          const first = previous?.step ?? session.steps[firstStepIndex];
          if (first) first.usage = usage;
          if (requestId) requests.set(requestId, { usage, step: first });
        }
      }
    } else if (type === 'pr-link') {
      const url = record.prUrl;
      if (validUrl(url) && !session.links.some(link => link.url === url)) {
        session.links.push({ kind: 'pr', url });
      }
    } else if (type === 'custom-title') {
      const title = string(record.customTitle);
      if (title?.trim()) session.title = title;
    } else if (type === 'cost-state') {
      if (validCost(record.totalCostUSD)) {
        session.cost = { usd: record.totalCostUSD, estimated: record.hasUnknownModelCost === true };
      }
    } else if (type === 'system') {
      step('system', { text: contentText(record.content) });
    } else if (type && /^(file-history-|api-request-|queue-operation)/.test(type)) {
      // Claude bookkeeping records do not represent timeline steps.
    } else {
      session.warnings.push({ kind: 'unknown-record', line: lineNumber, message: 'Unknown record type' });
      step('other');
    }
  }

  if (malformed) {
    session.warnings.push(malformed.terminated
      ? { kind: 'invalid-json', line: malformed.line, message: 'Invalid JSON record' }
      : { kind: 'truncated-line', line: malformed.line, message: 'Incomplete final JSON record' });
  }
  for (const { line } of calls.values()) {
    session.warnings.push({ kind: 'unpaired-tool-call', line, message: 'Tool call has no result' });
  }
  session.warnings.sort((a, b) => a.line - b.line);
  timestamps.sort();
  session.startedAt = timestamps[0] ?? '';
  session.endedAt = timestamps.at(-1) ?? '';
  session.steps.sort((a, b) => a.at.localeCompare(b.at) || a.raw[0]! - b.raw[0]!);
  const cost = estimateSessionCost(session);
  if (cost) session.cost = cost;
  return session;
}
