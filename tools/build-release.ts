import { chmod, copyFile, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

/** Prepare a standalone npm CLI package without private workspace dependencies. */
export async function buildRelease(): Promise<void> {
  const root = resolve('release');
  await rm(root, { recursive: true, force: true });
  await mkdir(resolve(root, 'packages/cli/bin'), { recursive: true });
  await cp(resolve('dist'), resolve(root, 'dist'), { recursive: true });
  await copyFile(resolve('README.md'), resolve(root, 'README.md'));
  await copyFile(resolve('LICENSE'), resolve(root, 'LICENSE'));
  await build({
    entryPoints: [resolve('packages/cli/bin/atv.ts')],
    bundle: true, platform: 'node', format: 'esm', target: 'node26',
    outfile: resolve(root, 'packages/cli/bin/atv.js'),
    legalComments: 'none',
  });
  await chmod(resolve(root, 'packages/cli/bin/atv.js'), 0o755);
  await writeFile(resolve(root, 'package.json'), `${JSON.stringify({
    name: 'agent-log-lens', version: '0.1.0', description: 'Local-first viewer for coding-agent session logs',
    type: 'module', license: 'MIT', engines: { node: '>=26' },
    repository: { type: 'git', url: 'git+https://github.com/RivkindLeon/agent-trace-viewer.git' },
    bin: { atv: 'packages/cli/bin/atv.js', 'agent-log-lens': 'packages/cli/bin/atv.js' },
    files: ['dist/', 'packages/cli/bin/atv.js', 'README.md', 'LICENSE'],
  }, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('tools/build-release.ts')) await buildRelease();
