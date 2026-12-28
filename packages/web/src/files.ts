import type { Session, Step } from '@agent-trace-viewer/core';

type Operation = NonNullable<Step['files']>[number]['op'];
export type FileTouch = { stepId: string; stepIndex: number; at: string; op: Operation };
export type FileSummary = {
  path: string;
  counts: Record<Operation, number>;
  firstAt: string;
  lastAt: string;
  touches: FileTouch[];
};

export function summarizeFiles(session: Session): FileSummary[] {
  const files = new Map<string, FileSummary>();
  session.steps.forEach((step, stepIndex) => {
    for (const { path, op } of step.files ?? []) {
      let summary = files.get(path);
      if (!summary) {
        summary = { path, counts: { read: 0, edit: 0, create: 0, delete: 0 },
          firstAt: step.at, lastAt: step.at, touches: [] };
        files.set(path, summary);
      }
      summary.counts[op]++;
      summary.touches.push({ stepId: step.id, stepIndex, at: step.at, op });
      if (Date.parse(step.at) < Date.parse(summary.firstAt)) summary.firstAt = step.at;
      if (Date.parse(step.at) > Date.parse(summary.lastAt)) summary.lastAt = step.at;
    }
  });
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
}
