import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const demoUrl = pathToFileURL(resolve('dist/index.html')).href;

test('bundled synthetic samples work offline and switch views', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const networkRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on('request', request => {
      if (/^(?:https?|wss?):\/\//.test(request.url())) networkRequests.push(request.url());
    });
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(demoUrl);
    const samples = page.locator('.demo-button');
    assert.equal(await samples.count(), 3);

    await page.getByRole('button', { name: /Clean run/ }).click();
    await page.getByRole('tabpanel', { name: 'Session overview' }).waitFor();
    assert.equal(await page.locator('.metric-card').nth(2).locator('strong').innerText(), '3');
    await page.getByRole('tab', { name: 'Tools' }).click();

    await page.getByRole('button', { name: /Looping run/ }).click();
    assert.equal(await page.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected'), 'true');
    await page.getByRole('tab', { name: 'Stuck' }).click();
    assert.match(await page.locator('.finding-link').first().innerText(), /Bash repeated 3 times/);

    await page.getByRole('button', { name: /Subagent run/ }).click();
    await page.getByRole('tab', { name: 'Timeline' }).click();
    assert.match(await page.locator('.lane-toggle').first().innerText(), /Subagent synthetic-researcher/);
    assert.deepEqual(networkRequests, []);
    assert.deepEqual(pageErrors, []);
  } finally { await browser.close(); }
});

test('sample viewer fits a narrow mobile viewport', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(demoUrl);
    assert.equal(await page.locator('.demo-button').count(), 3);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole('button', { name: /Subagent run/ }).click();
    await page.getByRole('tab', { name: 'Timeline' }).click();
    assert.match(await page.locator('.lane-toggle').first().innerText(), /Subagent synthetic-researcher/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole('tab', { name: 'Stuck' }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  } finally { await browser.close(); }
});
