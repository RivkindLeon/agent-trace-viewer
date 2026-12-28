import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeClaudeFilesFixture, makeClaudeSubagentFixture } from '../../../tools/make-fixture.ts';
import { parseClaude } from '../../core/src/index.ts';
import { stepPreview, timelineRows, visibleRange } from '../src/timeline.ts';

test('timeline preserves time order and collapses a subagent into its own lane header', async () => {
  const session = await parseClaude(makeClaudeSubagentFixture().sessionJsonl);
  const collapsed = new Set([session.steps[1]!.lane]);
  const compact = timelineRows(session, collapsed);
  assert.deepEqual(compact.map(row => row.kind), ['step', 'lane']);
  assert.deepEqual(compact[1], { kind: 'lane', lane: 'subagent:synthetic-researcher', count: 2 });
  const expanded = timelineRows(session, new Set());
  assert.deepEqual(expanded.map(row => row.kind), ['step', 'lane', 'step', 'step']);
  assert.equal(expanded[2]?.kind === 'step' && expanded[2].step.lane, 'subagent:synthetic-researcher');
  assert.equal(expanded[2]?.kind === 'step' && Math.round(expanded[2].offset), 29);
});

test('timeline marks failed tools and previews content without changing steps', async () => {
  const session = await parseClaude(makeClaudeFilesFixture().sessionJsonl);
  const rows = timelineRows(session, new Set()).filter(row => row.kind === 'step');
  assert.equal(rows.length, session.steps.length);
  assert.equal(rows.filter(row => row.step.tool?.isError).length, 4);
  assert.match(stepPreview(rows.find(row => row.step.kind === 'tool')!.step), /^Read · /);
  assert.equal(session.steps.length, 13);
});

test('virtual range keeps a bounded window even for a 20,000-row timeline', () => {
  assert.deepEqual(visibleRange(20_000, 64 * 10_000, 640),
    { start: 9_995, end: 10_015, top: 9_995 * 64, bottom: (20_000 - 10_015) * 64 });
  assert.deepEqual(visibleRange(2, 0, 640), { start: 0, end: 2, top: 0, bottom: 0 });
  assert.deepEqual(visibleRange(0, 0, 640), { start: 0, end: 0, top: 0, bottom: 0 });
});
