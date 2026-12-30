import type { Session, Step } from '../model.ts';
import { modelWindows } from '../models.ts';

export type Finding = {
  kind: 'repeated-command' | 'same-failure' | 'edit-revert' | 'long-gap' | 'context-pressure';
  stepIds: string[];
  summary: string;
};

export const analysisThresholds = {
  repeatedCommand: { minCount: 3, withinSteps: 20 },
  sameFailure: { minCount: 2 },
  longGap: { minMs: 5 * 60_000 },
  contextPressure: { fraction: 0.8 },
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

type Edit = { step: Step; path: string; oldText: string; newText: string };

/** Use explicit, successful Claude Edit/MultiEdit replacements only; a patch hunk lacks this contract. */
function edits(step: Step): Edit[] {
  if (step.kind !== 'tool' || !step.tool || step.tool.isError === true ||
      step.tool.output === undefined || !['Edit', 'MultiEdit'].includes(step.tool.name)) return [];
  const input = step.tool.input;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [];
  const fields = input as Record<string, unknown>;
  const path = fields.file_path;
  if (typeof path !== 'string' || !step.files?.some(file => file.path === path && file.op === 'edit')) return [];
  const replacements = step.tool.name === 'MultiEdit' ? fields.edits : [fields];
  if (!Array.isArray(replacements)) return [];
  return replacements.flatMap(replacement => {
    if (!replacement || typeof replacement !== 'object' || Array.isArray(replacement)) return [];
    const pair = replacement as Record<string, unknown>;
    return typeof pair.old_string === 'string' && pair.old_string.length > 0 &&
      typeof pair.new_string === 'string' && pair.new_string.length > 0 && pair.old_string !== pair.new_string
      ? [{ step, path, oldText: pair.old_string, newText: pair.new_string }] : [];
  });
}

/** A later replacement that restores an earlier old string in the same file. */
export function editRevert(session: Session): Finding[] {
  const previous = new Map<string, Map<string, Edit>>();
  const findings: Finding[] = [];
  for (const step of session.steps) for (const edit of edits(step)) {
    const history = previous.get(edit.path) ?? new Map<string, Edit>();
    const original = history.get(edit.newText);
    if (original && original.step.id !== step.id) findings.push({ kind: 'edit-revert', stepIds: [original.step.id, step.id],
      summary: 'An earlier edit was reverted' });
    if (!history.has(edit.oldText)) history.set(edit.oldText, edit);
    previous.set(edit.path, history);
  }
  return findings;
}

/** Flag unexplained gaps between recorded steps, excluding time spent waiting for a user. */
export function longGap(session: Session): Finding[] {
  const findings: Finding[] = [];
  for (let index = 1; index < session.steps.length; index++) {
    const before = session.steps[index - 1]!;
    const after = session.steps[index]!;
    if (before.kind === 'assistant') continue;
    const start = Date.parse(before.at);
    const end = Date.parse(after.at);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const occupied = before.kind === 'tool' && Number.isFinite(before.durationMs) && before.durationMs! > 0
      ? before.durationMs! : 0;
    const gap = end - start - occupied;
    if (gap > analysisThresholds.longGap.minMs) findings.push({ kind: 'long-gap',
      stepIds: [before.id, after.id], summary: `No recorded step for ${Math.round(gap / 60_000)} minutes` });
  }
  return findings;
}

/** Only a single, known session model can be assigned to per-request usage without guessing. */
export function contextPressure(session: Session): Finding[] {
  if (session.models.length !== 1) return [];
  const window = modelWindows[session.models[0]!];
  if (!window) return [];
  return session.steps.flatMap(step => {
    if (!step.usage) return [];
    const { input, cacheRead, cacheWrite } = step.usage;
    if (![input, cacheRead, cacheWrite].every(value => Number.isFinite(value) && value >= 0)) return [];
    const context = session.source === 'codex' ? input : input + cacheRead + cacheWrite;
    return context > window * analysisThresholds.contextPressure.fraction
      ? [{ kind: 'context-pressure' as const, stepIds: [step.id],
        summary: 'Request context exceeded 80% of the model window' }] : [];
  });
}

export function analyzeSession(session: Session): Finding[] {
  const order = new Map(session.steps.map((step, index) => [step.id, index]));
  return [...repeatedCommand(session), ...sameFailure(session), ...editRevert(session),
    ...longGap(session), ...contextPressure(session)]
    .sort((a, b) => (order.get(a.stepIds[0]!) ?? 0) - (order.get(b.stepIds[0]!) ?? 0) || a.kind.localeCompare(b.kind));
}
