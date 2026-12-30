import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeSession, parseClaude } from '../../core/src/index.ts';
import { makeStuckRepeatFixture } from '../../../tools/make-fixture.ts';
import { findingSpanStepIds } from '../src/stuck.ts';

test('a finding highlights every step between its first and last evidence step', async () => {
  const session = await parseClaude(makeStuckRepeatFixture().sessionJsonl);
  const finding = analyzeSession(session)[0]!;
  session.steps.splice(2, 0, { id: 'intervening', lane: 'main', kind: 'thinking',
    at: session.steps[2]!.at, text: 'Check the invented result.', raw: [] });
  assert.deepEqual(findingSpanStepIds(session, finding), [
    'repeat-call-1:0', 'intervening', 'repeat-call-2:0', 'repeat-call-3:0',
  ]);
  assert.deepEqual(findingSpanStepIds(session, { ...finding, stepIds: ['missing'] }), []);
});
