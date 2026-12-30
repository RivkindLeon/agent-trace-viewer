import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { analyzeSession } from '@agent-trace-viewer/core';
import type { Session } from '@agent-trace-viewer/core';
import { summarizeSession } from './index.ts';
import { TimelineView } from './timeline-view.tsx';
import { TokensView } from './tokens-view.tsx';
import { FilesView } from './files-view.tsx';
import { ToolsView } from './tools-view.tsx';
import { StuckView } from './stuck-view.tsx';
import { findingSpanStepIds } from './stuck.ts';
import type { ParseRequest, ParseResponse } from './protocol.ts';
import './style.css';

declare const __ATV_WORKER_SOURCE__: string;
declare const __ATV_DEMO_SESSIONS__: {
  id: string; label: string; description: string; session: Session;
}[];
const demoSessions = typeof __ATV_DEMO_SESSIONS__ === 'undefined' ? [] : __ATV_DEMO_SESSIONS__;

const sourceLabel: Record<Session['source'], string> = {
  'claude-code': 'Claude Code', codex: 'Codex CLI', openclaw: 'OpenClaw', unknown: 'Unknown',
};
const number = (value: number): string => value.toLocaleString('en-US');
const timestamp = (value: string): string => {
  const date = Date.parse(value);
  return Number.isFinite(date) ? new Date(date).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : 'Unknown';
};
const duration = (ms?: number): string => {
  if (ms === undefined) return 'Unknown';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

function preloadedSession(): Session | null {
  const json = document.getElementById('preloaded-session')?.textContent;
  if (!json) return null;
  try { return JSON.parse(json) as Session; }
  catch { return null; }
}

const initialSession = preloadedSession();

function App() {
  const [session, setSession] = useState<Session | null>(initialSession);
  const [fileName, setFileName] = useState(initialSession?.title ?? 'Preloaded session');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState<'overview' | 'timeline' | 'tokens' | 'files' | 'tools' | 'stuck'>('overview');
  const [focusedStepId, setFocusedStepId] = useState<string | null>(null);
  const [highlightedStepIds, setHighlightedStepIds] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const url = URL.createObjectURL(new Blob([__ATV_WORKER_SOURCE__], { type: 'text/javascript' }));
    const worker = new Worker(url);
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<ParseResponse>) => {
      const response = event.data;
      if (response.id !== requestId.current) return;
      setStatus('');
      if (response.ok) {
        setSession(response.session);
        setError('');
      } else {
        setSession(null);
        setError(response.error);
      }
    };
    worker.onerror = () => {
      setStatus('');
      setSession(null);
      setError('The parser worker could not start. Reload the page and try again.');
    };
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
      workerRef.current = null;
    };
  }, []);

  const openFile = async (file?: File) => {
    if (!file) return;
    const id = ++requestId.current;
    setFileName(file.name);
    setSession(null);
    setView('overview');
    setFocusedStepId(null);
    setHighlightedStepIds([]);
    setError('');
    setStatus('Reading local file…');
    try {
      const text = await file.text();
      if (id !== requestId.current) return;
      if (!workerRef.current) throw new Error('Parser worker is not ready');
      setStatus('Parsing in a Web Worker…');
      const request: ParseRequest = { id, text };
      workerRef.current.postMessage(request);
    } catch (reason) {
      if (id !== requestId.current) return;
      setStatus('');
      setError(reason instanceof Error ? reason.message : 'Unable to read the file');
    }
  };

  const openDemo = (demo: (typeof demoSessions)[number]) => {
    ++requestId.current;
    setSession(demo.session);
    setFileName(demo.label);
    setView('overview');
    setFocusedStepId(null);
    setHighlightedStepIds([]);
    setStatus('');
    setError('');
  };

  const overview = session ? summarizeSession(session) : null;
  const findings = useMemo(() => session && view === 'stuck' ? analyzeSession(session) : [], [session, view]);
  return <main class="shell">
    <header class="topbar">
      <div class="brand"><span class="brand-mark" aria-hidden="true">◈</span><span>Agent Log Lens</span></div>
      <span class="privacy-pill"><span class="privacy-dot" /> Local & private</span>
    </header>
    <section class="hero">
      <div class="eyebrow">UNDERSTAND THE RUN</div>
      <h1>See what your agent <em>actually did.</em></h1>
      <p>Drop a coding-agent session log to get a clear overview of its time, tools, tokens, and outcome.</p>
    </section>
    <section class={`dropzone ${dragging ? 'dragging' : ''}`} aria-label="Load a session log"
      onDragEnter={event => { event.preventDefault(); setDragging(true); }}
      onDragOver={event => event.preventDefault()}
      onDragLeave={event => { event.preventDefault(); setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); void openFile(event.dataTransfer?.files[0]); }}>
      <div class="drop-icon" aria-hidden="true">↥</div>
      <div class="drop-title">Drop a .jsonl session here</div>
      <div class="drop-subtitle">Claude Code, Codex CLI, and OpenClaw</div>
      <button type="button" class="choose-button" onClick={() => fileInput.current?.click()}>Choose a file</button>
      <input ref={fileInput} class="visually-hidden" type="file" accept=".jsonl,application/json" aria-label="Choose a session JSONL file"
        onChange={event => { void openFile(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
      {demoSessions.length > 0 && <><div class="demo-divider">or open a synthetic sample</div>
      <div class="demo-samples" aria-label="Sample sessions">
        {demoSessions.map(demo => <button type="button" class="demo-button" key={demo.id}
          onClick={() => openDemo(demo)}>
          <strong>{demo.label}</strong><span>{demo.description}</span>
        </button>)}
      </div></>}
      <div class="drop-footnote">Your file never leaves this browser. No accounts, uploads, or analytics.</div>
    </section>
    {status && <p class="notice" role="status">{status}</p>}
    {error && <p class="error" role="alert">{error}</p>}
    {session && <div class="view-tabs" role="tablist" aria-label="Session views">
      <button type="button" role="tab" aria-selected={view === 'overview'} onClick={() => setView('overview')}>Overview</button>
      <button type="button" role="tab" aria-selected={view === 'timeline'} onClick={() => {
        setFocusedStepId(null); setHighlightedStepIds([]); setView('timeline');
      }}>Timeline</button>
      <button type="button" role="tab" aria-selected={view === 'tokens'} onClick={() => setView('tokens')}>Tokens &amp; context</button>
      <button type="button" role="tab" aria-selected={view === 'files'} onClick={() => setView('files')}>Files</button>
      <button type="button" role="tab" aria-selected={view === 'tools'} onClick={() => setView('tools')}>Tools</button>
      <button type="button" role="tab" aria-selected={view === 'stuck'} onClick={() => setView('stuck')}>Stuck</button>
    </div>}
    {overview && view === 'overview' && <section class="overview" role="tabpanel" aria-label="Session overview">
      <div class="section-heading">
        <div><div class="eyebrow">SESSION OVERVIEW</div><h2>{overview.title || fileName}</h2></div>
        <span class="source-tag">{sourceLabel[overview.source]}</span>
      </div>
      <div class="session-meta"><span>{overview.id || 'Unknown session'}</span><span>{timestamp(overview.startedAt)} → {timestamp(overview.endedAt)}</span></div>
      <div class="metric-grid">
        <div class="metric-card"><span>Duration</span><strong>{duration(overview.durationMs)}</strong></div>
        <div class="metric-card"><span>Turns</span><strong>{number(overview.turns)}</strong></div>
        <div class="metric-card"><span>Tool calls</span><strong>{number(overview.toolCalls)}</strong></div>
        <div class="metric-card"><span>Files changed</span><strong>{number(overview.filesChanged)}</strong></div>
      </div>
      <div class="detail-grid">
        <div class="detail-card">
          <h3>Token usage</h3>
          <div class="usage-row"><span>Input</span><strong>{number(overview.usage.input)}</strong></div>
          <div class="usage-row"><span>Output</span><strong>{number(overview.usage.output)}</strong></div>
          <div class="usage-row"><span>Cache read</span><strong>{number(overview.usage.cacheRead)}</strong></div>
          <div class="usage-row"><span>Cache write</span><strong>{number(overview.usage.cacheWrite)}</strong></div>
          {overview.usage.reasoning !== undefined && <div class="usage-row"><span>Reasoning (included in output)</span><strong>{number(overview.usage.reasoning)}</strong></div>}
        </div>
        <div class="detail-card">
          <h3>Run details</h3>
          <div class="usage-row"><span>Model{overview.models.length === 1 ? '' : 's'}</span><strong>{overview.models.join(', ') || 'Unknown'}</strong></div>
          <div class="usage-row"><span>Tool errors</span><strong>{number(overview.toolErrors)}</strong></div>
          <div class="usage-row"><span>Parse warnings</span><strong>{number(overview.warnings)}</strong></div>
          <div class="usage-row"><span>Cost</span><strong>{overview.cost ? `${overview.cost.estimated ? '~' : ''}$${overview.cost.usd.toFixed(4)}` : 'Unknown'}</strong></div>
        </div>
      </div>
      {overview.outcome && <div class="outcome-card"><h3>Last answer</h3><p>{overview.outcome.slice(0, 500)}{overview.outcome.length > 500 ? '…' : ''}</p></div>}
    </section>}
    {session && view === 'timeline' && <TimelineView session={session} focusedStepId={focusedStepId}
      highlightedStepIds={highlightedStepIds} />}
    {session && view === 'tokens' && <TokensView session={session} />}
    {session && view === 'files' && <FilesView session={session} onSelectStep={id => {
      setFocusedStepId(id); setHighlightedStepIds([]); setView('timeline');
    }} />}
    {session && view === 'tools' && <ToolsView session={session} />}
    {session && view === 'stuck' && <StuckView findings={findings} onSelectFinding={finding => {
      const span = findingSpanStepIds(session, finding);
      if (!span.length) return;
      setFocusedStepId(span[0]!);
      setHighlightedStepIds(span);
      setView('timeline');
    }} />}
  </main>;
}

const root = document.getElementById('app');
if (root) render(<App />, root);
