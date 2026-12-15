import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeClaudeBasicFixture, makeClaudeBrokenFixture, makeClaudeFilesFixture, makeClaudeSubagentFixture } from '../../../tools/make-fixture.ts';
import { detectClaude, parseClaude } from '../src/index.ts';

const { sessionJsonl, expectedJson } = makeClaudeBasicFixture();

test('Claude basic fixture matches its overview and pairs tool calls with results', async () => {
  assert.equal(detectClaude(sessionJsonl), true);
  const expected = JSON.parse(expectedJson);
  const session = await parseClaude(sessionJsonl);
  assert.equal(session.source, expected.overview.source);
  assert.equal(session.id, expected.overview.id);
  assert.equal(session.startedAt, expected.overview.startedAt);
  assert.equal(session.endedAt, expected.overview.endedAt);
  assert.deepEqual(session.models, expected.overview.models);
  assert.deepEqual(session.usage, expected.overview.usage);
  assert.deepEqual(session.steps.map(step => step.kind), expected.stepKinds);
  assert.equal(session.steps.filter(step => step.kind === 'tool').length, expected.overview.toolCalls);
  assert.deepEqual(session.steps.filter(step => step.kind === 'tool').map(step => step.durationMs), [1000, 1000, 1000]);
  assert.deepEqual(session.steps.filter(step => step.kind === 'tool').map(step => step.raw), [[2, 3], [4, 5], [6, 7]]);
  assert.equal(session.steps[1]?.usage?.input, 120);
  assert.equal(session.steps[3]?.usage?.input, 80);
  assert.equal(session.steps[5]?.usage?.input, 70);
  assert.deepEqual(session.warnings, []);
});

test('tool results pair by call id, including out-of-order results and errors', async () => {
  const jsonl = [
    { type: 'assistant', uuid: 'a', sessionId: 'synthetic', timestamp: '2026-01-01T00:00:00Z', message: { model: 'synthetic', content: [
      { type: 'tool_use', id: 'one', name: 'Bash', input: { command: 'first' } },
      { type: 'tool_use', id: 'two', name: 'Bash', input: { command: 'second' } },
    ], usage: { input_tokens: 4, output_tokens: 2 } } },
    { type: 'user', uuid: 'b', timestamp: '2026-01-01T00:00:02Z', message: { content: [
      { type: 'tool_result', tool_use_id: 'two', content: [{ type: 'text', text: 'failed' }], is_error: true },
      { type: 'tool_result', tool_use_id: 'one', content: 'passed' },
    ] } },
  ].map(record => JSON.stringify(record)).join('\n');
  const session = await parseClaude((async function* () { yield* jsonl.split('\n'); })());
  assert.deepEqual(session.steps.map(step => step.tool?.output), ['passed', 'failed']);
  assert.deepEqual(session.steps.map(step => step.tool?.isError), [false, true]);
  assert.deepEqual(session.steps.map(step => step.durationMs), [2000, 2000]);
  assert.deepEqual(session.steps.map(step => step.usage?.input), [4, undefined]);
  assert.deepEqual(session.warnings, []);
});

test('unpaired calls warn without losing the step', async () => {
  const line = JSON.stringify({ type: 'assistant', uuid: 'a', timestamp: '2026-01-01T00:00:00Z', message: {
    content: [{ type: 'tool_use', id: 'one', name: 'Read', input: {} }],
  } });
  const session = await parseClaude(line);
  assert.equal(session.steps[0]?.tool?.output, undefined);
  assert.deepEqual(session.warnings, [{ kind: 'unpaired-tool-call', line: 1, message: 'Tool call has no result' }]);
});

test('repeated records for one assistant request count its latest usage once', async () => {
  const record = (uuid: string, output: number) => JSON.stringify({
    type: 'assistant', uuid, timestamp: '2026-01-01T00:00:00Z',
    message: { id: 'same-request', content: [{ type: 'text', text: uuid }],
      usage: { input_tokens: 10, output_tokens: output, cache_read_input_tokens: 5 } },
  });
  const session = await parseClaude(`${record('a', 2)}\n${record('b', 3)}\n`);
  assert.deepEqual(session.usage, { input: 10, output: 3, cacheRead: 5, cacheWrite: 0 });
  assert.deepEqual(session.steps.map(step => step.usage?.output), [3, undefined]);
});

test('Claude subagent fixture maps lanes and session metadata', async () => {
  const { sessionJsonl, expectedJson } = makeClaudeSubagentFixture();
  const expected = JSON.parse(expectedJson);
  const session = await parseClaude(sessionJsonl);
  assert.equal(session.title, expected.overview.title);
  assert.deepEqual(session.links, expected.overview.links);
  assert.deepEqual(session.cost, expected.overview.cost);
  assert.deepEqual(session.usage, expected.overview.usage);
  assert.deepEqual(session.steps.map(step => step.kind), expected.stepKinds);
  assert.deepEqual(session.steps.map(step => step.lane), expected.lanes);
  assert.equal(session.steps[1]?.durationMs, 1000);
  assert.deepEqual(session.steps[1]?.raw, [4, 5]);
  assert.deepEqual(session.warnings, []);
});

