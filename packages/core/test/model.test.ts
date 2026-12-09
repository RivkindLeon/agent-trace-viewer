import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ParseWarning, Session, Step, Usage } from '../src/index.ts';

const usage: Usage = { input: 10, output: 4, cacheRead: 2, cacheWrite: 1, reasoning: 3 };
const warning: ParseWarning = { kind: 'unpaired-tool-call', line: 2, message: 'No result' };
const step: Step = {
  id: 'tool-1',
  parentId: 'message-1',
  lane: 'subagent:helper',
  kind: 'tool',
  at: '2026-01-01T00:00:00.000Z',
  durationMs: 120,
  tool: { name: 'Read', input: { file_path: '/home/demo/file.ts' }, callId: 'call-1' },
  usage,
  files: [{ path: '/home/demo/file.ts', op: 'read' }],
  raw: [2, 3],
};
const session: Session = {
  source: 'claude-code',
  id: 'synthetic-session',
  startedAt: '2026-01-01T00:00:00.000Z',
  endedAt: '2026-01-01T00:00:01.000Z',
  models: ['synthetic-model'],
  steps: [step],
  usage,
  links: [{ kind: 'pr', url: 'https://example.test/pr/1' }],
  warnings: [warning],
};

test('normalised model supports tool steps and parser warnings', () => {
  assert.equal(session.steps[0]?.tool?.callId, 'call-1');
  assert.equal(session.warnings[0]?.line, 2);
});

// @ts-expect-error Unknown sources are represented by the "unknown" source value.
const invalidSource: Session['source'] = 'other';
// @ts-expect-error Subagent lanes require a subagent identifier prefix.
const invalidLane: Step['lane'] = 'helper';
// @ts-expect-error File operations are a closed set.
const invalidOperation: NonNullable<Step['files']>[number]['op'] = 'rename';

void invalidSource;
void invalidLane;
void invalidOperation;
