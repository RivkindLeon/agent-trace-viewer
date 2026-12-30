import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { checkFixtures } from './check-fixtures.ts';
import { makeClaudeBasicFixture, makeClaudeBrokenFixture, makeClaudeFilesFixture, makeClaudeSubagentFixture, makeCodexAbortedFixture, makeCodexBasicFixture, makeCodexPatchFixture, makeOpenClawBasicFixture, makeRedactionFixture, makeStuckContextPressureFixture, makeStuckEditRevertFixture, makeStuckLongGapFixture, makeStuckRepeatFixture, makeStuckSameFailureFixture } from './make-fixture.ts';

test('claude-basic is reproducible and passes the fixture guard', () => {
  const fixture = makeClaudeBasicFixture();
  const directory = resolve('fixtures/claude-basic');
  assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
  assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
  assert.deepEqual(checkFixtures(resolve('fixtures')), []);
});

test('claude-basic has a prompt, thinking, three paired tool calls, and an answer', () => {
  const { sessionJsonl, expectedJson } = makeClaudeBasicFixture();
  const records = sessionJsonl.trimEnd().split('\n').map(line => JSON.parse(line));
  const expected = JSON.parse(expectedJson);
  const assistantRecords = records.filter(record => record.type === 'assistant');
  const blocks = assistantRecords.flatMap(record => record.message.content);
  const calls = blocks.filter(block => block.type === 'tool_use');
  const results = records.flatMap(record => record.message.content instanceof Array
    ? record.message.content.filter((block: { type: string }) => block.type === 'tool_result')
    : []);

  assert.equal(records[0].message.content, 'Inspect the demo project and run its tests.');
  assert.equal(blocks[0].type, 'thinking');
  assert.equal(calls.length, 3);
  assert.deepEqual(results.map(result => result.tool_use_id), calls.map(call => call.id));
  assert.equal(blocks.at(-1).type, 'text');
  assert.equal(expected.overview.toolCalls, calls.length);
  assert.equal(expected.overview.durationMs,
    Date.parse(records.at(-1).timestamp) - Date.parse(records[0].timestamp));
  assert.deepEqual(expected.overview.usage, assistantRecords.reduce((totals, record) => {
    const usage = record.message.usage;
    totals.input += usage.input_tokens;
    totals.output += usage.output_tokens;
    totals.cacheRead += usage.cache_read_input_tokens;
    totals.cacheWrite += usage.cache_creation_input_tokens;
    return totals;
  }, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }));
  assert.deepEqual(expected.stepKinds, ['user', 'thinking', 'tool', 'tool', 'tool', 'assistant']);
  assert.deepEqual(expected.findings, []);
});

test('claude-subagent is reproducible and contains synthetic sidechain metadata', () => {
  const fixture = makeClaudeSubagentFixture();
  const directory = resolve('fixtures/claude-subagent');
  assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
  assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
  const records = fixture.sessionJsonl.trimEnd().split('\n').map(line => JSON.parse(line));
  assert.equal(records.filter(record => record.isSidechain === true).length, 3);
  assert.deepEqual(records.filter(record => record.type === 'cost-state').map(record => record.totalCostUSD), [0.1, 0.25]);
  assert.equal(records.filter(record => record.type === 'pr-link').length, 2);
  assert.deepEqual(checkFixtures(resolve('fixtures')), []);
});

test('claude-files is reproducible and covers read, edit, create, and unknown Write outcomes', () => {
  const fixture = makeClaudeFilesFixture();
  const directory = resolve('fixtures/claude-files');
  assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
  assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
  const expected = JSON.parse(fixture.expectedJson);
  assert.deepEqual(expected.files.map((files: unknown[]) => files.length), [1, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual(checkFixtures(resolve('fixtures')), []);
});

test('claude-broken is reproducible and has an unterminated final line', () => {
  const fixture = makeClaudeBrokenFixture();
  const directory = resolve('fixtures/claude-broken');
  assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
  assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
  assert.equal(fixture.sessionJsonl.endsWith('\n'), false);
  assert.deepEqual(checkFixtures(resolve('fixtures')), []);
});

for (const [name, makeFixture] of [
  ['codex-basic', makeCodexBasicFixture], ['codex-aborted', makeCodexAbortedFixture],
  ['codex-patch', makeCodexPatchFixture],
] as const) {
  test(`${name} is reproducible and uses Codex rollout records`, () => {
    const fixture = makeFixture();
    const directory = resolve('fixtures', name);
    assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
    assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
    const records = fixture.sessionJsonl.trimEnd().split('\n').map(line => JSON.parse(line));
    assert.equal(records[0].type, 'session_meta');
    assert.ok(records.every(record => record.timestamp && record.payload));
    assert.deepEqual(checkFixtures(resolve('fixtures')), []);
  });
}

test('redaction fixture is reproducible and contains only planted fake secrets', () => {
  const fixture = makeRedactionFixture();
  const directory = resolve('fixtures/redaction');
  assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
  assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
  assert.deepEqual(checkFixtures(resolve('fixtures')), []);
});

test('openclaw-basic is reproducible and uses synthetic session-manager entries', () => {
  const fixture = makeOpenClawBasicFixture();
  const directory = resolve('fixtures/openclaw-basic');
  assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
  assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
  const records = fixture.sessionJsonl.trimEnd().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(records[0], {
    type: 'session', version: 1, id: 'synthetic-openclaw-basic',
    timestamp: '2026-01-01T00:00:00.000Z', cwd: '/home/demo/project',
    parentSession: 'synthetic-openclaw-parent',
  });
  assert.equal(records.filter(record => record.type === 'message').length, 4);
  assert.equal(records.find(record => record.type === 'message' && record.message.role === 'assistant')
    .message.content.some((block: { type: string }) => block.type === 'toolCall'), true);
  assert.equal(records.find(record => record.type === 'message' && record.message.role === 'toolResult')
    .message.toolCallId, 'call-openclaw-1');
  assert.deepEqual(JSON.parse(fixture.expectedJson).stepKinds,
    ['user', 'thinking', 'tool', 'assistant', 'compaction']);
  assert.deepEqual(checkFixtures(resolve('fixtures')), []);
});

for (const [name, makeFixture] of [
  ['stuck-repeat', makeStuckRepeatFixture], ['stuck-same-failure', makeStuckSameFailureFixture],
  ['stuck-edit-revert', makeStuckEditRevertFixture], ['stuck-long-gap', makeStuckLongGapFixture],
  ['stuck-context-pressure', makeStuckContextPressureFixture],
] as const) {
  test(`${name} is reproducible and carries an expected finding`, () => {
    const fixture = makeFixture();
    const directory = resolve('fixtures', name);
    assert.equal(readFileSync(resolve(directory, 'session.jsonl'), 'utf8'), fixture.sessionJsonl);
    assert.equal(readFileSync(resolve(directory, 'expected.json'), 'utf8'), fixture.expectedJson);
    assert.equal(JSON.parse(fixture.expectedJson).findings.length, 1);
    assert.deepEqual(checkFixtures(resolve('fixtures')), []);
  });
}
