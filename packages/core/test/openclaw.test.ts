import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeOpenClawBasicFixture } from '../../../tools/make-fixture.ts';
import { detectOpenClaw, parseOpenClaw } from '../src/index.ts';

const at = (second: number) => `2026-01-01T00:00:${String(second).padStart(2, '0')}.000Z`;
const row = (type: string, second: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type, id: `entry-${second}`, timestamp: at(second), ...extra });

test('OpenClaw basic fixture maps header, lane, messages, paired tools, usage, and compaction', async () => {
  const { sessionJsonl, expectedJson } = makeOpenClawBasicFixture();
  const expected = JSON.parse(expectedJson);
  assert.equal(detectOpenClaw(sessionJsonl), true);
  const session = await parseOpenClaw(sessionJsonl);
  for (const key of ['source', 'id', 'title', 'cwd', 'startedAt', 'endedAt', 'models', 'usage'] as const) {
    assert.deepEqual(session[key], expected.overview[key]);
  }
  assert.deepEqual(session.steps.map(step => step.kind), expected.stepKinds);
  assert.deepEqual(session.steps.map(step => step.lane), expected.lanes);
  assert.deepEqual(session.steps.map(step => step.files ?? []), expected.files);
  assert.equal(session.steps.filter(step => step.kind === 'user').length, expected.overview.turns);
  assert.equal(session.steps.filter(step => step.kind === 'tool').length, expected.overview.toolCalls);
  assert.deepEqual(session.steps.map(step => step.raw), [[4], [5], [5, 6], [7], [8]]);
  assert.equal(session.steps[2]?.tool?.output, 'export const answer = 42;');
  assert.equal(session.steps[2]?.tool?.isError, false);
  assert.equal(session.steps[2]?.durationMs, 1000);
  assert.deepEqual(session.steps[1]?.usage, { input: 80, output: 20, cacheRead: 15, cacheWrite: 0 });
  assert.deepEqual(session.steps[3]?.usage, { input: 40, output: 10, cacheRead: 10, cacheWrite: 5 });
  assert.equal(session.cost, undefined);
  assert.deepEqual(session.warnings, []);
});

test('OpenClaw preserves content order, pairs results out of order, and honors explicit errors', async () => {
  const rows = [
    row('session', 0, { id: 'synthetic-order', cwd: '/home/demo' }),
    row('model_change', 1, { modelId: 'model-a' }),
    row('message', 2, { message: { role: 'assistant', model: 'model-b', content: [
      { type: 'text', text: 'First.' },
      { type: 'toolCall', id: 'a', name: 'read', arguments: { path: 'a' } },
      { type: 'thinking', thinking: 'Then inspect.' },
      { type: 'toolCall', id: 'b', name: 'read', arguments: { path: 'b' } },
    ], usage: { input: 2, output: 1, cacheRead: 1, cacheWrite: 0, cost: { total: 99 } } } }),
    row('message', 3, { message: { role: 'toolResult', toolCallId: 'b', content: [
      { type: 'text', text: 'error is only text' }, { type: 'text', text: 'second line' },
    ], isError: false } }),
    row('message', 4, { message: { role: 'toolResult', toolCallId: 'a', content: 'ok', isError: true } }),
    row('message', 5, { message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } }),
  ];
  const session = await parseOpenClaw((async function* () { yield* rows; })());
  assert.deepEqual(session.steps.map(step => step.kind), ['assistant', 'tool', 'thinking', 'tool', 'assistant']);
  assert.deepEqual(session.models, ['model-a', 'model-b']);
  assert.deepEqual(session.steps.filter(step => step.kind === 'tool').map(step => step.durationMs), [2000, 1000]);
  assert.deepEqual(session.steps.filter(step => step.kind === 'tool').map(step => step.tool?.isError), [true, false]);
  assert.equal(session.steps[3]?.tool?.output, 'error is only text\nsecond line');
  assert.equal(session.steps[0]?.usage?.input, 2);
  assert.equal(session.cost, undefined);
  assert.deepEqual(session.warnings, []);
});

test('OpenClaw ignores known controls and opaque blocks but keeps visible custom messages', async () => {
  const rows = [
    row('session', 0, { id: 'synthetic-control', cwd: '/home/demo' }),
    row('message', 1, { message: { role: 'user', content: [{ type: 'text', text: 'Hello' }, { type: 'image', data: 'opaque' }] } }),
    ...['reset', 'branch_summary', 'custom', 'label', 'thinking_level_change'].map((type, index) => row(type, index + 2)),
    row('custom_message', 7, { display: false, content: 'hidden' }),
    row('custom_message', 8, { display: true, content: [{ type: 'text', text: 'visible' }] }),
    row('session_info', 9, { name: 'first' }),
    row('session_info', 10, { name: 'last' }),
  ];
  const session = await parseOpenClaw(rows.join('\n'));
  assert.deepEqual(session.steps.map(step => step.text), ['Hello', 'visible']);
  assert.deepEqual(session.steps.map(step => step.lane), ['main', 'main']);
  assert.equal(session.title, 'last');
  assert.deepEqual(session.warnings, []);
});

test('OpenClaw warns on malformed, unknown, missing, and unpaired records without leaking payloads', async () => {
  const rows = [
    row('session', 0, { id: 'synthetic-broken', cwd: '/home/demo' }),
    row('message', 1, { message: { role: 'assistant', content: [{ type: 'toolCall', id: 'pending', name: 'read', arguments: {} }] } }),
    row('message', 2, { message: { role: 'toolResult', toolCallId: 'missing', content: 'secret example' } }),
    row('future', 3, { value: 'secret example' }),
    row('message', 4, { message: { role: 'unexpected', content: 'secret example' } }),
    '{bad}',
    row('reset', 6),
    '{"type":"message"',
  ];
  const session = await parseOpenClaw(rows.join('\n'));
  assert.deepEqual(session.steps.map(step => step.kind), ['tool', 'other']);
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })), [
    { kind: 'unpaired-tool-call', line: 2 }, { kind: 'unpaired-tool-call', line: 3 },
    { kind: 'unknown-record', line: 4 }, { kind: 'unknown-record', line: 5 },
    { kind: 'invalid-json', line: 6 }, { kind: 'truncated-line', line: 8 },
  ]);
  assert.equal(JSON.stringify(session.warnings).includes('secret example'), false);
  assert.equal(session.steps[0]?.tool?.output, undefined);
});

test('OpenClaw rejects a message missing required content', async () => {
  const rows = [
    row('session', 0, { id: 'synthetic-missing-content', cwd: '/home/demo' }),
    row('message', 1, { message: { role: 'user' } }),
  ];
  const session = await parseOpenClaw(rows.join('\n'));
  assert.deepEqual(session.steps, []);
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })),
    [{ kind: 'unknown-record', line: 2 }]);
});
