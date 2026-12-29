import type { Session } from '@agent-trace-viewer/core';

export type ToolSummary = {
  name: string;
  calls: number;
  failures: number;
  timedCalls: number;
  totalDurationMs?: number;
  medianDurationMs?: number;
};

export function summarizeTools(session: Session): ToolSummary[] {
  const groups = new Map<string, { calls: number; failures: number; durations: number[] }>();
  for (const step of session.steps) {
    if (step.kind !== 'tool' || !step.tool) continue;
    const name = step.tool.name || 'Unknown tool';
    let group = groups.get(name);
    if (!group) {
      group = { calls: 0, failures: 0, durations: [] };
      groups.set(name, group);
    }
    group.calls++;
    if (step.tool.isError === true) group.failures++;
    if (step.durationMs !== undefined && Number.isFinite(step.durationMs) && step.durationMs >= 0) {
      group.durations.push(step.durationMs);
    }
  }
  return [...groups].map(([name, group]) => {
    const durations = group.durations.sort((a, b) => a - b);
    const middle = Math.floor(durations.length / 2);
    const medianDurationMs = durations.length
      ? durations.length % 2 ? durations[middle] : (durations[middle - 1]! + durations[middle]!) / 2
      : undefined;
    return {
      name, calls: group.calls, failures: group.failures, timedCalls: durations.length,
      totalDurationMs: durations.length ? durations.reduce((sum, duration) => sum + duration, 0) : undefined,
      medianDurationMs,
    };
  }).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}
