import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '@agent-trace-viewer/core';
import { makeCodexBasicFixture, makeOpenClawBasicFixture } from '../../../tools/make-fixture.ts';
import { parseWorkerText } from '../src/worker.ts';
import { tokenSeries } from '../src/tokens.ts';

test('OpenClaw requests produce fresh/cache/output context, cumulative usage and compaction markers', async () => {
  const session = await parseWorkerText(makeOpenClawBasicFixture().sessionJsonl);
  const result = tokenSeries(session);
  assert.ok(result.points.length >= 2);
  assert.equal(result.compactions.length, 1);
  for (const [index, point] of result.points.entries()) {
    assert.equal(point.context, point.freshInput + point.cacheRead + point.cacheWrite);
    assert.equal(point.cumulative, (index ? result.points[index - 1]!.cumulative : 0) + point.context + point.output);
  }
  assert.equal(result.points.at(-1)!.cumulative,
    session.usage.input + session.usage.cacheRead + session.usage.cacheWrite + session.usage.output);
});

test('Codex inclusive input is not double counted with cache tokens', async () => {
  const session = await parseWorkerText(makeCodexBasicFixture().sessionJsonl);
  const step = session.steps.find(item => item.usage);
  assert.ok(step);
  step.usage = { input: 100, cacheRead: 60, cacheWrite: 10, output: 20 };
  session.steps = [step];
  assert.deepEqual(tokenSeries(session).points[0], {
    stepId: step.id, at: step.at, freshInput: 30, cacheRead: 60, cacheWrite: 10,
    output: 20, context: 100, cumulative: 120,
  });
});

test('empty usage gives an empty chart but retains compaction markers', () => {
  const session: Session = {
    source: 'unknown', id: 'synthetic', startedAt: '', endedAt: '', models: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    links: [], warnings: [], steps: [{ id: 'c', lane: 'main', kind: 'compaction', at: '2026-01-01T00:00:00Z', raw: [] }],
  };
  assert.deepEqual(tokenSeries(session), { points: [], compactions: [{ at: '2026-01-01T00:00:00Z', position: 0 }] });
});
