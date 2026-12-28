import type { Session } from '@agent-trace-viewer/core';

export type Overview = {
  source: Session['source'];
  id: string;
  title?: string;
  models: string[];
  startedAt: string;
  endedAt: string;
  durationMs?: number;
  turns: number;
  toolCalls: number;
  toolErrors: number;
  filesChanged: number;
  usage: Session['usage'];
  cost?: Session['cost'];
  outcome?: string;
  warnings: number;
};

export function summarizeSession(session: Session): Overview {
  const start = Date.parse(session.startedAt);
  const end = Date.parse(session.endedAt);
  const durationMs = Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : undefined;
  const tools = session.steps.filter(step => step.kind === 'tool');
  const changed = new Set(session.steps.flatMap(step =>
    (step.files ?? []).filter(file => file.op !== 'read').map(file => file.path)));
  return {
    source: session.source, id: session.id, title: session.title, models: session.models,
    startedAt: session.startedAt, endedAt: session.endedAt, durationMs,
    turns: session.steps.filter(step => step.kind === 'user').length,
    toolCalls: tools.length, toolErrors: tools.filter(step => step.tool?.isError).length,
    filesChanged: changed.size, usage: session.usage, cost: session.cost,
    outcome: session.steps.slice().reverse().find(step => step.kind === 'assistant' && step.text)?.text,
    warnings: session.warnings.length,
  };
}
