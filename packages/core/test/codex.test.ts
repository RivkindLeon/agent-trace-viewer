import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCodexAbortedFixture, makeCodexBasicFixture } from '../../../tools/make-fixture.ts';
import { detectCodex, parseCodex } from '../src/index.ts';

test('Codex basic fixture maps canonical steps, paired tools, and cumulative usage', async () => {
  const { sessionJsonl, expectedJson } = makeCodexBasicFixture();
  const expected = JSON.parse(expectedJson);
  assert.equal(detectCodex(sessionJsonl), true);
  const session = await parseCodex(sessionJsonl);
  assert.equal(session.source, expected.overview.source);
  assert.equal(session.id, expected.overview.id);
  assert.equal(session.startedAt, expected.overview.startedAt);
  assert.equal(session.endedAt, expected.overview.endedAt);
  assert.deepEqual(session.models, expected.overview.models);
  assert.deepEqual(session.usage, expected.overview.usage);
  assert.deepEqual(session.steps.map(step => step.kind), expected.stepKinds);
  assert.equal(session.steps.filter(step => step.kind === 'tool').length, expected.overview.toolCalls);
  assert.deepEqual(session.steps.filter(step => step.kind === 'tool').map(step => step.raw), [[5, 6], [9, 10], [11]]);
  assert.equal(session.steps[1]?.text, 'Inspect the source.');
  assert.deepEqual(session.steps[2]?.tool?.input, { command: 'ls src' });
  assert.equal(session.steps[2]?.durationMs, 1000);
  assert.deepEqual(session.steps[2]?.usage, { input: 100, output: 20, cacheRead: 40, cacheWrite: 0, reasoning: 8 });
  assert.equal(session.steps[5]?.text, 'The project has one file.\nIt is synthetic.');
  assert.deepEqual(session.steps[5]?.usage, { input: 80, output: 25, cacheRead: 30, cacheWrite: 5, reasoning: 4 });
  assert.deepEqual(session.warnings, []);
});

test('Codex aborted fixture preserves pending calls and failed web search without duplicating outcome', async () => {
  const { sessionJsonl, expectedJson } = makeCodexAbortedFixture();
  const expected = JSON.parse(expectedJson);
  const session = await parseCodex(sessionJsonl);
  assert.deepEqual(session.steps.map(step => step.kind), expected.stepKinds);
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })), expected.warnings);
  assert.equal(session.steps[1]?.text, 'Try a command.');
  assert.equal(session.steps[2]?.tool?.input, 'not valid json');
  assert.equal(session.steps[2]?.tool?.output, undefined);
  assert.equal(session.steps[3]?.tool?.isError, true);
  assert.equal(session.steps[3]?.tool?.output, undefined);
  assert.deepEqual(session.usage, expected.overview.usage);
});

test('Codex pairs out-of-order results and detects only explicit structured failures', async () => {
  const at = (second: number) => `2026-01-01T00:00:0${second}Z`;
  const row = (type: string, second: number, payload: unknown) => JSON.stringify({ type, timestamp: at(second), payload });
  const rows = [
    row('response_item', 0, { type: 'function_call', name: 'shell', call_id: 'a', arguments: '{}' }),
    row('response_item', 1, { type: 'custom_tool_call', name: 'lookup', call_id: 'b', input: { key: 'demo' } }),
    row('response_item', 2, { type: 'custom_tool_call_output', call_id: 'b', output: '{"status":"failed"}' }),
    row('response_item', 3, { type: 'function_call_output', call_id: 'a', output: 'The word error is harmless.' }),
    row('response_item', 4, { type: 'function_call_output', call_id: 'missing', output: '{}' }),
  ];
  const session = await parseCodex((async function* () { yield* rows; })());
  assert.deepEqual(session.steps.map(step => step.tool?.isError), [false, true]);
  assert.deepEqual(session.steps.map(step => step.durationMs), [3000, 1000]);
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })),
    [{ kind: 'unpaired-tool-call', line: 5 }]);
});

test('Codex handles unknown, malformed, and truncated records without throwing', async () => {
  const session = await parseCodex('null\n{"type":"future","payload":{}}\n{bad}\n{"type":"response_item"');
  assert.deepEqual(session.steps.map(step => step.kind), ['other']);
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })), [
    { kind: 'unknown-record', line: 1 }, { kind: 'unknown-record', line: 2 },
    { kind: 'invalid-json', line: 3 }, { kind: 'truncated-line', line: 4 },
  ]);
});

test('Codex uses a later model and does not repeat unchanged token increments', async () => {
  const rows = [
    { type: 'turn_context', payload: { model: 'model-a' } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'first' }] } },
    { type: 'event_msg', payload: { type: 'token_count', info: {
      total_token_usage: { input_tokens: 4, output_tokens: 2 },
      last_token_usage: { input_tokens: 4, output_tokens: 2 },
    } } },
    { type: 'turn_context', payload: { model: 'model-b' } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'second' }] } },
    { type: 'event_msg', payload: { type: 'token_count', info: {
      total_token_usage: { input_tokens: 4, output_tokens: 2 },
      last_token_usage: { input_tokens: 4, output_tokens: 2 },
    } } },
  ];
  const session = await parseCodex(rows.map(row => JSON.stringify(row)).join('\n'));
  assert.deepEqual(session.models, ['model-a', 'model-b']);
  assert.deepEqual(session.steps.map(step => step.usage?.input), [4, undefined]);
  assert.deepEqual(session.usage, { input: 4, output: 2, cacheRead: 0, cacheWrite: 0 });
});
