import type { ParseWarning, Session, Step, Usage } from './model.ts';
import { estimateSessionCost } from './prices.ts';

type RecordValue = Record<string, unknown>;
type Lines = string | Iterable<string> | AsyncIterable<string>;
const object = (value: unknown): RecordValue | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as RecordValue : undefined;
const string = (value: unknown): string | undefined => typeof value === 'string' ? value : undefined;
const blocks = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const counter = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const validTime = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value));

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

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  return blocks(content).map(item => {
    if (typeof item === 'string') return item;
    const block = object(item);
    return block?.type === 'text' ? string(block.text) ?? '' : '';
  }).filter(Boolean).join('\n');
}

function messageUsage(message: RecordValue): Usage | undefined {
  const value = object(message.usage);
  if (!value) return undefined;
  const usage: Usage = {
    input: counter(value.input), output: counter(value.output),
    cacheRead: counter(value.cacheRead), cacheWrite: counter(value.cacheWrite),
  };
  if (value.reasoning !== undefined) usage.reasoning = counter(value.reasoning);
  return usage;
}

export function detectOpenClaw(firstLines: string | Iterable<string>): boolean {
  const lines = typeof firstLines === 'string' ? firstLines.split(/\r?\n/) : firstLines;
  for (const line of lines) {
    try {
      const record = object(JSON.parse(line));
      if (record?.type === 'session' && typeof record.id === 'string' &&
          validTime(record.timestamp) && typeof record.cwd === 'string') return true;
    } catch { /* Continue past malformed lines. */ }
  }
  return false;
}

/** Parse OpenClaw session-manager JSONL without filesystem, DOM, or network access. */
export async function parseOpenClaw(lines: Lines): Promise<Session> {
  const session: Session = {
    source: 'openclaw', id: '', startedAt: '', endedAt: '', models: [],
    steps: [], usage: emptyUsage(), links: [], warnings: [],
  };
  const pending = new Map<string, { step: Step; line: number }>();
  const timestamps: string[] = [];
  let lineNumber = 0;
  let malformed: { line: number; terminated: boolean } | undefined;
  let lane: Step['lane'] = 'main';
  let currentModel: string | undefined;

  const warn = (kind: ParseWarning['kind'], line: number, message: string): void => {
    session.warnings.push({ kind, line, message });
  };
  const addModel = (model: string | undefined): void => {
    if (model && !session.models.includes(model)) session.models.push(model);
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
    const type = string(record.type);
    const at = record.timestamp;
    if (type === 'session') {
      if (!session.id && typeof record.id === 'string' && validTime(at) && typeof record.cwd === 'string') {
        session.id = record.id;
        session.cwd = record.cwd;
        session.startedAt = at;
        const parentSession = string(record.parentSession);
        if (parentSession) lane = `subagent:${parentSession}`;
        timestamps.push(at);
      } else {
        warn('unknown-record', lineNumber, 'Invalid session header');
      }
      continue;
    }
    if (!validTime(at)) {
      warn('unknown-record', lineNumber, 'Record has no valid timestamp');
      continue;
    }
    timestamps.push(at);
    const id = string(record.id) ?? `line-${lineNumber}`;
    const parentId = string(record.parentId);
    let blockNumber = 0;
    const step = (kind: Step['kind'], more: Partial<Step> = {}): Step => {
      const result: Step = {
        id: `${id}:${blockNumber++}`, lane, kind, at, raw: [lineNumber], ...more,
      };
      if (parentId) result.parentId = parentId;
      session.steps.push(result);
      return result;
    };

    if (type === 'message') {
      const message = object(record.message);
      const role = string(message?.role);
      if (!message || !['user', 'assistant', 'toolResult'].includes(role ?? '') ||
          !Object.hasOwn(message, 'content')) {
        warn('unknown-record', lineNumber, 'Invalid message record');
        continue;
      }
      if (role === 'toolResult') {
        const callId = string(message.toolCallId);
        const call = callId ? pending.get(callId) : undefined;
        if (!call?.step.tool) {
          warn('unpaired-tool-call', lineNumber, 'Tool result has no matching call');
          continue;
        }
        call.step.tool.output = contentText(message.content);
        call.step.tool.isError = message.isError === true;
        call.step.raw.push(lineNumber);
        const duration = Date.parse(at) - Date.parse(call.step.at);
        if (Number.isFinite(duration) && duration >= 0) call.step.durationMs = duration;
        pending.delete(callId!);
        continue;
      }
      const firstStep = session.steps.length;
      if (role === 'user') {
        const text = contentText(message.content);
        if (text) step('user', { text });
      } else {
        const model = string(message.model) ?? currentModel;
        if (model) {
          currentModel = model;
          addModel(model);
        }
        for (const item of blocks(message.content)) {
          const block = object(item);
          if (!block) continue;
          if (block.type === 'text' && string(block.text)) {
            step('assistant', { text: string(block.text) });
          } else if (block.type === 'thinking' && string(block.thinking)) {
            step('thinking', { text: string(block.thinking) });
          } else if (block.type === 'toolCall') {
            const callId = string(block.id);
            if (!callId || !string(block.name)) {
              warn('unpaired-tool-call', lineNumber, 'Tool call has no id or name');
              continue;
            }
            const callStep = step('tool', {
              tool: { name: string(block.name)!, input: block.arguments, callId },
            });
            if (pending.has(callId)) warn('unpaired-tool-call', pending.get(callId)!.line, 'Tool call has no result');
            pending.set(callId, { step: callStep, line: lineNumber });
          }
        }
        const usage = messageUsage(message);
        if (usage) {
          session.usage.input += usage.input;
          session.usage.output += usage.output;
          session.usage.cacheRead += usage.cacheRead;
          session.usage.cacheWrite += usage.cacheWrite;
          if (usage.reasoning !== undefined) session.usage.reasoning = (session.usage.reasoning ?? 0) + usage.reasoning;
          const first = session.steps[firstStep];
          if (first) first.usage = usage;
        }
      }
    } else if (type === 'model_change') {
      const model = string(record.modelId);
      if (!model) warn('unknown-record', lineNumber, 'Model change has no model id');
      else { currentModel = model; addModel(model); }
    } else if (type === 'session_info') {
      const name = string(record.name);
      if (name?.trim()) session.title = name;
    } else if (type === 'compaction') {
      const summary = string(record.summary);
      if (summary === undefined) warn('unknown-record', lineNumber, 'Compaction has no summary');
      else step('compaction', { text: summary });
    } else if (type === 'custom_message') {
      const text = contentText(record.content ?? record.text);
      if (record.display === true && text) step('other', { text });
    } else if (type === 'reset' || type === 'branch_summary' || type === 'custom' ||
               type === 'label' || type === 'thinking_level_change') {
      // Persistence and control records do not become timeline steps.
    } else {
      warn('unknown-record', lineNumber, 'Unknown record type');
      step('other');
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
