import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkFixtures } from './check-fixtures.ts';

function withFixtures(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'atv-fixtures-'));
  try { run(root); } finally { rmSync(root, { recursive: true, force: true }); }
}

test('accepts synthetic fixtures and permitted demo home paths', () => withFixtures(root => {
  mkdirSync(join(root, 'claude-basic'));
  writeFileSync(join(root, 'claude-basic', 'session.jsonl'), '{"cwd":"/home/demo/project","text":"hello"}\n');
  writeFileSync(join(root, 'claude-basic', 'expected.json'), '{"path":"/Users/demo/project"}\n');
  assert.deepEqual(checkFixtures(root), []);
}));

test('rejects non-demo home paths, including in redaction fixtures', () => withFixtures(root => {
  mkdirSync(join(root, 'redaction'));
  writeFileSync(join(root, 'redaction', 'session.jsonl'), '{"text":"/Users/alice/project /home/bob/work"}\n');
  assert.deepEqual(checkFixtures(root).map(finding => finding.rule), [
    'non-demo home path', 'non-demo home path',
  ]);
}));

test('rejects each documented secret pattern outside redaction fixtures', () => withFixtures(root => {
  mkdirSync(join(root, 'claude-basic'));
  writeFileSync(join(root, 'claude-basic', 'session.jsonl'), [
    'sk-synthetic123', 'ghp_synthetic123', 'xoxb-synthetic123', 'AKIASYNTHETIC123',
    '-----BEGIN RSA PRIVATE KEY-----', 'API_TOKEN=fake', 'demo@example.test',
  ].join('\n'));
  assert.deepEqual(new Set(checkFixtures(root).map(finding => finding.rule)), new Set([
    'credential prefix', 'private key', 'secret assignment', 'email address',
  ]));
}));

test('allows planted fake secrets only under fixtures/redaction', () => withFixtures(root => {
  mkdirSync(join(root, 'redaction'));
  writeFileSync(join(root, 'redaction', 'session.jsonl'), 'sk-synthetic123 demo@example.test API_KEY=fake');
  assert.deepEqual(checkFixtures(root), []);
}));