test('invalid metadata is ignored without replacing the last valid values', async () => {
  const records = [
    { type: 'pr-link', prUrl: 'not a URL' },
    { type: 'pr-link', prUrl: 'https://github.com/example/demo/pull/12' },
    { type: 'pr-link', prUrl: 'https://github.com/example/demo/pull/13' },
    { type: 'pr-link', prUrl: 'https://github.com/example/demo/pull/12' },
    { type: 'custom-title', customTitle: 'Original' },
    { type: 'custom-title', customTitle: '  ' },
    { type: 'custom-title' },
    { type: 'cost-state', totalCostUSD: 0.4 },
    { type: 'cost-state', totalCostUSD: -1 },
    { type: 'cost-state', totalCostUSD: '1' },
  ];
  const session = await parseClaude(records.map(record => JSON.stringify(record)).join('\n'));
  assert.deepEqual(session.links, [
    { kind: 'pr', url: 'https://github.com/example/demo/pull/12' },
    { kind: 'pr', url: 'https://github.com/example/demo/pull/13' },
  ]);
  assert.equal(session.title, 'Original');
  assert.deepEqual(session.cost, { usd: 0.4, estimated: false });
  assert.deepEqual(session.warnings, []);
});

test('Claude files fixture maps only proven successful file operations', async () => {
  const { sessionJsonl, expectedJson } = makeClaudeFilesFixture();
  const expected = JSON.parse(expectedJson);
  const session = await parseClaude(sessionJsonl);
  assert.equal(session.id, expected.overview.id);
  assert.deepEqual(session.steps.map(step => step.kind), expected.stepKinds);
  assert.deepEqual(session.steps.filter(step => step.kind === 'tool').map(step => step.files ?? []), expected.files);
  assert.deepEqual(session.usage, expected.overview.usage);
  assert.deepEqual(session.warnings, []);
});

test('file evidence follows result order and ignores unpaired or malformed calls', async () => {
  const record = (value: unknown) => JSON.stringify(value);
  const path = '/home/demo/project/src/ordered.ts';
  const jsonl = [
    { type: 'assistant', message: { content: [
      { type: 'tool_use', id: 'later', name: 'Write', input: { file_path: path } },
      { type: 'tool_use', id: 'first', name: 'Read', input: { file_path: path } },
      { type: 'tool_use', id: 'unpaired', name: 'Edit', input: { file_path: path } },
      { type: 'tool_use', id: 'bad-path', name: 'Read', input: { file_path: '' } },
    ] } },
    { type: 'user', message: { content: [
      { type: 'tool_result', tool_use_id: 'first', content: 'old content' },
      { type: 'tool_result', tool_use_id: 'later', content: 'written' },
      { type: 'tool_result', tool_use_id: 'bad-path', content: 'ok' },
    ] } },
  ].map(record).join('\n');
  const session = await parseClaude(jsonl);
  assert.deepEqual(session.steps.map(step => step.files ?? []), [
    [{ path, op: 'edit' }], [{ path, op: 'read' }], [], [],
  ]);
  assert.deepEqual(session.warnings.map(warning => warning.kind), ['unpaired-tool-call']);
});

test('Claude broken fixture preserves known steps and reports malformed and unknown records', async () => {
  const { sessionJsonl, expectedJson } = makeClaudeBrokenFixture();
  const expected = JSON.parse(expectedJson);
  const session = await parseClaude(sessionJsonl);
  assert.deepEqual(session.steps.map(step => step.kind), expected.stepKinds);
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })), expected.warnings);
  assert.equal(session.steps[2]?.tool?.output, undefined);
  assert.equal(session.id, expected.overview.id);
  assert.deepEqual(session.usage, expected.overview.usage);
  assert.equal(session.startedAt, expected.overview.startedAt);
  assert.equal(session.endedAt, expected.overview.endedAt);
});

test('a malformed final line with a terminator is invalid JSON, not a truncated line', async () => {
  const session = await parseClaude('{"type":"assistant", broken}\n');
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })),
    [{ kind: 'invalid-json', line: 1 }]);
});

test('Claude parsing accepts primitive records and broken lines from async input', async () => {
  const lines = ['null', '[]', '{"type":"future"}', '{"type":"assistant"'];
  const session = await parseClaude((async function* () { yield* lines; })());
  assert.deepEqual(session.steps.map(step => step.kind), ['other']);
  assert.deepEqual(session.warnings.map(({ kind, line }) => ({ kind, line })), [
    { kind: 'unknown-record', line: 1 },
    { kind: 'unknown-record', line: 2 },
    { kind: 'unknown-record', line: 3 },
    { kind: 'truncated-line', line: 4 },
  ]);
});
