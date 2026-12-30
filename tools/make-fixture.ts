import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Every value in this scenario is invented. Keep fixtures reproducible and never
// derive them from a real session, including a redacted real session.
const sessionId = 'synthetic-claude-basic';
const cwd = '/home/demo/project';
const model = 'claude-synthetic-model';
const at = (second: number): string => `2026-01-01T00:00:${String(second).padStart(2, '0')}.000Z`;

type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
};

function envelope(type: 'user' | 'assistant', second: number, uuid: string, parentUuid: string | null) {
  return {
    type,
    uuid,
    parentUuid,
    sessionId,
    timestamp: at(second),
    cwd,
    gitBranch: 'main',
    isSidechain: false,
  };
}

function assistant(
  second: number,
  uuid: string,
  parentUuid: string,
  content: unknown[],
  usage: Usage,
) {
  return {
    ...envelope('assistant', second, uuid, parentUuid),
    message: {
      id: `msg_synthetic_${second}`,
      type: 'message',
      role: 'assistant',
      model,
      content,
      stop_reason: content.some(block =>
        typeof block === 'object' && block !== null && 'type' in block && block.type === 'tool_use',
      ) ? 'tool_use' : 'end_turn',
      usage,
    },
  };
}

function result(second: number, uuid: string, parentUuid: string, callId: string, output: string, isError = false) {
  return {
    ...envelope('user', second, uuid, parentUuid),
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: callId, content: output, is_error: isError }],
    },
  };
}

export function makeClaudeBasicFixture(): { sessionJsonl: string; expectedJson: string } {
  const records = [
    {
      ...envelope('user', 0, 'event-1', null),
      message: { role: 'user', content: 'Inspect the demo project and run its tests.' },
    },
    assistant(1, 'event-2', 'event-1', [
      { type: 'thinking', thinking: 'I should inspect the project before running tests.' },
      { type: 'tool_use', id: 'toolu_synthetic_1', name: 'Read', input: { file_path: `${cwd}/package.json` } },
    ], { input_tokens: 120, output_tokens: 30, cache_creation_input_tokens: 50, cache_read_input_tokens: 0 }),
    result(2, 'event-3', 'event-2', 'toolu_synthetic_1', '{"scripts":{"test":"node --test"}}'),
    assistant(3, 'event-4', 'event-3', [
      { type: 'tool_use', id: 'toolu_synthetic_2', name: 'Bash', input: { command: 'ls src' } },
    ], { input_tokens: 80, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 40 }),
    result(4, 'event-5', 'event-4', 'toolu_synthetic_2', 'index.ts'),
    assistant(5, 'event-6', 'event-5', [
      { type: 'tool_use', id: 'toolu_synthetic_3', name: 'Bash', input: { command: 'npm test' } },
    ], { input_tokens: 90, output_tokens: 25, cache_creation_input_tokens: 0, cache_read_input_tokens: 60 }),
    result(6, 'event-7', 'event-6', 'toolu_synthetic_3', '1 test passed'),
    assistant(7, 'event-8', 'event-7', [
      { type: 'text', text: 'The demo project has one source file, and its test passed.' },
    ], { input_tokens: 70, output_tokens: 35, cache_creation_input_tokens: 0, cache_read_input_tokens: 80 }),
  ];

  const expected = {
    overview: {
      source: 'claude-code',
      id: sessionId,
      startedAt: at(0),
      endedAt: at(7),
      durationMs: 7000,
      models: [model],
      turns: 1,
      toolCalls: 3,
      usage: { input: 360, output: 110, cacheRead: 180, cacheWrite: 50 },
    },
    stepKinds: ['user', 'thinking', 'tool', 'tool', 'tool', 'assistant'],
    findings: [],
  };

  return {
    sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n`,
  };
}

export function makeClaudeSubagentFixture(): { sessionJsonl: string; expectedJson: string } {
  const subagent = { isSidechain: true, agentId: 'synthetic-researcher' };
  const records = [
    { ...envelope('user', 0, 'sub-event-1', null),
      message: { role: 'user', content: 'Inspect the synthetic project.' } },
    { type: 'custom-title', sessionId, timestamp: at(1), customTitle: 'First title' },
    { type: 'pr-link', sessionId, timestamp: at(1), prUrl: 'https://github.com/example/demo/pull/12' },
    { ...assistant(2, 'sub-event-2', 'sub-event-1', [
      { type: 'tool_use', id: 'toolu_subagent_1', name: 'Read', input: { file_path: `${cwd}/src/index.ts` } },
    ], { input_tokens: 40, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 5 }),
      ...subagent },
    { ...result(3, 'sub-event-3', 'sub-event-2', 'toolu_subagent_1', 'export const answer = 42;'),
      ...subagent },
    { ...assistant(4, 'sub-event-4', 'sub-event-3', [
      { type: 'text', text: 'The synthetic project exports an answer.' },
    ], { input_tokens: 30, output_tokens: 12, cache_creation_input_tokens: 0, cache_read_input_tokens: 10 }),
      ...subagent },
    { type: 'cost-state', sessionId, timestamp: at(5), totalCostUSD: 0.1, hasUnknownModelCost: false },
    { type: 'custom-title', sessionId, timestamp: at(6), customTitle: 'Example session' },
    { type: 'pr-link', sessionId, timestamp: at(6), prUrl: 'https://github.com/example/demo/pull/12' },
    { type: 'cost-state', sessionId, timestamp: at(7), totalCostUSD: 0.25, hasUnknownModelCost: true },
  ];
  const expected = {
    overview: {
      source: 'claude-code', id: sessionId, title: 'Example session',
      startedAt: at(0), endedAt: at(7), durationMs: 7000,
      models: [model], turns: 1, toolCalls: 1,
      usage: { input: 70, output: 22, cacheRead: 15, cacheWrite: 0 },
      cost: { usd: 0.25, estimated: true },
      links: [{ kind: 'pr', url: 'https://github.com/example/demo/pull/12' }],
    },
    stepKinds: ['user', 'tool', 'assistant'],
    lanes: ['main', 'subagent:synthetic-researcher', 'subagent:synthetic-researcher'],
    findings: [],
  };
  return {
    sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n`,
  };
}

