import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeClaudeBasicFixture, makeRedactionFixture } from '../../../tools/make-fixture.ts';
import { parseClaude, redactSession } from '../src/index.ts';

test('generated fixture redacts every planted pattern and reports counts without changing the source', async () => {
  const fixture = makeRedactionFixture();
  const parsed = await parseClaude(fixture.sessionJsonl);
  const original = JSON.stringify(parsed);
  const { session, report } = redactSession(parsed);
  assert.deepEqual(report, JSON.parse(fixture.expectedJson).redactionReport);
  assert.equal(JSON.stringify(parsed), original);
  assert.notEqual(session, parsed);
  assert.equal(session.cwd, '~/project');
  const serialized = JSON.stringify(session);
  for (const fragment of ['sk-FAKE123', 'ghp_FAKE123', 'github_pat_FAKE123', 'glpat-FAKE123',
    'xoxb-FAKE123', 'AKIAFAKE123', 'AIzaFAKE123', 'pretendvalue', 'demo@example.test',
    '/Users/demo', '/home/demo', 'FAKE-KEY-MATERIAL']) assert.equal(serialized.includes(fragment), false, fragment);
  assert.match(serialized, /\[REDACTED PRIVATE KEY\]/);
  assert.match(serialized, /API_TOKEN=\[REDACTED\]/);
});

test('redaction recurses through tool input keys, warnings and links while preserving non-sensitive values', async () => {
  const parsed = await parseClaude(makeClaudeBasicFixture().sessionJsonl);
  const firstTool = parsed.steps.find(step => step.kind === 'tool')!;
  firstTool.tool!.input = { nested: [{ api_key: 'fake-value', harmless: 'visible',
    path: '/home/demo/src/index.ts' }], 'sk-FAKE123': 'value' };
  parsed.links = [{ kind: 'pr', url: 'https://example.test/?token=pretend' }];
  parsed.warnings = [{ kind: 'unknown-record', line: 1, message: 'Contact demo@example.test' }];
  const { session, report } = redactSession(parsed);
  assert.deepEqual(session.steps.find(step => step.kind === 'tool')!.tool!.input, {
    nested: [{ api_key: '[REDACTED]', harmless: 'visible', path: '~/src/index.ts' }],
    '[REDACTED]': 'value',
  });
  assert.equal(session.links[0]!.url, 'https://example.test/?token=[REDACTED]');
  assert.equal(session.warnings[0]!.message, 'Contact [REDACTED EMAIL]');
  assert.equal(report.counts.secretField, 1);
  assert.equal(report.counts.secretAssignment, 1);
  assert.equal(report.counts.credentialPrefix, 1);
  assert.equal(parsed.links[0]!.url, 'https://example.test/?token=pretend');
});

test('clean sessions have zero redactions, and an unterminated private-key block is removed', async () => {
  const parsed = await parseClaude(makeClaudeBasicFixture().sessionJsonl);
  const clean = redactSession(parsed);
  assert.equal(clean.report.counts.privateKey, 0);
  const user = parsed.steps.find(step => step.kind === 'user')!;
  user.text = 'before -----BEGIN PRIVATE KEY-----\nFAKE-KEY-MATERIAL';
  const redacted = redactSession(parsed);
  assert.equal(redacted.session.steps[0]!.text, 'before [REDACTED PRIVATE KEY]');
  assert.equal(redacted.report.counts.privateKey, 1);
});
