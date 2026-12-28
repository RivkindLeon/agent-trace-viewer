import { readFile } from 'node:fs/promises';
import { detectSource, parseClaude, parseCodex, parseOpenClaw } from '@agent-trace-viewer/core';
import type { Session } from '@agent-trace-viewer/core';

const sourceName: Record<Session['source'], string> = {
  'claude-code': 'Claude Code', codex: 'Codex', openclaw: 'OpenClaw', unknown: 'Unknown',
};

/** Read and parse one session file. Unsupported formats are reported without guessing. */
export async function parseSessionFile(path: string): Promise<Session> {
  const jsonl = await readFile(path, 'utf8');
  switch (detectSource(jsonl)) {
    case 'claude-code': return parseClaude(jsonl);
    case 'codex': return parseCodex(jsonl);
    case 'openclaw': return parseOpenClaw(jsonl);
    default: throw new Error('Unsupported session format');
  }
}

function duration(startedAt: string, endedAt: string): string {
  const ms = Date.parse(endedAt) - Date.parse(startedAt);
  if (!Number.isFinite(ms) || ms < 0) return 'unknown';
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours) return `${hours}h ${minutes % 60}m ${seconds % 60}s`;
  if (minutes) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

/** Plain-text overview; cost estimation is added separately in M3.2. */
export function formatOverview(session: Session): string {
  const turns = session.steps.filter(step => step.kind === 'user').length;
  const tools = session.steps.filter(step => step.kind === 'tool');
  const changedPaths = new Set(session.steps.flatMap(step =>
    (step.files ?? []).filter(file => file.op !== 'read').map(file => file.path)));
  const outcome = session.steps.slice().reverse().find(step => step.kind === 'assistant' && step.text)?.text
    ?.replace(/\s+/g, ' ').trim();
  const lines = [
    `Source: ${sourceName[session.source]}`,
    `Session: ${session.id || 'unknown'}`,
    ...(session.title ? [`Title: ${session.title}`] : []),
    `Models: ${session.models.join(', ') || 'unknown'}`,
    `Started: ${session.startedAt || 'unknown'}`,
    `Ended: ${session.endedAt || 'unknown'}`,
    `Duration: ${duration(session.startedAt, session.endedAt)}`,
    `Turns: ${turns}`,
    `Tool calls: ${tools.length}`,
    `Tokens: input ${session.usage.input}, output ${session.usage.output}, cache read ${session.usage.cacheRead}, cache write ${session.usage.cacheWrite}${session.usage.reasoning === undefined ? '' : `, reasoning ${session.usage.reasoning}`}`,
    ...(session.cost ? [`Cost: $${session.cost.usd.toFixed(4)}${session.cost.estimated ? ' (estimated)' : ''}`] : []),
    `Files changed: ${changedPaths.size}`,
    `Tool errors: ${tools.filter(step => step.tool?.isError).length}`,
    `Warnings: ${session.warnings.length}`,
    ...(outcome ? [`Outcome: ${outcome.slice(0, 160)}${outcome.length > 160 ? '…' : ''}`] : []),
    ...session.links.filter(link => link.kind === 'pr').map(link => `PR: ${link.url}`),
  ];
  return lines.join('\n') + '\n';
}

export async function runCli(
  args: string[],
  stdout: (text: string) => void = text => process.stdout.write(text),
  stderr: (text: string) => void = text => process.stderr.write(text),
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    stdout('Usage: atv [--json] <session.jsonl>\n');
    return 0;
  }
  const json = args.includes('--json');
  const paths = args.filter(arg => arg !== '--json');
  if (paths.length !== 1 || paths[0]!.startsWith('-')) {
    stderr('Usage: atv [--json] <session.jsonl>\n');
    return 1;
  }
  try {
    const session = await parseSessionFile(paths[0]!);
    stdout(json ? JSON.stringify(session, null, 2) + '\n' : formatOverview(session));
    return 0;
  } catch (error) {
    stderr(`atv: ${error instanceof Error ? error.message : 'Unable to read session'}\n`);
    return 1;
  }
}
