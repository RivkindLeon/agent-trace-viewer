import type { Session } from './model.ts';

type Source = Session['source'];

const codexTypes = new Set(['session_meta', 'turn_context', 'response_item', 'event_msg']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Identify a supported JSONL format from its initial records, without throwing on bad lines. */
export function detectSource(firstLines: string | Iterable<string>): Source {
  const lines = typeof firstLines === 'string' ? firstLines.split(/\r?\n/) : firstLines;
  for (const line of lines) {
    let record: unknown;
    try { record = JSON.parse(line); } catch { continue; }
    if (!isObject(record)) continue;

    if (typeof record.sessionId === 'string' &&
        ['user', 'assistant', 'system'].includes(String(record.type))) return 'claude-code';

    if (codexTypes.has(String(record.type)) && isObject(record.payload)) return 'codex';
    if (record.type === 'session' && typeof record.id === 'string' &&
        typeof record.timestamp === 'string' && typeof record.cwd === 'string') return 'openclaw';
  }
  return 'unknown';
}
