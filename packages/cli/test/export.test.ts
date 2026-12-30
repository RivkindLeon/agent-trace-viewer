import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { parseSessionFile, renderExportHtml, runCli } from '../src/index.ts';

const fixture = resolve('fixtures/redaction/session.jsonl');

test('export writes one redacted HTML file and reports every planted category', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atv-export-'));
  try {
    const output = join(directory, 'redacted.html');
    let stdout = '';
    let stderr = '';
    assert.equal(await runCli(['export', fixture, '-o', output],
      text => { stdout += text; }, text => { stderr += text; }), 0);
    assert.equal(stderr, '');
    assert.match(stdout, /Exported .* \(redacted\)/);
    assert.match(stdout, /privateKey=1/);
    assert.match(stdout, /credentialPrefix=7/);
    assert.match(stdout, /homePath=3/);
    assert.equal((await stat(output)).mode & 0o777, 0o600);

    const html = await readFile(output, 'utf8');
    assert.match(html, /<style>[\s\S]+<\/style>/);
    assert.match(html, /<script>[\s\S]+<\/script>/);
    assert.match(html, /connect-src 'none'/);
    assert.equal(/(?:src|href)="\.\/app\.(?:js|css)"/.test(html), false);
    for (const planted of ['sk-FAKE123', 'ghp_FAKE123', 'pretendvalue', 'demo@example.test',
      '/home/demo', '/Users/demo', 'FAKE-KEY-MATERIAL']) assert.equal(html.includes(planted), false, planted);
    const embedded = html.match(/<script id="preloaded-session" type="application\/json">(.*?)<\/script>/s);
    assert.ok(embedded);
    assert.equal(JSON.parse(embedded[1]!).id, 'synthetic-claude-basic');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('unredacted export needs both flags, and existing output is never overwritten', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atv-export-'));
  try {
    const output = join(directory, 'unsafe.html');
    let stderr = '';
    assert.equal(await runCli(['export', fixture, '-o', output, '--no-redact'],
      () => {}, text => { stderr += text; }), 1);
    assert.match(stderr, /requires --confirm-unredacted/);
    assert.rejects(readFile(output));
    assert.equal(await runCli(['export', fixture, '-o', output, '--no-redact', '--confirm-unredacted'],
      () => {}, () => {}), 0);
    const html = await readFile(output, 'utf8');
    assert.match(html, /sk-FAKE123/);
    await writeFile(output, 'sentinel');
    stderr = '';
    assert.equal(await runCli(['export', fixture, '-o', output],
      () => {}, text => { stderr += text; }), 1);
    assert.match(stderr, /EEXIST/);
    assert.equal(await readFile(output, 'utf8'), 'sentinel');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('exported inert JSON escapes source HTML delimiters', async () => {
  const session = await parseSessionFile(fixture);
  session.steps[0]!.text = '</script><script>alert(1)</script>';
  const html = await renderExportHtml(session);
  assert.equal(html.includes('</script><script>alert(1)</script>'), false);
  assert.match(html, /\\u003c\/script\\u003e/);
});
