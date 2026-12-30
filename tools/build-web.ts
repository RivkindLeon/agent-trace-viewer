import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { parseClaude } from '../packages/core/src/index.ts';
import { makeClaudeBasicFixture, makeClaudeSubagentFixture, makeStuckRepeatFixture } from './make-fixture.ts';

export async function buildWeb(): Promise<void> {
  const worker = await build({
    entryPoints: [resolve('packages/web/src/worker.ts')],
    bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022',
    minify: true, legalComments: 'none',
  });
  const workerSource = worker.outputFiles?.[0]?.text;
  if (!workerSource) throw new Error('Worker bundle is empty');
  const demos = await Promise.all([
    { id: 'good', label: 'Clean run', description: 'A short successful session', fixture: makeClaudeBasicFixture() },
    { id: 'looping', label: 'Looping run', description: 'A repeated test command', fixture: makeStuckRepeatFixture() },
    { id: 'subagents', label: 'Subagent run', description: 'A separate helper lane', fixture: makeClaudeSubagentFixture() },
  ].map(async ({ id, label, description, fixture }) => ({
    id, label, description, session: await parseClaude(fixture.sessionJsonl),
  })));
  await mkdir(resolve('dist'), { recursive: true });
  await writeFile(resolve('dist/demo.js'), `globalThis.__ATV_DEMO_SESSIONS__ = ${JSON.stringify(demos)};\n`);
  await build({
    entryPoints: [resolve('packages/web/src/app.tsx')],
    bundle: true, outfile: resolve('dist/app.js'), platform: 'browser', format: 'iife',
    target: 'es2022', minify: true, legalComments: 'none',
    define: { __ATV_WORKER_SOURCE__: JSON.stringify(workerSource),
      __ATV_DEMO_SESSIONS__: 'globalThis.__ATV_DEMO_SESSIONS__' },
  });
  await writeFile(resolve('dist/index.html'), await readFile(resolve('packages/web/index.html')));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('tools/build-web.ts')) {
  await buildWeb();
}
