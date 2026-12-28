import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeClaudeFilesFixture } from '../../../tools/make-fixture.ts';
import { parseClaude } from '../../core/src/index.ts';
import { summarizeFiles } from '../src/files.ts';

test('Files view groups synthetic read/edit/create evidence and links every touch to its step', async () => {
  const session = await parseClaude(makeClaudeFilesFixture().sessionJsonl);
  const files = summarizeFiles(session);
  assert.ok(files.length > 0);
  assert.deepEqual(files.map(file => file.path), files.map(file => file.path).sort());
  for (const file of files) {
    assert.ok(file.touches.length > 0);
    assert.equal(file.touches.length, Object.values(file.counts).reduce((sum, count) => sum + count, 0));
    for (const touch of file.touches) {
      assert.equal(session.steps[touch.stepIndex]?.id, touch.stepId);
      assert.ok(session.steps[touch.stepIndex]?.files?.some(entry => entry.path === file.path && entry.op === touch.op));
    }
  }
  assert.ok(files.some(file => file.counts.read > 0));
  assert.ok(files.some(file => file.counts.edit > 0));
  assert.ok(files.some(file => file.counts.create > 0));
  assert.deepEqual(files.find(file => file.path.endsWith('/index.ts'))?.counts,
    { read: 1, edit: 3, create: 0, delete: 0 });
  assert.deepEqual(files.find(file => file.path.endsWith('/new.ts'))?.counts,
    { read: 0, edit: 1, create: 1, delete: 0 });
});
