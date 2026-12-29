import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session, Step } from '@agent-trace-viewer/core';
import { summarizeTools } from '../src/tools.ts';

const at = '2026-01-01T00:00:00Z';
const toolStep = (id: string, name: string, durationMs?: number, isError?: boolean): Step => ({
  id, lane: 'main', kind: 'tool', at, durationMs, raw: [],
  tool: { name, input: {}, callId: id, isError },
});
const session = (steps: Step[]): Session => ({
  source: 'unknown', id: 'synthetic-tools', startedAt: at, endedAt: at, models: [], steps,
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, links: [], warnings: [],
});

test('Tools summary counts explicit failures and computes median over recorded durations only', () => {
  const result = summarizeTools(session([
    toolStep('1', 'Read', 10), toolStep('2', 'Read', 30, true),
    toolStep('3', 'Read', undefined, false), toolStep('4', 'Read', 20),
    toolStep('5', 'Shell', 100, true), toolStep('6', 'Shell', 0),
    toolStep('7', 'Edit', undefined, true),
    { id: '8', lane: 'main', kind: 'assistant', at, raw: [], tool: { name: 'Read', input: {}, callId: '8' } },
  ]));
  assert.deepEqual(result, [
    { name: 'Read', calls: 4, failures: 1, timedCalls: 3, totalDurationMs: 60, medianDurationMs: 20 },
    { name: 'Shell', calls: 2, failures: 1, timedCalls: 2, totalDurationMs: 100, medianDurationMs: 50 },
    { name: 'Edit', calls: 1, failures: 1, timedCalls: 0, totalDurationMs: undefined, medianDurationMs: undefined },
  ]);
});

test('Tools summary ignores invalid durations and sorts equal call counts by tool name', () => {
  assert.deepEqual(summarizeTools(session([
    toolStep('1', 'zeta', -1), toolStep('2', 'alpha', Number.NaN),
    toolStep('3', 'zeta', Number.POSITIVE_INFINITY), toolStep('4', 'alpha', 5),
  ])), [
    { name: 'alpha', calls: 2, failures: 0, timedCalls: 1, totalDurationMs: 5, medianDurationMs: 5 },
    { name: 'zeta', calls: 2, failures: 0, timedCalls: 0, totalDurationMs: undefined, medianDurationMs: undefined },
  ]);
  assert.deepEqual(summarizeTools(session([])), []);
});
