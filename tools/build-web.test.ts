import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

test('web build is self-contained with one HTML, JS, CSS and an embedded parser worker', () => {
  assert.deepEqual(readdirSync('dist').sort(), ['app.css', 'app.js', 'index.html']);
  const html = readFileSync('dist/index.html', 'utf8');
  const js = readFileSync('dist/app.js', 'utf8');
  const css = readFileSync('dist/app.css', 'utf8');
  assert.match(html, /src="\.\/app\.js"/);
  assert.match(html, /href="\.\/app\.css"/);
  assert.match(js, /new Worker\(/);
  assert.match(js, /application\/json/);
  assert.match(js, /Unsupported session format/);
  assert.match(css, /dropzone/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('production viewer bundle has no network request APIs', () => {
  const js = readFileSync('dist/app.js', 'utf8');
  for (const api of [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/]) {
    assert.doesNotMatch(js, api);
  }
});
