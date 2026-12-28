import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  makeClaudeBasicFixture, makeClaudeSubagentFixture, makeCodexBasicFixture, makeOpenClawBasicFixture,
} from '../../../tools/make-fixture.ts';
import { estimateSessionCost, parseClaude, parseCodex, parseOpenClaw } from '../src/index.ts';

test('Claude single-model sessions price fresh input and cache separately', async () => {
  const fixture = makeClaudeBasicFixture().sessionJsonl.replaceAll('claude-synthetic-model', 'claude-sonnet-4-5-20250929');
  const session = await parseClaude(fixture);
  assert.deepEqual(session.cost, { usd: 0.0029715, estimated: true });
  assert.deepEqual(estimateSessionCost(session), session.cost);
});

test('Codex does not bill cached input twice or add reasoning to output', async () => {
  const fixture = makeCodexBasicFixture().sessionJsonl.replaceAll('codex-synthetic-model', 'gpt-4.1');
  const session = await parseCodex(fixture);
  const { input, output, cacheRead, cacheWrite } = session.usage;
  const expected = ((input - cacheRead - cacheWrite) * 2 + output * 8 +
    cacheRead * 0.5 + cacheWrite * 2) / 1_000_000;
  assert.deepEqual(session.cost, { usd: expected, estimated: true });
  assert.equal(session.usage.reasoning !== undefined, true);
});

test('OpenClaw estimates from normalized usage, not provider cost accounting', async () => {
  const fixture = makeOpenClawBasicFixture().sessionJsonl.replaceAll('openclaw-synthetic-model', 'gpt-4.1');
  const session = await parseOpenClaw(fixture);
  assert.deepEqual(session.cost, { usd: 0.0005025, estimated: true });
});

test('explicit cumulative cost wins; unknown or mixed models have no guessed estimate', async () => {
  const explicit = await parseClaude(makeClaudeSubagentFixture().sessionJsonl);
  assert.deepEqual(explicit.cost, { usd: 0.25, estimated: true });
  assert.deepEqual(estimateSessionCost(explicit), explicit.cost);

  const unknown = await parseClaude(makeClaudeBasicFixture().sessionJsonl);
  assert.equal(unknown.cost, undefined);
  const mixed = { ...unknown, models: ['claude-sonnet-4-5-20250929', 'claude-haiku-4-5-20251001'] };
  assert.equal(estimateSessionCost(mixed), undefined);
  assert.equal(estimateSessionCost({ ...unknown, models: ['gpt-4.1'], usage: {
    input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
  } }), undefined);
});
