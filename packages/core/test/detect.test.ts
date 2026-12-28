import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  makeClaudeBasicFixture, makeClaudeBrokenFixture, makeClaudeFilesFixture,
  makeClaudeSubagentFixture,
  makeCodexAbortedFixture, makeCodexBasicFixture, makeCodexPatchFixture,
  makeOpenClawBasicFixture,
} from '../../../tools/make-fixture.ts';
import { detectSource } from '../src/index.ts';

for (const [name, makeFixture] of [
  ['claude-basic', makeClaudeBasicFixture],
  ['claude-broken', makeClaudeBrokenFixture],
  ['claude-files', makeClaudeFilesFixture],
  ['claude-subagent', makeClaudeSubagentFixture],
] as const) {
  test(`detects ${name} fixture`, () => {
    const { sessionJsonl } = makeFixture();
    assert.equal(detectSource(sessionJsonl), 'claude-code');
    assert.equal(detectSource(sessionJsonl.split('\n')), 'claude-code');
  });
}

for (const makeFixture of [makeCodexBasicFixture, makeCodexAbortedFixture, makeCodexPatchFixture]) {
  test('detects a synthetic Codex fixture', () => {
    assert.equal(detectSource(makeFixture().sessionJsonl), 'codex');
  });
}

test('detects Codex from a documented record shape after malformed and unrelated lines', () => {
  const lines = [
    '{broken',
    JSON.stringify({ type: 'future', payload: {} }),
    JSON.stringify({ type: 'session_meta', payload: { id: 'synthetic-codex' } }),
  ];
  assert.equal(detectSource(lines), 'codex');
  assert.equal(detectSource(lines.join('\n')), 'codex');
});

test('detects OpenClaw from its session header', () => {
  const { sessionJsonl } = makeOpenClawBasicFixture();
  assert.equal(detectSource(sessionJsonl), 'openclaw');
  assert.equal(detectSource(sessionJsonl.split('\n')), 'openclaw');
  assert.equal(detectSource('{broken\n' + sessionJsonl), 'openclaw');
});

test('does not infer a format from shared names without their format-specific envelope', () => {
  assert.equal(detectSource('{"type":"assistant"}\n'), 'unknown');
  assert.equal(detectSource('{"type":"response_item"}\n'), 'unknown');
  assert.equal(detectSource('null\n[]\n{broken'), 'unknown');
});
