import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('CI runs the repository check from a clean Node 26 install on pushes and PRs', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(workflow, /^on:\n  push:\n  pull_request:/m);
  assert.match(workflow, /node-version: ['"]?26['"]?/);
  assert.match(workflow, /- run: npm ci\n\s+- run: npm run check/);
});
