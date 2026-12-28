import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  makeClaudeBasicFixture, makeClaudeSubagentFixture, makeOpenClawBasicFixture,
} from '../../../tools/make-fixture.ts';
import { formatDirectoryTable, listSessionDirectory, runCli } from '../src/index.ts';

test('directory CLI lists direct synthetic sessions newest first and skips unsupported JSONL', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atv-directory-'));
  try {
    await writeFile(join(directory, 'older.jsonl'), makeClaudeBasicFixture().sessionJsonl);
    await writeFile(join(directory, 'newer.jsonl'),
      makeOpenClawBasicFixture().sessionJsonl.replaceAll('2026-01-01', '2026-01-02'));
    await writeFile(join(directory, 'unsupported.jsonl'), '{"type":"unrelated"}\n');
    await writeFile(join(directory, 'notes.txt'), 'not a transcript');
    await mkdir(join(directory, 'nested.jsonl'));
    const listed = await listSessionDirectory(directory);
    assert.equal(listed.sessions.length, 2);
    assert.equal(listed.skipped, 1);
    const table = formatDirectoryTable(listed.sessions);
    const lines = table.trimEnd().split('\n');
    assert.match(lines[0]!, /^Date \(UTC\)\s+Source\s+Duration\s+Tokens in\/out\s+Cost\s+Title$/);
    assert.match(lines[1]!, /^2026-01-02 00:00\s+OpenClaw\s+6s\s+120\/30\s+-\s+Synthetic child session$/);
    assert.match(lines[2]!, /^2026-01-01 00:00\s+Claude Code\s+7s\s+360\/110\s+-\s+-$/);
    let output = '';
    let error = '';
    assert.equal(await runCli([directory], text => { output += text; }, text => { error += text; }), 0);
    assert.equal(output, table);
    assert.equal(error, 'atv: skipped 1 unreadable or unsupported JSONL file\n');
    error = '';
    assert.equal(await runCli(['--json', directory], () => {}, text => { error += text; }), 1);
    assert.equal(error, 'atv: --json requires a session file\n');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('directory table includes known cost and is deterministic for equal timestamps', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atv-directory-'));
  try {
    await writeFile(join(directory, 'cost.jsonl'), makeClaudeSubagentFixture().sessionJsonl);
    const { sessions, skipped } = await listSessionDirectory(directory);
    assert.equal(skipped, 0);
    assert.match(formatDirectoryTable(sessions), /~\$0\.2500\s+Example session/);
    const sameTime = formatDirectoryTable([
      { ...sessions[0]!, id: 'z', title: 'Zulu' },
      { ...sessions[0]!, id: 'a', title: 'Alpha' },
    ]).trimEnd().split('\n');
    assert.match(sameTime[1]!, /Alpha$/);
    assert.match(sameTime[2]!, /Zulu$/);
    assert.equal(formatDirectoryTable([]), 'No supported session files found.\n');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
