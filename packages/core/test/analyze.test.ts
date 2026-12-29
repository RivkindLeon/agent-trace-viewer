import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session, Step } from '../src/index.ts';
import { analyzeSession, normalizeFailure, repeatedCommand, sameFailure } from '../src/index.ts';
import { makeStuckRepeatFixture, makeStuckSameFailureFixture } from '../../../tools/make-fixture.ts';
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
  for (const fixture of [makeStuckRepeatFixture(), makeStuckSameFailureFixture()]) {
    const parsed = await parseClaude(fixture.sessionJsonl);
    assert.deepEqual(analyzeSession(parsed), JSON.parse(fixture.expectedJson).findings);
  }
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
