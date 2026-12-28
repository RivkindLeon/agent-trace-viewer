import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  makeClaudeBasicFixture, makeOpenClawBasicFixture,
} from '../../../tools/make-fixture.ts';
import { summarizeSession } from '../src/index.ts';
import { parseWorkerText } from '../src/worker.ts';

test('web worker parses a generated synthetic session and overview matches fixture totals', async () => {
  const { sessionJsonl, expectedJson } = makeOpenClawBasicFixture();
  const expected = JSON.parse(expectedJson).overview;
  const session = await parseWorkerText(sessionJsonl);
  const overview = summarizeSession(session);
  for (const key of ['source', 'id', 'title', 'startedAt', 'endedAt', 'models', 'durationMs', 'turns', 'toolCalls', 'usage'] as const) {
    assert.deepEqual(overview[key], expected[key]);
  }
  assert.equal(overview.toolErrors, 0);
  assert.equal(overview.filesChanged, 0);
  assert.equal(overview.outcome, 'The synthetic project exports an answer.');
  assert.equal(overview.warnings, 0);
});

test('web worker detects another source and rejects unknown input', async () => {
  const session = await parseWorkerText(makeClaudeBasicFixture().sessionJsonl);
  assert.equal(session.source, 'claude-code');
  assert.equal(summarizeSession(session).toolCalls, 3);
  await assert.rejects(parseWorkerText('{"type":"unrelated"}\n'), /Unsupported session format/);
});