export function makeClaudeFilesFixture(): { sessionJsonl: string; expectedJson: string } {
  const existing = `${cwd}/src/index.ts`;
  const created = `${cwd}/src/new.ts`;
  const unknown = `${cwd}/src/unknown.ts`;
  const calls = [
    { name: 'Read', path: existing, output: 'export const value = 1;' },
    { name: 'Edit', path: existing, output: 'Updated file.' },
    { name: 'MultiEdit', path: existing, output: 'Applied two edits.' },
    { name: 'Write', path: existing, output: 'Wrote file.' },
    { name: 'Read', path: created, output: 'File does not exist.', isError: true },
    { name: 'Write', path: created, output: 'Created file.' },
    { name: 'Write', path: created, output: 'Rewrote file.' },
    { name: 'Write', path: unknown, output: 'Wrote file.' },
    { name: 'Edit', path: existing, output: 'Edit failed.', isError: true },
    { name: 'Read', path: unknown, output: 'Permission denied.', isError: true },
    { name: 'Write', path: `${cwd}/src/another.ts`, output: 'Write failed.', isError: true },
  ];
  const zeroUsage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const records = [
    { ...envelope('user', 0, 'files-prompt', null),
      message: { role: 'user', content: 'Inspect and update synthetic project files.' } },
    ...calls.flatMap((call, index) => {
      const callId = `toolu_files_${index + 1}`;
      const callUuid = `files-call-${index + 1}`;
      return [
        assistant(index * 2 + 1, callUuid, 'files-prompt', [
          { type: 'tool_use', id: callId, name: call.name, input: { file_path: call.path } },
        ], zeroUsage),
        result(index * 2 + 2, `files-result-${index + 1}`, callUuid,
          callId, call.output, call.isError),
      ];
    }),
    assistant(23, 'files-answer', 'files-prompt', [
      { type: 'text', text: 'The synthetic file operations are complete.' },
    ], zeroUsage),
  ];
  const expected = {
    overview: {
      source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: at(23),
      durationMs: 23000, models: [model], turns: 1, toolCalls: calls.length,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    },
    stepKinds: ['user', ...calls.map(() => 'tool'), 'assistant'],
    files: [
      [{ path: existing, op: 'read' }],
      [{ path: existing, op: 'edit' }],
      [{ path: existing, op: 'edit' }],
      [{ path: existing, op: 'edit' }],
      [],
      [{ path: created, op: 'create' }],
      [{ path: created, op: 'edit' }],
      [], [], [], [],
    ],
    findings: [],
  };
  return {
    sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n`,
  };
}

export function makeClaudeBrokenFixture(): { sessionJsonl: string; expectedJson: string } {
  const records = [
    JSON.stringify({ ...envelope('user', 0, 'broken-prompt', null),
      message: { role: 'user', content: 'Inspect the synthetic project.' } }),
    '{"type":"assistant", broken}',
    JSON.stringify({ type: 'synthetic-extension', sessionId, timestamp: at(2),
      note: 'An invented future record type.' }),
    JSON.stringify(assistant(3, 'broken-call', 'broken-prompt', [
      { type: 'tool_use', id: 'toolu_broken_1', name: 'Bash', input: { command: 'npm test' } },
    ], { input_tokens: 10, output_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 })),
  ];
  const expected = {
    overview: {
      source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: at(3),
      durationMs: 3000, models: [model], turns: 1, toolCalls: 1,
      usage: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 },
    },
    stepKinds: ['user', 'other', 'tool'],
    warnings: [
      { kind: 'invalid-json', line: 2 },
      { kind: 'unknown-record', line: 3 },
      { kind: 'unpaired-tool-call', line: 4 },
      { kind: 'truncated-line', line: 5 },
    ],
    findings: [],
  };
  return {
    sessionJsonl: `${records.join('\n')}\n{"type":"assistant"`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n`,
  };
}

export function makeStuckRepeatFixture(): { sessionJsonl: string; expectedJson: string } {
  const zeroUsage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const records = [
    { ...envelope('user', 0, 'repeat-prompt', null),
      message: { role: 'user', content: 'Run the invented project tests.' } },
    ...[1, 2, 3].flatMap(index => [
      assistant(index * 2 - 1, `repeat-call-${index}`, 'repeat-prompt', [
        { type: 'tool_use', id: `toolu_repeat_${index}`, name: 'Bash', input: { command: 'npm test' } },
      ], zeroUsage),
      result(index * 2, `repeat-result-${index}`, `repeat-call-${index}`, `toolu_repeat_${index}`, 'Test passed.'),
    ]),
    assistant(7, 'repeat-answer', 'repeat-prompt', [{ type: 'text', text: 'Tests passed.' }], zeroUsage),
  ];
  const expected = {
    overview: { source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: at(7),
      durationMs: 7000, models: [model], turns: 1, toolCalls: 3,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    stepKinds: ['user', 'tool', 'tool', 'tool', 'assistant'],
    findings: [{ kind: 'repeated-command',
      stepIds: ['repeat-call-1:0', 'repeat-call-2:0', 'repeat-call-3:0'], summary: 'Bash repeated 3 times' }],
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeStuckSameFailureFixture(): { sessionJsonl: string; expectedJson: string } {
  const zeroUsage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const records = [
    { ...envelope('user', 0, 'failure-prompt', null),
      message: { role: 'user', content: 'Try the invented project tests.' } },
    ...[1, 2].flatMap(index => [
      assistant(index * 2 - 1, `failure-call-${index}`, 'failure-prompt', [
        { type: 'tool_use', id: `toolu_failure_${index}`, name: 'Bash',
          input: { command: `npm test -- src/example-${index}.ts` } },
      ], zeroUsage),
      result(index * 2, `failure-result-${index}`, `failure-call-${index}`, `toolu_failure_${index}`,
        `Test failed at /home/demo/project/src/example-${index}.ts line ${10 + index} hash ${index === 1 ? 'abc1234' : 'def5678'}`, true),
    ]),
    assistant(5, 'failure-answer', 'failure-prompt', [{ type: 'text', text: 'The tests still fail.' }], zeroUsage),
  ];
  const expected = {
    overview: { source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: at(5),
      durationMs: 5000, models: [model], turns: 1, toolCalls: 2,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    stepKinds: ['user', 'tool', 'tool', 'assistant'],
    findings: [{ kind: 'same-failure',
      stepIds: ['failure-call-1:0', 'failure-call-2:0'], summary: 'Bash failed 2 times with the same error' }],
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeStuckEditRevertFixture(): { sessionJsonl: string; expectedJson: string } {
  const zeroUsage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const path = `${cwd}/src/example.ts`;
  const records = [
    { ...envelope('user', 0, 'revert-prompt', null),
      message: { role: 'user', content: 'Try a change, then restore the invented text.' } },
    assistant(1, 'revert-call-1', 'revert-prompt', [
      { type: 'tool_use', id: 'toolu_revert_1', name: 'Edit',
        input: { file_path: path, old_string: 'const answer = 1;', new_string: 'const answer = 2;' } },
    ], zeroUsage),
    result(2, 'revert-result-1', 'revert-call-1', 'toolu_revert_1', 'Updated file.'),
    assistant(3, 'revert-call-2', 'revert-result-1', [
      { type: 'tool_use', id: 'toolu_revert_2', name: 'Edit',
        input: { file_path: path, old_string: 'const answer = 2;', new_string: 'const answer = 1;' } },
    ], zeroUsage),
    result(4, 'revert-result-2', 'revert-call-2', 'toolu_revert_2', 'Updated file.'),
  ];
  const expected = {
    overview: { source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: at(4),
      durationMs: 4000, models: [model], turns: 1, toolCalls: 2,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    stepKinds: ['user', 'tool', 'tool'],
    findings: [{ kind: 'edit-revert', stepIds: ['revert-call-1:0', 'revert-call-2:0'],
      summary: 'An earlier edit was reverted' }],
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeStuckLongGapFixture(): { sessionJsonl: string; expectedJson: string } {
  const zeroUsage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const later = '2026-01-01T00:07:03.000Z';
  const records = [
    { ...envelope('user', 0, 'gap-prompt', null),
      message: { role: 'user', content: 'Inspect the invented project.' } },
    assistant(1, 'gap-call', 'gap-prompt', [
      { type: 'tool_use', id: 'toolu_gap_1', name: 'Bash', input: { command: 'ls src' } },
    ], zeroUsage),
    result(2, 'gap-result', 'gap-call', 'toolu_gap_1', 'example.ts'),
    { ...assistant(3, 'gap-answer', 'gap-result', [
      { type: 'text', text: 'The invented project contains one file.' },
    ], zeroUsage), timestamp: later },
  ];
  const expected = {
    overview: { source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: later,
      durationMs: 423000, displayDuration: '7m 3s', models: [model], turns: 1, toolCalls: 1,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    stepKinds: ['user', 'tool', 'assistant'],
    findings: [{ kind: 'long-gap', stepIds: ['gap-call:0', 'gap-answer:0'],
      summary: 'No recorded step for 7 minutes' }],
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeStuckContextPressureFixture(): { sessionJsonl: string; expectedJson: string } {
  const response = assistant(1, 'pressure-answer', 'pressure-prompt', [
    { type: 'text', text: 'The invented request is nearly full.' },
  ], { input_tokens: 150_000, output_tokens: 100, cache_creation_input_tokens: 5_000,
    cache_read_input_tokens: 5_001 });
  response.message.model = 'claude-sonnet-4-5-20250929';
  const records = [
    { ...envelope('user', 0, 'pressure-prompt', null),
      message: { role: 'user', content: 'Check the invented large context.' } },
    response,
  ];
  const expected = {
    overview: { source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: at(1),
      durationMs: 1000, models: ['claude-sonnet-4-5-20250929'], turns: 1, toolCalls: 0,
      usage: { input: 150_000, output: 100, cacheRead: 5_001, cacheWrite: 5_000 } },
    stepKinds: ['user', 'assistant'],
    findings: [{ kind: 'context-pressure', stepIds: ['pressure-answer:0'],
      summary: 'Request context exceeded 80% of the model window' }],
  };
  return { sessionJsonl: `${records.map(item => JSON.stringify(item)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeRedactionFixture(): { sessionJsonl: string; expectedJson: string } {
  const planted = [
    'These are invented markers, not usable credentials:',
    'sk-FAKE123 ghp_FAKE123 github_pat_FAKE123 glpat-FAKE123 xoxb-FAKE123 AKIAFAKE123 AIzaFAKE123',
    'API_TOKEN=pretendvalue',
    'demo@example.test /Users/demo/project /home/demo/private',
    '-----BEGIN RSA PRIVATE KEY-----',
    'FAKE-KEY-MATERIAL',
    '-----END RSA PRIVATE KEY-----',
  ].join('\n');
  const records = [
    { ...envelope('user', 0, 'redaction-prompt', null),
      message: { role: 'user', content: planted } },
    assistant(1, 'redaction-answer', 'redaction-prompt', [
      { type: 'text', text: 'All markers in this synthetic session are invented.' },
    ], { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }),
  ];
  const expected = {
    overview: { source: 'claude-code', id: sessionId, startedAt: at(0), endedAt: at(1),
      durationMs: 1000, models: [model], turns: 1, toolCalls: 0,
      usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 } },
    stepKinds: ['user', 'assistant'], findings: [],
    redactionReport: { counts: { privateKey: 1, secretAssignment: 1, secretField: 0,
      credentialPrefix: 7, email: 1, homePath: 3 } },
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

/** Large invented Codex rollout for performance checks; it is never written to the repository. */
export function makePerformanceSession(): string {
  const records: string[] = [];
  const timestamp = (index: number) => new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString();
  const add = (type: string, index: number, payload: unknown) =>
    records.push(JSON.stringify({ type, payload, timestamp: timestamp(index) }));
  const padding = 'synthetic-result-'.repeat(4);
  add('session_meta', 0, { id: 'synthetic-performance', timestamp: timestamp(0), cwd: '/home/demo/project' });
  add('turn_context', 1, { model: 'codex-synthetic-model' });
  add('response_item', 2, { type: 'message', role: 'user',
    content: [{ type: 'input_text', text: 'Run invented performance checks.' }] });
  for (let index = 0; index < 9_998; index++) {
    const callId = `perf-${index}`;
    add('response_item', 3 + index * 2, { type: 'function_call', name: 'shell_command', call_id: callId,
      arguments: JSON.stringify({ command: `npm test -- unit-${index}`, note: padding }) });
    add('response_item', 4 + index * 2, { type: 'function_call_output', call_id: callId,
      output: JSON.stringify({ success: true, stdout: `Invented result ${index}: ${padding}` }) });
  }
  add('response_item', 19_999, { type: 'message', role: 'assistant',
    content: [{ type: 'output_text', text: 'All invented performance checks completed.' }] });
  return `${records.join('\n')}\n`;
}

export function writeClaudeBasicFixture(root = resolve('fixtures')): void {
  const directory = resolve(root, 'claude-basic');
  const { sessionJsonl, expectedJson } = makeClaudeBasicFixture();
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'session.jsonl'), sessionJsonl);
  writeFileSync(resolve(directory, 'expected.json'), expectedJson);
}

export function writeClaudeSubagentFixture(root = resolve('fixtures')): void {
  const directory = resolve(root, 'claude-subagent');
  const { sessionJsonl, expectedJson } = makeClaudeSubagentFixture();
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'session.jsonl'), sessionJsonl);
  writeFileSync(resolve(directory, 'expected.json'), expectedJson);
}

export function writeClaudeFilesFixture(root = resolve('fixtures')): void {
  const directory = resolve(root, 'claude-files');
  const { sessionJsonl, expectedJson } = makeClaudeFilesFixture();
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'session.jsonl'), sessionJsonl);
  writeFileSync(resolve(directory, 'expected.json'), expectedJson);
}

export function writeClaudeBrokenFixture(root = resolve('fixtures')): void {
  const directory = resolve(root, 'claude-broken');
  const { sessionJsonl, expectedJson } = makeClaudeBrokenFixture();
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'session.jsonl'), sessionJsonl);
  writeFileSync(resolve(directory, 'expected.json'), expectedJson);
}

export function writeStuckFixtures(root = resolve('fixtures')): void {
  for (const [name, fixture] of [
    ['stuck-repeat', makeStuckRepeatFixture()], ['stuck-same-failure', makeStuckSameFailureFixture()],
    ['stuck-edit-revert', makeStuckEditRevertFixture()], ['stuck-long-gap', makeStuckLongGapFixture()],
    ['stuck-context-pressure', makeStuckContextPressureFixture()],
  ] as const) {
    const directory = resolve(root, name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(resolve(directory, 'session.jsonl'), fixture.sessionJsonl);
    writeFileSync(resolve(directory, 'expected.json'), fixture.expectedJson);
  }
}

export function writeRedactionFixture(root = resolve('fixtures')): void {
  const directory = resolve(root, 'redaction');
  const fixture = makeRedactionFixture();
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'session.jsonl'), fixture.sessionJsonl);
  writeFileSync(resolve(directory, 'expected.json'), fixture.expectedJson);
}

function codexRecord(type: string, second: number, payload: unknown) {
  return { type, payload, timestamp: at(second) };
}

export function makeCodexBasicFixture(): { sessionJsonl: string; expectedJson: string } {
  const records = [
    codexRecord('session_meta', 0, { id: 'synthetic-codex-basic', timestamp: at(0), cwd }),
    codexRecord('turn_context', 0, { model: 'codex-synthetic-model' }),
    codexRecord('response_item', 1, { type: 'message', role: 'user', content: [
      { type: 'input_text', text: 'Inspect the invented project.' }, { type: 'input_image', image_url: 'synthetic-image' },
    ] }),
    codexRecord('response_item', 2, { type: 'reasoning', summary: [{ text: 'Inspect the source.' }],
      content: [{ text: 'Fallback text that must not appear.' }], encrypted_content: 'synthetic-ciphertext' }),
    codexRecord('response_item', 3, { type: 'function_call', name: 'shell_command', call_id: 'call-basic-1',
      arguments: '{"command":"ls src"}' }),
    codexRecord('response_item', 4, { type: 'function_call_output', call_id: 'call-basic-1', output: 'index.ts' }),
    codexRecord('event_msg', 4, { type: 'token_count', info: {
      total_token_usage: { input_tokens: 100, output_tokens: 20, cached_input_tokens: 40, reasoning_output_tokens: 8 },
      last_token_usage: { input_tokens: 100, output_tokens: 20, cached_input_tokens: 40, reasoning_output_tokens: 8 },
    } }),
    codexRecord('event_msg', 4, { type: 'token_count', info: {
      total_token_usage: { input_tokens: 100, output_tokens: 20, cached_input_tokens: 40, reasoning_output_tokens: 8 },
      last_token_usage: { input_tokens: 100, output_tokens: 20, cached_input_tokens: 40, reasoning_output_tokens: 8 },
    } }),
    codexRecord('response_item', 5, { type: 'custom_tool_call', name: 'synthetic_lookup', call_id: 'call-basic-2',
      input: { key: 'demo' } }),
    codexRecord('response_item', 6, { type: 'custom_tool_call_output', call_id: 'call-basic-2', output: '{"success":true}' }),
    codexRecord('response_item', 7, { type: 'web_search_call', action: { query: 'invented example' }, status: 'completed' }),
    codexRecord('response_item', 8, { type: 'message', role: 'assistant', content: [
      { type: 'output_text', text: 'The project has one file.' },
      { type: 'output_text', text: 'It is synthetic.' },
    ] }),
    codexRecord('event_msg', 8, { type: 'agent_message', message: 'The project has one file. It is synthetic.' }),
    codexRecord('event_msg', 9, { type: 'token_count', info: {
      total_token_usage: { input_tokens: 180, output_tokens: 45, cached_input_tokens: 70, cache_write_input_tokens: 5,
        reasoning_output_tokens: 12 },
      last_token_usage: { input_tokens: 80, output_tokens: 25, cached_input_tokens: 30, cache_write_input_tokens: 5,
        reasoning_output_tokens: 4 },
    } }),
  ];
  const expected = {
    overview: { source: 'codex', id: 'synthetic-codex-basic', startedAt: at(0), endedAt: at(9),
      durationMs: 9000, models: ['codex-synthetic-model'], turns: 1, toolCalls: 3,
      usage: { input: 180, output: 45, cacheRead: 70, cacheWrite: 5, reasoning: 12 } },
    stepKinds: ['user', 'thinking', 'tool', 'tool', 'tool', 'assistant'],
    findings: [],
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeCodexAbortedFixture(): { sessionJsonl: string; expectedJson: string } {
  const records = [
    codexRecord('session_meta', 0, { id: 'synthetic-codex-aborted', timestamp: at(0), cwd }),
    codexRecord('turn_context', 1, { model: 'codex-synthetic-model' }),
    codexRecord('response_item', 2, { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Try the task.' }] }),
    codexRecord('response_item', 3, { type: 'reasoning', summary: [], content: [{ text: 'Try a command.' }] }),
    codexRecord('response_item', 4, { type: 'function_call', name: 'shell_command', call_id: 'call-abort-1',
      arguments: 'not valid json' }),
    codexRecord('response_item', 5, { type: 'web_search_call', action: { query: 'invented query' }, status: 'failed' }),
    codexRecord('event_msg', 6, { type: 'turn_aborted' }),
    codexRecord('event_msg', 7, { type: 'token_count', info: {
      total_token_usage: { input_tokens: 10, output_tokens: 3 },
      last_token_usage: { input_tokens: 10, output_tokens: 3 },
    } }),
  ];
  const expected = {
    overview: { source: 'codex', id: 'synthetic-codex-aborted', startedAt: at(0), endedAt: at(7),
      durationMs: 7000, models: ['codex-synthetic-model'], turns: 1, toolCalls: 2,
      usage: { input: 10, output: 3, cacheRead: 0, cacheWrite: 0 } },
    stepKinds: ['user', 'thinking', 'tool', 'tool'],
    warnings: [{ kind: 'unpaired-tool-call', line: 5 }, { kind: 'unpaired-tool-call', line: 6 }],
    findings: [],
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeCodexPatchFixture(): { sessionJsonl: string; expectedJson: string } {
  const patch = `*** Begin Patch\n*** Update File: src/existing.ts\n@@\n-old\n+new\n*** Add File: src/new.ts\n+export const answer = 42;\n*** Delete File: src/old.ts\n*** End Patch`;
  const records = [
    codexRecord('session_meta', 0, { id: 'synthetic-codex-patch', timestamp: at(0), cwd }),
    codexRecord('turn_context', 0, { model: 'codex-synthetic-model' }),
    codexRecord('response_item', 1, { type: 'message', role: 'user',
      content: [{ type: 'input_text', text: 'Change the invented files.' }] }),
    codexRecord('response_item', 2, { type: 'function_call', name: 'apply_patch', call_id: 'patch-1',
      arguments: JSON.stringify({ patch }) }),
    codexRecord('response_item', 3, { type: 'function_call_output', call_id: 'patch-1',
      output: 'Success. Updated the following files:\nM src/existing.ts\nA src/new.ts\nD src/old.ts' }),
    codexRecord('response_item', 4, { type: 'custom_tool_call', name: 'apply_patch', call_id: 'patch-2',
      input: '*** Begin Patch\n*** Update File: src/new.ts\n@@\n-old\n+new\n*** End Patch' }),
    codexRecord('response_item', 5, { type: 'custom_tool_call_output', call_id: 'patch-2',
      output: 'Success. Updated the following files:\nM src/new.ts' }),
    codexRecord('response_item', 6, { type: 'function_call', name: 'apply_patch', call_id: 'patch-failed',
      arguments: JSON.stringify({ patch: '*** Begin Patch\n*** Delete File: src/keep.ts\n*** End Patch' }) }),
    codexRecord('response_item', 7, { type: 'function_call_output', call_id: 'patch-failed',
      output: '{"success":false}' }),
    codexRecord('response_item', 8, { type: 'message', role: 'assistant',
      content: [{ type: 'output_text', text: 'The synthetic patch is complete.' }] }),
  ];
  const expected = {
    overview: { source: 'codex', id: 'synthetic-codex-patch', startedAt: at(0), endedAt: at(8),
      durationMs: 8000, models: ['codex-synthetic-model'], turns: 1, toolCalls: 3,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    stepKinds: ['user', 'tool', 'tool', 'tool', 'assistant'],
    files: [
      [{ path: 'src/existing.ts', op: 'edit' }, { path: 'src/new.ts', op: 'create' },
        { path: 'src/old.ts', op: 'delete' }],
      [{ path: 'src/new.ts', op: 'edit' }],
      [],
    ],
    findings: [],
  };
  return { sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n` };
}

export function makeOpenClawBasicFixture(): { sessionJsonl: string; expectedJson: string } {
  const sessionId = 'synthetic-openclaw-basic';
  const parentSession = 'synthetic-openclaw-parent';
  const cwd = '/home/demo/project';
  const model = 'openclaw-synthetic-model';
  const entry = (type: string, second: number, id: string, parentId: string | null, fields: Record<string, unknown> = {}) => ({
    type, id, parentId, timestamp: at(second), ...fields,
  });
  const records = [
    { type: 'session', version: 1, id: sessionId, timestamp: at(0), cwd, parentSession },
    entry('session_info', 1, 'oc-info', null, { name: 'Synthetic child session' }),
    entry('model_change', 1, 'oc-model', 'oc-info', { provider: 'openai', modelId: model }),
    entry('message', 2, 'oc-user', 'oc-model', {
      message: { role: 'user', content: 'Inspect the invented project.', timestamp: Date.parse(at(2)) },
    }),
    entry('message', 3, 'oc-assistant-tool', 'oc-user', {
      message: {
        role: 'assistant', provider: 'openai', model, api: 'openai-responses',
        content: [
          { type: 'thinking', thinking: 'Check the synthetic source first.' },
          { type: 'toolCall', id: 'call-openclaw-1', name: 'read', arguments: { path: 'src/index.ts' } },
        ],
        usage: { input: 80, output: 20, cacheRead: 15, cacheWrite: 0, totalTokens: 100,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: 'toolUse', timestamp: Date.parse(at(3)),
      },
    }),
    entry('message', 4, 'oc-tool-result', 'oc-assistant-tool', {
      message: { role: 'toolResult', toolCallId: 'call-openclaw-1', toolName: 'read',
        content: [{ type: 'text', text: 'export const answer = 42;' }], isError: false, timestamp: Date.parse(at(4)) },
    }),
    entry('message', 5, 'oc-assistant-final', 'oc-tool-result', {
      message: {
        role: 'assistant', provider: 'openai', model, api: 'openai-responses',
        content: [{ type: 'text', text: 'The synthetic project exports an answer.' }],
        usage: { input: 40, output: 10, cacheRead: 10, cacheWrite: 5, totalTokens: 50,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: 'stop', timestamp: Date.parse(at(5)),
      },
    }),
    entry('compaction', 6, 'oc-compaction', 'oc-assistant-final', {
      summary: 'Synthetic compacted summary.', firstKeptEntryId: 'oc-assistant-final', tokensBefore: 500,
    }),
  ];
  const expected = {
    overview: {
      source: 'openclaw', id: sessionId, title: 'Synthetic child session', cwd,
      startedAt: at(0), endedAt: at(6), durationMs: 6000, models: [model], turns: 1, toolCalls: 1,
      usage: { input: 120, output: 30, cacheRead: 25, cacheWrite: 5 },
    },
    stepKinds: ['user', 'thinking', 'tool', 'assistant', 'compaction'],
    lanes: Array(5).fill(`subagent:${parentSession}`),
    files: [[], [], [], [], []],
    findings: [],
  };
  return {
    sessionJsonl: `${records.map(record => JSON.stringify(record)).join('\n')}\n`,
    expectedJson: `${JSON.stringify(expected, null, 2)}\n`,
  };
}

export function writeCodexFixtures(root = resolve('fixtures')): void {
  for (const [name, fixture] of [
    ['codex-basic', makeCodexBasicFixture()], ['codex-aborted', makeCodexAbortedFixture()],
    ['codex-patch', makeCodexPatchFixture()],
  ] as const) {
    const directory = resolve(root, name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(resolve(directory, 'session.jsonl'), fixture.sessionJsonl);
    writeFileSync(resolve(directory, 'expected.json'), fixture.expectedJson);
  }
}

export function writeOpenClawFixtures(root = resolve('fixtures')): void {
  const directory = resolve(root, 'openclaw-basic');
  const fixture = makeOpenClawBasicFixture();
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, 'session.jsonl'), fixture.sessionJsonl);
  writeFileSync(resolve(directory, 'expected.json'), fixture.expectedJson);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeClaudeBasicFixture();
  writeClaudeSubagentFixture();
  writeClaudeFilesFixture();
  writeClaudeBrokenFixture();
  writeStuckFixtures();
  writeRedactionFixture();
  writeCodexFixtures();
  writeOpenClawFixtures();
}
