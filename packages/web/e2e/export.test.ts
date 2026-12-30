import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { runCli } from '../../cli/src/index.ts';

test('redacted export loads from file:// with no network or planted secrets', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'atv-export-browser-'));
  const browser = await chromium.launch({ headless: true });
  try {
    const output = join(directory, 'trace.html');
    const fixture = resolve('fixtures/redaction/session.jsonl');
    assert.equal(await runCli(['export', fixture, '-o', output], () => {}, () => {}), 0);
    const html = await readFile(output, 'utf8');
    for (const planted of ['sk-FAKE123', 'ghp_FAKE123', 'github_pat_FAKE123', 'glpat-FAKE123',
      'xoxb-FAKE123', 'AKIAFAKE123', 'AIzaFAKE123', 'pretendvalue', 'demo@example.test',
      '/home/demo', '/Users/demo', 'FAKE-KEY-MATERIAL']) assert.equal(html.includes(planted), false, planted);

    const page = await browser.newPage();
    const networkRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on('request', request => {
      if (/^(?:https?|wss?):\/\//.test(request.url())) networkRequests.push(request.url());
    });
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(pathToFileURL(output).href);
    await page.getByRole('tabpanel', { name: 'Session overview' }).waitFor();
    assert.equal(await page.locator('.source-tag').innerText(), 'Claude Code');
    assert.equal(await page.locator('.session-meta span').first().innerText(), 'synthetic-claude-basic');
    assert.equal(await page.locator('link[rel="stylesheet"], script[src]').count(), 0);

    await page.getByRole('tab', { name: 'Timeline' }).click();
    await page.locator('.step-row.kind-user').click();
    const inspector = await page.getByRole('dialog').innerText();
    assert.match(inspector, /\[REDACTED PRIVATE KEY\]/);
    assert.match(inspector, /API_TOKEN=\[REDACTED\]/);
    assert.equal(inspector.includes('demo@example.test'), false);
    assert.deepEqual(networkRequests, []);
    assert.deepEqual(pageErrors, []);
    await page.close();
  } finally {
    await browser.close();
    await rm(directory, { recursive: true, force: true });
  }
});
