import type { Session } from '@agent-trace-viewer/core';

export type ParseRequest = { id: number; text: string };
export type ParseResponse =
  | { id: number; ok: true; session: Session }
  | { id: number; ok: false; error: string };
