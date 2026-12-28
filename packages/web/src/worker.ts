import { detectSource, parseClaude, parseCodex, parseOpenClaw } from '@agent-trace-viewer/core';
import type { Session } from '@agent-trace-viewer/core';
import type { ParseRequest, ParseResponse } from './protocol.ts';

/** Parsing stays inside the Worker; the main thread only reads the local file. */
export async function parseWorkerText(text: string): Promise<Session> {
  switch (detectSource(text)) {
    case 'claude-code': return parseClaude(text);
    case 'codex': return parseCodex(text);
    case 'openclaw': return parseOpenClaw(text);
    default: throw new Error('Unsupported session format');
  }
}

const scope = globalThis as typeof globalThis & {
  onmessage?: (event: MessageEvent<ParseRequest>) => void;
  postMessage?: (message: ParseResponse) => void;
};
if (typeof document === 'undefined' && typeof scope.postMessage === 'function') {
  scope.onmessage = async (event: MessageEvent<ParseRequest>) => {
    const request = event.data;
    if (!request || typeof request.id !== 'number' || typeof request.text !== 'string') return;
    let response: ParseResponse;
    try { response = { id: request.id, ok: true, session: await parseWorkerText(request.text) }; }
    catch (error) {
      response = { id: request.id, ok: false,
        error: error instanceof Error ? error.message : 'Unable to parse session' };
    }
    scope.postMessage?.(response);
  };
}
