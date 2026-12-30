import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { request } from 'node:http';
import { parseSessionFile, runCli, startViewer } from '../src/index.ts';

test('local viewer serves only built assets and an inert preloaded synthetic session', async () => {
  const session = await parseSessionFile(resolve('fixtures/openclaw-basic/session.jsonl'));
  session.steps[0]!.text = '</script><script>alert(1)</script>';
  const { server, url } = await startViewer(session);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    assert.equal(address.address, '127.0.0.1');
    assert.ok(address.port > 0);
    const response = await fetch(url);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    assert.match(response.headers.get('content-security-policy') ?? '', /connect-src 'none'/);
    assert.match(html, /id="preloaded-session" type="application\/json"/);
    assert.match(html, /\\u003c\/script\\u003e/);
    assert.equal(html.includes('</script><script>alert(1)</script>'), false);
    assert.equal(JSON.parse(html.match(/<script id="preloaded-session" type="application\/json">(.*?)<\/script>/s)![1]!).id,
      session.id);
    for (const [asset, type] of [['app.js', 'text/javascript'], ['demo.js', 'text/javascript'], ['app.css', 'text/css']] as const) {
      const assetResponse = await fetch(new URL(asset, url));
      assert.equal(assetResponse.status, 200);
      assert.match(assetResponse.headers.get('content-type') ?? '', new RegExp(type));
    }
    assert.equal((await fetch(new URL('secret.txt', url))).status, 404);
    assert.equal((await fetch(url, { method: 'POST' })).status, 405);
    const wrongHostStatus = await new Promise<number>((resolveStatus, reject) => {
      const call = request(url, { headers: { Host: 'untrusted.example' } }, reply => {
        reply.resume();
        resolveStatus(reply.statusCode ?? 0);
      });
      call.on('error', reject);
      call.end();
    });
    assert.equal(wrongHostStatus, 403);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('open command validates its file argument before launching a browser', async () => {
  let error = '';
  assert.equal(await runCli(['open'], () => {}, text => { error += text; }), 1);
  assert.match(error, /atv open <session\.jsonl>/);
  error = '';
  assert.equal(await runCli(['open', resolve('fixtures')], () => {}, text => { error += text; }), 1);
  assert.equal(error, 'atv: Expected a session file\n');
});
