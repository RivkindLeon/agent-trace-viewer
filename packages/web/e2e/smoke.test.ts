import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { parseSessionFile, startViewer } from '../../cli/src/index.ts';
import { makePerformanceSession } from '../../../tools/make-fixture.ts';

const sourceLabel = {
  'claude-code': 'Claude Code', codex: 'Codex CLI', openclaw: 'OpenClaw', unknown: 'Unknown',
} as const;
const numeric = async (locator: { innerText(): Promise<string> }): Promise<number> =>
  Number((await locator.innerText()).replaceAll(',', ''));

test('every synthetic fixture loads in the browser with expected overview and tool inspector', async t => {
  const browser = await chromium.launch({ headless: true });
  try {
    const names = (await readdir(resolve('fixtures'), { withFileTypes: true }))
      .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    assert.ok(names.length >= 8);
    for (const name of names) await t.test(name, async () => {
      const directory = resolve('fixtures', name);
      const expected = JSON.parse(await readFile(resolve(directory, 'expected.json'), 'utf8')).overview;
      const page = await browser.newPage();
      const networkRequests: string[] = [];
      page.on('request', request => {
        if (/^https?:\/\//.test(request.url())) networkRequests.push(request.url());
      });
      try {
        await page.goto(pathToFileURL(resolve('dist/index.html')).href);
        assert.equal(await page.title(), 'Agent Log Lens');
        assert.match(await page.locator('.brand').innerText(), /Agent Log Lens/);
        await page.locator('input[type="file"]').setInputFiles(resolve(directory, 'session.jsonl'));
        await page.getByRole('tabpanel', { name: 'Session overview' }).waitFor();
        assert.equal(await page.locator('.source-tag').innerText(), sourceLabel[expected.source as keyof typeof sourceLabel], name);
        assert.equal(await page.locator('.session-meta span').first().innerText(), expected.id, name);
        if (expected.title) assert.equal(await page.locator('.overview h2').innerText(), expected.title, name);
        assert.equal(await page.locator('.metric-card').nth(0).locator('strong').innerText(),
          expected.displayDuration ?? `${expected.durationMs / 1000}s`, name);
        assert.equal(await numeric(page.locator('.metric-card').nth(1).locator('strong')), expected.turns, name);
        assert.equal(await numeric(page.locator('.metric-card').nth(2).locator('strong')), expected.toolCalls, name);
        const counters = page.locator('.detail-card').first().locator('.usage-row strong');
        for (const [index, key] of ['input', 'output', 'cacheRead', 'cacheWrite'].entries()) {
          assert.equal(await numeric(counters.nth(index)), expected.usage[key], `${name} ${key}`);
        }
        assert.equal(await page.locator('.detail-card').nth(1).locator('.usage-row strong').first().innerText(),
          expected.models.join(', ') || 'Unknown', name);
        if (expected.cost) {
          const shown = await page.locator('.detail-card').nth(1).locator('.usage-row strong').last().innerText();
          assert.equal(shown, `${expected.cost.estimated ? '~' : ''}$${expected.cost.usd.toFixed(4)}`, name);
        }
        const parsed = await parseSessionFile(resolve(directory, 'session.jsonl'));
        await page.getByRole('tab', { name: 'Tools' }).click();
        await page.getByRole('tabpanel', { name: 'Session tools' }).waitFor();
        const toolSteps = parsed.steps.filter(step => step.kind === 'tool' && step.tool);
        const toolNames = new Set(toolSteps.map(step => step.tool!.name || 'Unknown tool'));
        assert.equal(await page.locator('.tools-table tbody tr').count(), toolNames.size, `${name} tool groups`);
        if (toolSteps.length) {
          const firstName = await page.locator('.tools-table tbody th').first().innerText();
          const firstRow = page.locator('.tools-table tbody tr').first();
          const matching = toolSteps.filter(step => (step.tool!.name || 'Unknown tool') === firstName);
          assert.equal(await numeric(firstRow.locator('td').nth(0)), matching.length, `${name} tool calls`);
          assert.equal(await numeric(firstRow.locator('td').nth(1)), matching.filter(step => step.tool!.isError === true).length,
            `${name} tool failures`);
          assert.equal(await numeric(firstRow.locator('td').nth(2)), matching.filter(step => step.durationMs !== undefined).length,
            `${name} timed calls`);
        }
        await page.getByRole('tab', { name: 'Tokens & context' }).click();
        await page.getByRole('tabpanel', { name: 'Tokens and context' }).waitFor();
        const requests = parsed.steps.filter(step => step.usage).length;
        assert.equal(await page.locator('.token-table tbody tr').count(), requests, `${name} token requests`);
        assert.equal(await page.locator('.compaction-markers line').first().count(),
          parsed.steps.some(step => step.kind === 'compaction') && requests > 0 ? 1 : 0, `${name} compaction markers`);
        if (requests) assert.equal(await page.locator('.token-chart svg').count(), 2, `${name} charts`);
        if (name === 'claude-files') {
          await page.getByRole('tab', { name: 'Files' }).click();
          await page.getByRole('tabpanel', { name: 'Session files' }).waitFor();
          assert.equal(await page.locator('.files-table tbody tr').count(), 2);
          await page.getByRole('button', { name: '/home/demo/project/src/index.ts' }).click();
          assert.equal(await page.locator('.file-step-link').count(), 4);
          await page.locator('.file-step-link').first().click();
          await page.getByRole('dialog').waitFor();
          assert.equal(await page.locator('.step-focused').count(), 1);
          await page.getByRole('button', { name: 'Close step inspector' }).click();
        }
        await page.getByRole('tab', { name: 'Stuck' }).click();
        await page.getByRole('tabpanel', { name: 'Session findings' }).waitFor();
        const findings = JSON.parse(await readFile(resolve(directory, 'expected.json'), 'utf8')).findings;
        assert.equal(await page.locator('.finding-link').count(), findings.length, `${name} findings`);
        if (findings.length) {
          assert.match(await page.locator('.finding-link').first().innerText(), new RegExp(findings[0].summary));
          await page.locator('.finding-link').first().click();
          assert.equal(await page.getByRole('tab', { name: 'Timeline' }).getAttribute('aria-selected'), 'true');
          assert.equal(await page.getByRole('dialog').count(), 0);
          assert.equal(await page.locator('.step-in-finding').count(), findings[0].stepIds.length,
            `${name} highlighted finding steps`);
          await page.locator('.step-in-finding').first().click();
          await page.getByRole('dialog').waitFor();
          await page.getByRole('button', { name: 'Close step inspector' }).click();
        } else {
          assert.match(await page.getByRole('tabpanel', { name: 'Session findings' }).innerText(), /No stuck patterns/);
        }
        await page.getByRole('tab', { name: 'Timeline' }).click();
        const lanes = page.locator('.lane-toggle');
        for (let index = 0, count = await lanes.count(); index < count; index++) {
          if (await lanes.nth(index).getAttribute('aria-expanded') === 'false') await lanes.nth(index).click();
        }
        if (expected.toolCalls > 0) {
          await page.locator('.step-row.kind-tool').first().click();
          await page.getByRole('dialog').waitFor();
          assert.match(await page.getByRole('dialog').innerText(), /Tool input/);
          assert.match(await page.getByRole('dialog').innerText(), /Source lines?:/);
          await page.getByRole('button', { name: 'Close step inspector' }).click();
          assert.equal(await page.getByRole('dialog').count(), 0);
        }
        assert.deepEqual(networkRequests, [], `${name} made a network request`);
      } finally { await page.close(); }
    });
  } finally { await browser.close(); }
});

test('preloaded loopback viewer makes no requests after its static assets load', async () => {
  const browser = await chromium.launch({ headless: true });
  const session = await parseSessionFile(resolve('fixtures/openclaw-basic/session.jsonl'));
  const { server, url } = await startViewer(session);
  const page = await browser.newPage();
  try {
    await page.goto(url);
    await page.getByRole('tabpanel', { name: 'Session overview' }).waitFor();
    const laterRequests: string[] = [];
    page.on('request', request => laterRequests.push(request.url()));
    await page.getByRole('tab', { name: 'Timeline' }).click();
    await page.locator('.lane-toggle').click();
    await page.locator('.step-row.kind-tool').click();
    await page.getByRole('dialog').waitFor();
    assert.deepEqual(laterRequests, []);
  } finally {
    await page.close();
    await browser.close();
    server.closeAllConnections();
    await new Promise<void>((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  }
});

test('a 5 MB synthetic timeline keeps a bounded DOM and updates promptly when scrolling', async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    await page.goto(pathToFileURL(resolve('dist/index.html')).href);
    await page.locator('input[type="file"]').setInputFiles({
      name: 'synthetic-performance.jsonl', mimeType: 'application/json',
      buffer: Buffer.from(makePerformanceSession()),
    });
    await page.getByRole('tabpanel', { name: 'Session overview' }).waitFor({ timeout: 20_000 });
    await page.getByRole('tab', { name: 'Timeline' }).click();
    const list = page.getByRole('list', { name: 'Timeline steps' });
    assert.ok(await list.locator('.step-row').count() <= 30);

    await list.evaluate(element => { element.scrollTop = 5_000 * 64; });
    await page.waitForFunction(() => /unit-(?:499[0-9]|500[0-9])/.test(
      document.querySelector('.timeline-list .step-row')?.textContent ?? ''), null, { timeout: 3_000 });
    assert.ok(await list.locator('.step-row').count() <= 30);

    await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await page.locator('.timeline-list .step-row.kind-assistant').waitFor({ timeout: 3_000 });
    assert.ok(await list.locator('.step-row').count() <= 30);
  } finally { await page.close(); await browser.close(); }
});
