import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session, Step } from '../src/index.ts';
import { analyzeSession, contextPressure, editRevert, longGap, normalizeFailure, repeatedCommand,
  sameFailure } from '../src/index.ts';
import { makeStuckContextPressureFixture, makeStuckEditRevertFixture, makeStuckLongGapFixture,
  makeStuckRepeatFixture, makeStuckSameFailureFixture } from '../../../tools/make-fixture.ts';
import { parseClaude } from '../src/claude.ts';

const at = '2026-01-01T00:00:00.000Z';
const session = (steps: Step[]): Session => ({
  source: 'unknown', id: 'synthetic-analysis', startedAt: at, endedAt: at, models: [], steps,
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, links: [], warnings: [],
});
const tool = (id: string, name: string, input: unknown, output?: string, isError?: boolean): Step => ({
  id, lane: 'main', kind: 'tool', at, raw: [], tool: { name, input, output, isError, callId: id },
});
const other = (id: string): Step => ({ id, lane: 'main', kind: 'assistant', at, raw: [] });

test('generated stuck fixtures have exactly their expected findings', async () => {
  for (const fixture of [makeStuckRepeatFixture(), makeStuckSameFailureFixture(),
    makeStuckEditRevertFixture(), makeStuckLongGapFixture(), makeStuckContextPressureFixture()]) {
    const parsed = await parseClaude(fixture.sessionJsonl);
    assert.deepEqual(analyzeSession(parsed), JSON.parse(fixture.expectedJson).findings);
  }
});

test('edit revert needs a successful explicit replacement in the same file', () => {
  const edit = (id: string, path: string, oldText: string, newText: string, isError = false): Step => ({
    ...tool(id, 'Edit', { file_path: path, old_string: oldText, new_string: newText }, 'Updated', isError),
    files: isError ? [] : [{ path, op: 'edit' }],
  });
  const steps = [
    edit('1', 'a.ts', 'before', 'after'),
    edit('2', 'b.ts', 'after', 'before'),
    edit('3', 'a.ts', 'after', 'before', true),
    edit('4', 'a.ts', 'after', 'before'),
  ];
  assert.deepEqual(editRevert(session(steps)), [{ kind: 'edit-revert', stepIds: ['1', '4'],
    summary: 'An earlier edit was reverted' }]);
  assert.deepEqual(editRevert(session([tool('5', 'apply_patch', '*** Update File: a.ts', 'Success')])), []);
});

test('long gaps exclude user wait and recorded tool duration; malformed timestamps do not flag', () => {
  const minute = (id: string, kind: Step['kind'], count: number): Step => ({
    id, kind, lane: 'main', at: new Date(Date.parse(at) + count * 60_000).toISOString(), raw: [],
  });
  const steps = [minute('u', 'user', 0), minute('a', 'assistant', 1),
    minute('u2', 'user', 20), minute('t', 'tool', 21), minute('next', 'assistant', 27)];
  assert.deepEqual(longGap(session(steps)), [{ kind: 'long-gap', stepIds: ['t', 'next'],
    summary: 'No recorded step for 6 minutes' }]);
  steps[3]!.durationMs = 6 * 60_000;
  assert.deepEqual(longGap(session(steps)), []);
  steps[3]!.at = 'not-a-date';
  assert.deepEqual(longGap(session(steps)), []);
});

test('context pressure uses per-request input semantics, strict threshold, and known single model', () => {
  const base = session([other('at-boundary'), other('above')]);
  base.models = ['claude-sonnet-4-5-20250929'];
  base.steps[0]!.usage = { input: 150_000, output: 100_000, cacheRead: 10_000, cacheWrite: 0 };
  base.steps[1]!.usage = { input: 150_001, output: 0, cacheRead: 10_000, cacheWrite: 0 };
  assert.deepEqual(contextPressure(base), [{ kind: 'context-pressure', stepIds: ['above'],
    summary: 'Request context exceeded 80% of the model window' }]);
  base.source = 'codex';
  assert.deepEqual(contextPressure(base), []);
  base.steps[1]!.usage.input = 160_001;
  assert.equal(contextPressure(base).length, 1);
  base.models.push('gpt-4.1');
  assert.deepEqual(contextPressure(base), []);
});

test('repeated inputs canonicalize object order but preserve meaningful internal whitespace', () => {
  const steps = [
    tool('1', 'Bash', { command: ' npm test ', cwd: '/home/demo/project' }),
    tool('2', 'Bash', { cwd: '/home/demo/project', command: 'npm test' }),
    tool('3', 'Bash', { command: 'npm  test', cwd: '/home/demo/project' }),
    tool('4', 'Bash', { command: 'npm test', cwd: '/home/demo/project' }),
  ];
  assert.deepEqual(repeatedCommand(session(steps)), [{
    kind: 'repeated-command', stepIds: ['1', '2', '4'], summary: 'Bash repeated 3 times',
  }]);
  assert.deepEqual(repeatedCommand(session([tool('1', 'Bash', {}), ...Array.from({ length: 19 }, (_, i) => other(`${i}`)),
    tool('2', 'Bash', {}), tool('3', 'Bash', {})])), []);
});

test('same failure requires explicit errors and normalizes paths, hashes, numbers and whitespace', () => {
  assert.equal(normalizeFailure('Failed /home/demo/a.ts line 12 abc1234'),
    normalizeFailure('failed /home/demo/b.ts  line 45 def5678'));
  const steps = [
    tool('1', 'Bash', { command: 'one' }, 'Failed /home/demo/a.ts line 12 abc1234', true),
    tool('2', 'Bash', { command: 'two' }, 'failed /home/demo/b.ts line 45 def5678', true),
    tool('3', 'Bash', { command: 'three' }, 'Failed /home/demo/c.ts line 99 fedc123', false),
    tool('4', 'Read', {}, 'Failed /home/demo/d.ts line 16 aaaa123', true),
  ];
  assert.deepEqual(sameFailure(session(steps)), [{
    kind: 'same-failure', stepIds: ['1', '2'], summary: 'Bash failed 2 times with the same error',
  }]);
});
