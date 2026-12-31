import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const assets = ['index.html', 'app.css', 'app.js', 'demo.js'] as const;
export const demoSiteProjectId = 'appgprj_6b35a507346881919bc8e165d3150f9e';

/** Prepare the exact static payload for the public demo Site; never include source logs. */
export async function packageDemo(outputDir = resolve('release/demo-site')): Promise<void> {
  const sourceDir = resolve('dist');
  const targetDir = resolve(outputDir);
  await mkdir(targetDir, { recursive: true });
  const existing = await readdir(targetDir);
  if (existing.some(name => name !== 'dist' && name !== '.openai')) {
    throw new Error('Demo package directory contains unrelated files');
  }
  await mkdir(resolve(targetDir, 'dist'), { recursive: true });
  await mkdir(resolve(targetDir, '.openai'), { recursive: true });
  const existingAssets = await readdir(resolve(targetDir, 'dist'));
  if (existingAssets.some(name => !assets.includes(name as typeof assets[number]))) {
    throw new Error('Demo package contains an unexpected static asset');
  }
  const existingMetadata = await readdir(resolve(targetDir, '.openai'));
  if (existingMetadata.some(name => name !== 'hosting.json')) {
    throw new Error('Demo package contains unexpected hosting metadata');
  }
  for (const asset of assets) await copyFile(resolve(sourceDir, asset), resolve(targetDir, 'dist', asset));
  await writeFile(resolve(targetDir, '.openai', 'hosting.json'),
    `${JSON.stringify({ project_id: demoSiteProjectId, static: { directory: 'dist' } }, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('tools/package-demo.ts')) {
  await packageDemo();
}
