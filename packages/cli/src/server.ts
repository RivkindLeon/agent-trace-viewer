import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { Session } from '@agent-trace-viewer/core';

const defaultAssets = fileURLToPath(new URL('../../../dist/', import.meta.url));
const assets: Record<string, { file: string; type: string }> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/demo.js': { file: 'demo.js', type: 'text/javascript; charset=utf-8' },
  '/app.css': { file: 'app.css', type: 'text/css; charset=utf-8' },
};

/** Inline normalized data as inert JSON, escaping HTML delimiters before it reaches a script tag. */
export function embedSession(html: string, session: Session): string {
  if (!html.includes('<!-- ATV_SESSION -->')) throw new Error('Viewer template has no session slot');
  const json = JSON.stringify(session).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return html.replace('<!-- ATV_SESSION -->', `<script id="preloaded-session" type="application/json">${json}</script>`);
}

/** Serve only the built static assets and one preloaded session on loopback. */
export async function startViewer(session: Session, assetsDirectory = defaultAssets): Promise<{ server: Server; url: string }> {
  let expectedHost = '';
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; worker-src blob:; connect-src 'none'; img-src data:; base-uri 'none'; form-action 'none'");
    if (request.headers.host !== expectedHost) { response.writeHead(403).end(); return; }
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    let pathname: string;
    try { pathname = new URL(request.url ?? '/', `http://${expectedHost}`).pathname; }
    catch { response.writeHead(400).end(); return; }
    const asset = assets[pathname];
    if (!asset) { response.writeHead(404).end(); return; }
    try {
      let body: string | Buffer = await readFile(join(assetsDirectory, asset.file));
      if (pathname === '/') body = embedSession(body.toString('utf8'), session);
      response.writeHead(200, { 'Content-Type': asset.type }).end(body);
    } catch { response.writeHead(500).end('Viewer assets are unavailable'); }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Unable to bind local viewer');
  expectedHost = `127.0.0.1:${address.port}`;
  return { server, url: `http://${expectedHost}/` };
}

export function openBrowser(url: string): void {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => { /* Printed URL remains usable if no browser is installed. */ });
  child.unref();
}
