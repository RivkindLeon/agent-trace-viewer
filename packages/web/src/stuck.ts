import type { Finding, Session } from '@agent-trace-viewer/core';

/** Include intervening steps so the timeline marks the entire finding span. */
export function findingSpanStepIds(session: Session, finding: Finding): string[] {
  const positions = new Map(session.steps.map((step, index) => [step.id, index]));
  let first = Infinity;
  let last = -1;
  for (const id of finding.stepIds) {
    const index = positions.get(id);
    if (index === undefined) continue;
    first = Math.min(first, index);
    last = Math.max(last, index);
  }
  return last < 0 ? [] : session.steps.slice(first, last + 1).map(step => step.id);
}
