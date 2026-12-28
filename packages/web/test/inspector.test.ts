import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeClaudeBasicFixture } from '../../../tools/make-fixture.ts';
import { parseClaude } from '../../core/src/index.ts';
import { formatToolInput, outputPreview } from '../src/inspector.ts';

test('inspector formats a paired synthetic tool call without losing source lines', async () => {
  const session = await parseClaude(makeClaudeBasicFixture().sessionJsonl);
  const step = session.steps.find(item => item.kind === 'tool')!;
  assert.ok(step.tool);
  assert.equal(step.raw.length, 2);
  assert.match(formatToolInput(step.tool.input), /\n/);
  assert.equal(outputPreview(step.tool.output!, false).text, step.tool.output);
  assert.equal(outputPreview(step.tool.output!, false).truncated, false);
});

test('inspector truncates long output by default and restores it with show all', () => {
  const output = 'synthetic output '.repeat(400);
  const preview = outputPreview(output, false);
  assert.equal(preview.truncated, true);
  assert.equal(preview.text.length, 4_002);
  assert.equal(preview.text.endsWith('\n…'), true);
  assert.deepEqual(outputPreview(output, true), { text: output, truncated: true });
  assert.equal(formatToolInput('plain input'), 'plain input');
  assert.equal(formatToolInput(undefined), 'No input recorded');
});
