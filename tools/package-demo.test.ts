import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { demoSiteProjectId, packageDemo } from './package-demo.ts';

test('public demo package contains only the built static viewer and hosting manifest', async () => {
  const output = await mkdtemp(join(tmpdir(), 'agent-log-lens-demo-'));
  try {
    await packageDemo(output);
    assert.deepEqual((await readdir(output)).sort(), ['.openai', 'dist']);
    assert.deepEqual((await readdir(join(output, 'dist'))).sort(),
      ['app.css', 'app.js', 'demo.js', 'index.html']);
    const manifest = JSON.parse(await readFile(join(output, '.openai', 'hosting.json'), 'utf8'));
    assert.deepEqual(manifest, { project_id: demoSiteProjectId, static: { directory: 'dist' } });
    for (const asset of await readdir(join(output, 'dist'))) {
      assert.deepEqual(await readFile(join(output, 'dist', asset)), await readFile(resolve('dist', asset)));
    }
    await packageDemo(output);
    await writeFile(join(output, 'dist', 'extra.txt'), 'unexpected');
    await assert.rejects(packageDemo(output), /unexpected static asset/);
  } finally { await rm(output, { recursive: true, force: true }); }
});
