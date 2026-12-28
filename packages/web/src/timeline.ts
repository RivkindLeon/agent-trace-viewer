import type { Session, Step } from '@agent-trace-viewer/core';

export type TimelineRow =
  | { kind: 'lane'; lane: Step['lane']; count: number }
  | { kind: 'step'; step: Step; offset: number };

/** Retain transcript order while adding one collapsible header at each subagent's first step. */
export function timelineRows(session: Session, collapsed: ReadonlySet<Step['lane']>): TimelineRow[] {
  const counts = new Map<Step['lane'], number>();
  for (const step of session.steps) if (step.lane !== 'main') counts.set(step.lane, (counts.get(step.lane) ?? 0) + 1);
  const seen = new Set<Step['lane']>();
  const start = Date.parse(session.startedAt);
  const end = Date.parse(session.endedAt);
  const span = end - start;
  const rows: TimelineRow[] = [];
  for (const step of session.steps) {
    if (step.lane !== 'main' && !seen.has(step.lane)) {
      rows.push({ kind: 'lane', lane: step.lane, count: counts.get(step.lane)! });
      seen.add(step.lane);
    }
    if (collapsed.has(step.lane)) continue;
    const at = Date.parse(step.at);
    const offset = Number.isFinite(at) && Number.isFinite(span) && span > 0
      ? Math.min(100, Math.max(0, ((at - start) / span) * 100)) : 0;
    rows.push({ kind: 'step', step, offset });
  }
  return rows;
}

export function visibleRange(total: number, scrollTop: number, viewportHeight: number, rowHeight = 64, overscan = 5):
  { start: number; end: number; top: number; bottom: number } {
  const start = Math.min(total, Math.max(0, Math.floor(Math.max(0, scrollTop) / rowHeight) - overscan));
  const end = Math.min(total, Math.ceil((Math.max(0, scrollTop) + viewportHeight) / rowHeight) + overscan);
  return { start, end, top: start * rowHeight, bottom: Math.max(0, total - end) * rowHeight };
}

export function stepPreview(step: Step): string {
  const text = step.kind === 'tool'
    ? `${step.tool?.name ?? 'Unknown tool'}${step.tool?.input === undefined ? '' : ` · ${typeof step.tool.input === 'string' ? step.tool.input : JSON.stringify(step.tool.input) ?? ''}`}`
    : step.text ?? '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 150 ? clean.slice(0, 149) + '…' : clean || 'No visible content';
}
