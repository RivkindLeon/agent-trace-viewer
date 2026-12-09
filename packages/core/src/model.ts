export type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
};

export type ParseWarning = {
  kind: 'invalid-json' | 'unknown-record' | 'truncated-line' | 'unpaired-tool-call';
  line: number;
  message: string;
};

export type Step = {
  id: string;
  parentId?: string;
  lane: 'main' | `subagent:${string}`;
  kind: 'user' | 'assistant' | 'thinking' | 'tool' | 'system' | 'compaction' | 'other';
  at: string;
  durationMs?: number;
  text?: string;
  tool?: { name: string; input: unknown; output?: string; isError?: boolean; callId: string };
  usage?: Usage;
  files?: { path: string; op: 'read' | 'edit' | 'create' | 'delete' }[];
  raw: number[];
};

export type Session = {
  source: 'claude-code' | 'codex' | 'openclaw' | 'unknown';
  id: string;
  title?: string;
  cwd?: string;
  gitBranch?: string;
  startedAt: string;
  endedAt: string;
  models: string[];
  steps: Step[];
  usage: Usage;
  cost?: { usd: number; estimated: boolean };
  links: { kind: 'pr'; url: string }[];
  warnings: ParseWarning[];
};
