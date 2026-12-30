import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Session } from '@agent-trace-viewer/core';
import { embedSession } from './server.ts';

const defaultAssets = fileURLToPath(new URL('../../../dist/', import.meta.url));
const styleLink = '<link rel="stylesheet" href="./app.css">';
const scriptLink = '<script defer src="./app.js"></script>';
const demoLink = '<script defer src="./demo.js"></script>';
const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; worker-src blob:; connect-src 'none'; img-src data:; base-uri 'none'; form-action 'none'">`;

/** Produce one self-contained HTML document from the built static viewer and a normalized session. */
export async function renderExportHtml(session: Session, assetsDirectory = defaultAssets): Promise<string> {
  const [template, css, js] = await Promise.all(['index.html', 'app.css', 'app.js']
    .map(file => readFile(join(assetsDirectory, file), 'utf8')));
  if (!template.includes(styleLink) || !template.includes(scriptLink) || !template.includes(demoLink) || !template.includes('</head>')) {
    throw new Error('Viewer assets do not match the export template');
  }
  const html = template
    .replace(demoLink, '')
    .replace(styleLink, `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`)
    .replace(scriptLink, `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`)
    .replace('</head>', `  ${policy}\n</head>`);
  return embedSession(html, session);
}
