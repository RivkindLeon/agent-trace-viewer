import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

export async function buildWeb(): Promise<void> {
  const worker = await build({
    entryPoints: [resolve('packages/web/src/worker.ts')],
    bundle: true, write: false, platform: 'browser', format: 'iife', target: 'es2022',
    minify: true, legalComments: 'none',
  });
  const workerSource = worker.outputFiles?.[0]?.text;
  if (!workerSource) throw new Error('Worker bundle is empty');
  await mkdir(resolve('dist'), { recursive: true });
  await build({
    entryPoints: [resolve('packages/web/src/app.tsx')],
    bundle: true, outfile: resolve('dist/app.js'), platform: 'browser', format: 'iife',
    target: 'es2022', minify: true, legalComments: 'none',
    define: { __ATV_WORKER_SOURCE__: JSON.stringify(workerSource) },
  });
  await writeFile(resolve('dist/index.html'), await readFile(resolve('packages/web/index.html')));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('tools/build-web.ts')) {
  await buildWeb();
}
