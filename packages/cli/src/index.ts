import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { analyzeSession, detectSource, parseClaude, parseCodex, parseOpenClaw, redactSession } from '@agent-trace-viewer/core';
import type { RedactionReport, Session } from '@agent-trace-viewer/core';
import { openBrowser, startViewer } from './server.ts';
import { renderExportHtml } from './export.ts';

export { embedSession, startViewer } from './server.ts';
export { renderExportHtml } from './export.ts';

const usage = 'Usage: atv [--json] <session.jsonl|directory>\n       atv open <session.jsonl>\n       atv export <session.jsonl> -o <out.html> [--no-redact --confirm-unredacted]\n';

function exportOptions(args: string[]): { input: string; output: string; unredacted: boolean; confirmed: boolean } | undefined {
  let input = '';
  let output = '';
  let unredacted = false;
  let confirmed = false;
  for (let index = 1; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === '-o' || arg === '--output') {
      if (output || !args[index + 1] || args[index + 1]!.startsWith('-')) return undefined;
      output = args[++index]!;
    } else if (arg === '--no-redact') {
      if (unredacted) return undefined;
      unredacted = true;
    } else if (arg === '--confirm-unredacted') {
      if (confirmed) return undefined;
      confirmed = true;
    } else if (!arg.startsWith('-') && !input) input = arg;
    else return undefined;
  }
  return input && output && (!confirmed || unredacted) ? { input, output, unredacted, confirmed } : undefined;
}

function formatRedactionReport(report: RedactionReport): string {
  return `Redactions: ${Object.entries(report.counts).map(([pattern, count]) => `${pattern}=${count}`).join(', ')}\n`;
}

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

function displayCost(session: Session): string {
  return session.cost ? `${session.cost.estimated ? '~' : ''}$${session.cost.usd.toFixed(4)}` : '-';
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
    ...(session.cost ? [`Cost: ${displayCost(session)}`] : []),
    `Files changed: ${changedPaths.size}`,
    `Tool errors: ${tools.filter(step => step.tool?.isError).length}`,
    `Warnings: ${session.warnings.length}`,
    ...(outcome ? [`Outcome: ${outcome.slice(0, 160)}${outcome.length > 160 ? '…' : ''}`] : []),
    ...session.links.filter(link => link.kind === 'pr').map(link => `PR: ${link.url}`),
  ];
  return lines.join('\n') + '\n';
}

/** Parse direct JSONL files only; one unsupported or unreadable file does not hide other sessions. */
export async function listSessionDirectory(path: string): Promise<{ sessions: Session[]; skipped: number }> {
  const entries = (await readdir(path, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
    .sort((a, b) => a.name.localeCompare(b.name));
  const sessions: Session[] = [];
  let skipped = 0;
  for (const entry of entries) {
    try { sessions.push(await parseSessionFile(join(path, entry.name))); }
    catch (error) {
      if (error instanceof Error &&
          (error.message === 'Unsupported session format' || 'code' in error)) skipped++;
      else throw error;
    }
  }
  return { sessions, skipped };
}

/** Compact, deterministic directory table, newest session first. Tokens show normalized input/output counters. */
export function formatDirectoryTable(sessions: Session[]): string {
  if (!sessions.length) return 'No supported session files found.\n';
  const header = ['Date (UTC)', 'Source', 'Duration', 'Tokens in/out', 'Cost', 'Title'];
  const widths = [16, 11, 10, 15, 11];
  const row = (cells: string[]): string => cells.map((cell, index) =>
    index < widths.length ? cell.padEnd(widths[index]!) : cell).join('  ').trimEnd();
  const sorted = [...sessions].sort((a, b) => {
    const time = (value: string): number => Number.isFinite(Date.parse(value)) ? Date.parse(value) : -Infinity;
    return time(b.startedAt) - time(a.startedAt) || a.id.localeCompare(b.id);
  });
  const lines = sorted.map(session => {
    const start = Date.parse(session.startedAt);
    const date = Number.isFinite(start) ? new Date(start).toISOString().slice(0, 16).replace('T', ' ') : '-';
    const title = session.title ?? '-';
    return row([
      date, sourceName[session.source], duration(session.startedAt, session.endedAt),
      `${session.usage.input}/${session.usage.output}`, displayCost(session),
      title.length > 40 ? title.slice(0, 39) + '…' : title,
    ]);
  });
  return [row(header), ...lines, ''].join('\n');
}

export async function runCli(
  args: string[],
  stdout: (text: string) => void = text => process.stdout.write(text),
  stderr: (text: string) => void = text => process.stderr.write(text),
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    stdout(usage);
    return 0;
  }
  if (args[0] === 'open') {
    if (args.length !== 2 || args[1]!.startsWith('-')) { stderr(usage); return 1; }
    try {
      const info = await stat(args[1]!);
      if (!info.isFile()) throw new Error('Expected a session file');
      const session = await parseSessionFile(args[1]!);
      const { url } = await startViewer(session);
      stdout(`Viewer ready: ${url}\n`);
      openBrowser(url);
      return 0;
    } catch (error) {
      stderr(`atv: ${error instanceof Error ? error.message : 'Unable to open session'}\n`);
      return 1;
    }
  }
  if (args[0] === 'export') {
    const options = exportOptions(args);
    if (!options) { stderr(usage); return 1; }
    if (options.unredacted && !options.confirmed) {
      stderr('atv: --no-redact requires --confirm-unredacted\n');
      return 1;
    }
    try {
      const info = await stat(options.input);
      if (!info.isFile()) throw new Error('Expected a session file');
      const parsed = await parseSessionFile(options.input);
      const redacted = options.unredacted ? null : redactSession(parsed);
      const html = await renderExportHtml(redacted?.session ?? parsed);
      await writeFile(options.output, html, { flag: 'wx', mode: 0o600 });
      stdout(`Exported ${options.output} (${options.unredacted ? 'unredacted' : 'redacted'})\n`);
      if (redacted) stdout(formatRedactionReport(redacted.report));
      return 0;
    } catch (error) {
      stderr(`atv: ${error instanceof Error ? error.message : 'Unable to export session'}\n`);
      return 1;
    }
  }
  const json = args.includes('--json');
  const paths = args.filter(arg => arg !== '--json');
  if (paths.length !== 1 || paths[0]!.startsWith('-')) {
    stderr(usage);
    return 1;
  }
  try {
    const path = paths[0]!;
    const info = await stat(path);
    if (info.isDirectory()) {
      if (json) throw new Error('--json requires a session file');
      const { sessions, skipped } = await listSessionDirectory(path);
      stdout(formatDirectoryTable(sessions));
      if (skipped) stderr(`atv: skipped ${skipped} unreadable or unsupported JSONL file${skipped === 1 ? '' : 's'}\n`);
      return 0;
    }
    if (!info.isFile()) throw new Error('Expected a session file or directory');
    const session = await parseSessionFile(path);
    stdout(json ? JSON.stringify({ ...session, findings: analyzeSession(session) }, null, 2) + '\n' : formatOverview(session));
    return 0;
  } catch (error) {
    stderr(`atv: ${error instanceof Error ? error.message : 'Unable to read session'}\n`);
    return 1;
  }
}
