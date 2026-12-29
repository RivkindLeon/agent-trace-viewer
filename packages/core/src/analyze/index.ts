import type { Session, Step } from '../model.ts';

export type Finding = {
  kind: 'repeated-command' | 'same-failure';
  stepIds: string[];
  summary: string;
};

export const analysisThresholds = {
  repeatedCommand: { minCount: 3, withinSteps: 20 },
  sameFailure: { minCount: 2 },
} as const;

function normalizedInput(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return JSON.stringify(value.replaceAll('\r\n', '\n').trim());
  if (Array.isArray(value)) return `[${value.map(item => normalizedInput(item) ?? 'null').join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${normalizedInput(item) ?? 'null'}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function normalizeFailure(output: string): string {
  return output.toLowerCase()
    .replace(/\b[a-f0-9]{7,}\b/g, '<hash>')
    .replace(/(?:[a-z]:[\\/]|\.{1,2}[\\/]|\/)[^\s,;:()]+|\b[\w.-]+(?:[\\/][\w.-]+)+/g, '<path>')
    .replace(/\b\d+(?:\.\d+)?\b/g, '<number>')
    .replace(/\s+/g, ' ').trim();
}

type IndexedStep = { step: Step; index: number };

/** Detect repeated normalized tool inputs within a bounded step span. */
export function repeatedCommand(session: Session): Finding[] {
  const groups = new Map<string, IndexedStep[]>();
  session.steps.forEach((step, index) => {
    if (step.kind !== 'tool' || !step.tool) return;
    const input = normalizedInput(step.tool.input);
    if (input === undefined) return;
    const key = JSON.stringify([step.tool.name, input]);
    const group = groups.get(key) ?? [];
    group.push({ step, index });
    groups.set(key, group);
  });
  const findings: Finding[] = [];
  for (const group of groups.values()) {
    let active: IndexedStep[] = [];
    for (let cursor = 0; cursor < group.length; cursor++) {
      const current = group[cursor]!;
      const recent = group.slice(Math.max(0, cursor + 1 - analysisThresholds.repeatedCommand.minCount), cursor + 1);
      if (recent.length < analysisThresholds.repeatedCommand.minCount ||
          current.index - recent[0]!.index > analysisThresholds.repeatedCommand.withinSteps) continue;
      if (active.length && active.at(-1) === group[cursor - 1]) active.push(current);
      else {
        if (active.length) findings.push({ kind: 'repeated-command',
          stepIds: active.map(item => item.step.id), summary: `${active[0]!.step.tool!.name} repeated ${active.length} times` });
        active = recent;
      }
    }
    if (active.length) findings.push({ kind: 'repeated-command',
      stepIds: active.map(item => item.step.id), summary: `${active[0]!.step.tool!.name} repeated ${active.length} times` });
  }
  return findings;
}

/** Group explicitly failed calls with the same normalized error text. */
export function sameFailure(session: Session): Finding[] {
  const groups = new Map<string, Step[]>();
  for (const step of session.steps) {
    if (step.kind !== 'tool' || !step.tool || step.tool.isError !== true || !step.tool.output) continue;
    const error = normalizeFailure(step.tool.output);
    if (!error) continue;
    const key = JSON.stringify([step.tool.name, error]);
    const group = groups.get(key) ?? [];
    group.push(step);
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter(group => group.length >= analysisThresholds.sameFailure.minCount)
    .map(group => ({ kind: 'same-failure', stepIds: group.map(step => step.id),
      summary: `${group[0]!.tool!.name} failed ${group.length} times with the same error` }));
}

export function analyzeSession(session: Session): Finding[] {
  const order = new Map(session.steps.map((step, index) => [step.id, index]));
  return [...repeatedCommand(session), ...sameFailure(session)]
    .sort((a, b) => (order.get(a.stepIds[0]!) ?? 0) - (order.get(b.stepIds[0]!) ?? 0) || a.kind.localeCompare(b.kind));
}
