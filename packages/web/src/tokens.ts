import type { Session, Usage } from '@agent-trace-viewer/core';

export type TokenPoint = {
  stepId: string;
  at: string;
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  context: number;
  cumulative: number;
};

export type TokenSeries = {
  points: TokenPoint[];
  compactions: { at: string; position: number }[];
};

// Codex input includes cached tokens; Claude Code and OpenClaw report fresh input separately.
function freshInput(source: Session['source'], usage: Usage): number {
  return source === 'codex' ? Math.max(0, usage.input - usage.cacheRead - usage.cacheWrite) : usage.input;
}

export function tokenSeries(session: Session): TokenSeries {
  const points: TokenPoint[] = [];
  const compactions: TokenSeries['compactions'] = [];
  let cumulative = 0;
  const denominator = Math.max(1, session.steps.length - 1);
  session.steps.forEach((step, index) => {
    if (step.kind === 'compaction') compactions.push({ at: step.at, position: index / denominator });
    if (!step.usage) return;
    const { cacheRead, cacheWrite, output } = step.usage;
    const fresh = freshInput(session.source, step.usage);
    cumulative += fresh + cacheRead + cacheWrite + output;
    points.push({ stepId: step.id, at: step.at, freshInput: fresh, cacheRead, cacheWrite, output,
      context: fresh + cacheRead + cacheWrite, cumulative });
  });
  return { points, compactions };
}
