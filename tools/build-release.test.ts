import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

test('npm release contains a runnable CLI, viewer assets, and no private workspace dependency', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atv-release-'));
  try {
    const root = resolve('release');
    const metadata = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
    assert.equal(metadata.private, undefined);
    assert.equal(metadata.name, 'agent-log-lens');
    assert.equal(metadata.bin.atv, 'packages/cli/bin/atv.js');
    assert.equal(metadata.bin['agent-log-lens'], metadata.bin.atv);
    const pack = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', root], { encoding: 'utf8' }))[0];
    const publish = JSON.parse(execFileSync('npm', ['publish', '--dry-run', '--json', root],
      { encoding: 'utf8' }))['agent-log-lens'];
    assert.equal(publish.id, 'agent-log-lens@0.1.0');
    const files = pack.files.map((file: { path: string }) => file.path);
    assert.deepEqual(publish.files.map((file: { path: string }) => file.path), files);
    for (const required of ['package.json', 'README.md', 'LICENSE', 'dist/index.html', 'dist/app.js',
      'dist/app.css', 'dist/demo.js', 'packages/cli/bin/atv.js']) assert.ok(files.includes(required), required);
    assert.equal(files.some((file: string) => /(?:fixtures|test|\.jsonl)/.test(file)), false);

    const tarball = JSON.parse(execFileSync('npm', ['pack', root, '--pack-destination', directory, '--json'],
      { encoding: 'utf8' }))[0].filename as string;
    execFileSync('npm', ['install', '--prefix', directory, '--ignore-scripts', '--no-audit',
      resolve(directory, tarball)], { encoding: 'utf8' });
    const installedBin = resolve(directory, 'node_modules/.bin/atv');
    const installedOutput = execFileSync(installedBin, [resolve('fixtures/claude-basic/session.jsonl')],
      { encoding: 'utf8' });
    assert.match(installedOutput, /Session: synthetic-claude-basic/);
    const npxOutput = execFileSync('npx', ['--offline', '--no-install', 'agent-log-lens',
      resolve('fixtures/claude-basic/session.jsonl')], { cwd: directory, encoding: 'utf8' });
    assert.match(npxOutput, /Session: synthetic-claude-basic/);

    const bin = resolve(root, 'packages/cli/bin/atv.js');
    const session = resolve('fixtures/claude-basic/session.jsonl');
    const output = execFileSync(process.execPath, [bin, session], { encoding: 'utf8' });
    assert.match(output, /Session: synthetic-claude-basic/);
    const html = resolve(directory, 'trace.html');
    execFileSync(process.execPath, [bin, 'export', session, '-o', html], { encoding: 'utf8' });
    assert.match(await readFile(html, 'utf8'), /id="preloaded-session"/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
