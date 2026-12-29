import assert from 'node:assert/strict';
import { test } from 'node:test';

test('core package entry point loads', async () => {
  const entry = await import('../src/index.ts');
  assert.deepEqual(Object.keys(entry).sort(), [
    'analysisThresholds', 'analyzeSession',
    'detectClaude', 'detectCodex', 'detectOpenClaw', 'detectSource',
    'estimateSessionCost', 'normalizeFailure', 'parseClaude', 'parseCodex', 'parseOpenClaw', 'prices',
    'repeatedCommand', 'sameFailure',
  ]);
});
