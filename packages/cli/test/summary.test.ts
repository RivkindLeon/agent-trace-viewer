import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { formatOverview, parseSessionFile, runCli } from '../src/index.ts';

const fixture = (name: string) => resolve('fixtures', name, 'session.jsonl');

test('CLI parses all supported synthetic sources and emits normalized JSON', async () => {
  for (const [name, source] of [
    ['claude-basic', 'claude-code'], ['codex-basic', 'codex'], ['openclaw-basic', 'openclaw'],
  ] as const) {
    const session = await parseSessionFile(fixture(name));
    assert.equal(session.source, source);
    let output = '';
    let error = '';
    const code = await runCli(['--json', fixture(name)], text => { output += text; }, text => { error += text; });
    assert.equal(code, 0);
    assert.equal(error, '');
    const { findings, ...parsed } = JSON.parse(output);
    assert.deepEqual(parsed, session);
    assert.deepEqual(findings, JSON.parse(readFileSync(resolve('fixtures', name, 'expected.json'), 'utf8')).findings);
    assert.equal(output, JSON.stringify({ ...session, findings }, null, 2) + '\n');
  }
});

test('CLI JSON includes the exact expected findings for every synthetic fixture', async () => {
  const names = readdirSync(resolve('fixtures'), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  for (const name of names) {
    let output = '';
    assert.equal(await runCli(['--json', fixture(name)], text => { output += text; }), 0);
    const expected = JSON.parse(readFileSync(resolve('fixtures', name, 'expected.json'), 'utf8'));
    assert.deepEqual(JSON.parse(output).findings, expected.findings);
  }
});

test('CLI overview includes session totals and outcome without inventing cost', async () => {
  const session = await parseSessionFile(fixture('openclaw-basic'));
  assert.equal(formatOverview(session), [
    'Source: OpenClaw',
    'Session: synthetic-openclaw-basic',
    'Title: Synthetic child session',
    'Models: openclaw-synthetic-model',
    'Started: 2026-01-01T00:00:00.000Z',
    'Ended: 2026-01-01T00:00:06.000Z',
    'Duration: 6s',
    'Turns: 1',
    'Tool calls: 1',
    'Tokens: input 120, output 30, cache read 25, cache write 5',
    'Files changed: 0',
    'Tool errors: 0',
    'Warnings: 0',
    'Outcome: The synthetic project exports an answer.',
    '',
  ].join('\n'));
  assert.equal(formatOverview(session).includes('Cost:'), false);
});

test('CLI overview reports changed paths, errors, known cost, and PR links', async () => {
  const session = await parseSessionFile(fixture('claude-files'));
  const summary = formatOverview(session);
  assert.match(summary, /Files changed: 2\nTool errors: 4\n/);
  const withMetadata = await parseSessionFile(fixture('claude-subagent'));
  const metadataSummary = formatOverview(withMetadata);
  assert.match(metadataSummary, /Cost: ~\$0\.2500/);
  assert.match(metadataSummary, /PR: https:\/\/github\.com\/example\/demo\/pull\/12/);
});

test('CLI uses an executable bin and gives concise errors for bad arguments or formats', async () => {
  const run = spawnSync(resolve('node_modules/.bin/atv'), [fixture('claude-basic')], { encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^Source: Claude Code\n/);
  assert.equal(run.stderr, '');

  const namedRun = spawnSync(resolve('node_modules/.bin/agent-log-lens'), [fixture('claude-basic')], { encoding: 'utf8' });
  assert.equal(namedRun.status, 0);
  assert.equal(namedRun.stdout, run.stdout);
  assert.equal(namedRun.stderr, '');

  let output = '';
  let error = '';
  assert.equal(await runCli([], text => { output += text; }, text => { error += text; }), 1);
  assert.equal(output, '');
  assert.match(error, /^Usage: atv /);

  error = '';
  assert.equal(await runCli([resolve('package.json')], () => {}, text => { error += text; }), 1);
  assert.equal(error, 'atv: Unsupported session format\n');

  output = '';
  assert.equal(await runCli(['--help'], text => { output += text; }), 0);
  assert.match(output, /^Usage: atv /);
});
