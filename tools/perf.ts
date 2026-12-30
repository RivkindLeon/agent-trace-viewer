import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { analyzeSession, parseCodex } from '../packages/core/src/index.ts';
import { makePerformanceSession } from './make-fixture.ts';

const jsonl = makePerformanceSession();
const lines = jsonl.trimEnd().split('\n').length;
const bytes = Buffer.byteLength(jsonl);
assert.equal(lines, 20_000);
assert.ok(bytes >= 5 * 1024 * 1024 && bytes < 6 * 1024 * 1024,
  `Expected a 5 MB synthetic session, got ${bytes} bytes`);

const started = performance.now();
const session = await parseCodex(jsonl);
const findings = analyzeSession(session);
const elapsedMs = performance.now() - started;
assert.equal(session.steps.length, 10_000);
assert.equal(session.warnings.length, 0);
assert.deepEqual(findings, []);
console.log(`Parsed and analyzed ${lines} synthetic records (${bytes} bytes) in ${elapsedMs.toFixed(1)} ms`);
assert.ok(elapsedMs < 1_500, `Parse and analysis exceeded 1.5 s: ${elapsedMs.toFixed(1)} ms`);
