import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Session, Step } from '@agent-trace-viewer/core';
import { stepPreview, timelineRows, visibleRange } from './timeline.ts';
import { StepInspector } from './step-inspector.tsx';

const clock = (at: string): string => {
  const date = Date.parse(at);
  return Number.isFinite(date) ? new Date(date).toLocaleTimeString('en-US', { hour12: false }) : '--:--:--';
};

export function TimelineView({ session, focusedStepId = null, highlightedStepIds = [] }: {
  session: Session; focusedStepId?: string | null; highlightedStepIds?: string[];
}) {
  const [collapsed, setCollapsed] = useState<Set<Step['lane']>>(() =>
    new Set(session.steps.map(step => step.lane).filter(lane => lane !== 'main')));
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const [selected, setSelected] = useState<Step | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => timelineRows(session, collapsed), [session, collapsed]);
  const highlighted = useMemo(() => new Set(highlightedStepIds), [highlightedStepIds]);
  const range = visibleRange(rows.length, scrollTop, viewportHeight);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setViewportHeight(element.clientHeight));
    observer.observe(element);
    setViewportHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!focusedStepId) return;
    const step = session.steps.find(item => item.id === focusedStepId);
    if (!step) return;
    if (!highlightedStepIds.length) setSelected(step);
    const lanes = new Set(session.steps.filter(item => item.id === focusedStepId || highlighted.has(item.id))
      .map(item => item.lane));
    setCollapsed(previous => {
      if (![...lanes].some(lane => previous.has(lane))) return previous;
      const next = new Set(previous);
      for (const lane of lanes) next.delete(lane);
      return next;
    });
  }, [session, focusedStepId, highlightedStepIds, highlighted]);

  useEffect(() => {
    if (!focusedStepId) return;
    const index = rows.findIndex(row => row.kind === 'step' && row.step.id === focusedStepId);
    if (index < 0 || !scroller.current) return;
    const offset = Math.max(0, index * 64 - 128);
    scroller.current.scrollTop = offset;
    setScrollTop(offset);
  }, [rows, focusedStepId]);

  const toggleLane = (lane: Step['lane']) => {
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(lane)) next.delete(lane);
      else next.add(lane);
      return next;
    });
    if (scroller.current) scroller.current.scrollTop = 0;
    setScrollTop(0);
  };

  return <section class="timeline-section" aria-label="Session timeline">
    <div class="section-heading"><div><div class="eyebrow">SESSION TIMELINE</div><h2>Every step, in order.</h2></div>
      <span class="timeline-count">{session.steps.length.toLocaleString('en-US')} steps</span></div>
    <p class="timeline-intro">Follow the run from prompt to answer. Subagent lanes start collapsed.</p>
    <div class="timeline-axis"><span>{clock(session.startedAt)}</span><div class="axis-line" /><span>{clock(session.endedAt)}</span></div>
    <div class="timeline-list" ref={scroller} onScroll={event => setScrollTop(event.currentTarget.scrollTop)} role="list" aria-label="Timeline steps">
      <div style={{ height: `${range.top}px` }} aria-hidden="true" />
      {rows.slice(range.start, range.end).map((row, index) => {
        if (row.kind === 'lane') return <div class="timeline-row lane-row" role="listitem" key={`lane-${row.lane}`}>
          <button type="button" class="lane-toggle" aria-expanded={!collapsed.has(row.lane)} onClick={() => toggleLane(row.lane)}>
            <span class="lane-chevron">{collapsed.has(row.lane) ? '▸' : '▾'}</span>
            <span>Subagent {row.lane.slice('subagent:'.length)}</span>
            <small>{row.count} steps</small>
          </button>
        </div>;
        const step = row.step;
        return <div role="listitem" key={`${step.id}-${range.start + index}`}>
          <button type="button" class={`timeline-row step-row kind-${step.kind} ${step.tool?.isError ? 'step-error' : ''} ${focusedStepId === step.id ? 'step-focused' : ''} ${highlighted.has(step.id) ? 'step-in-finding' : ''}`}
            aria-label={`Inspect ${step.kind} step at ${clock(step.at)}`} onClick={() => setSelected(step)}>
          <span class="step-clock">{clock(step.at)}</span>
          <span class="step-track"><span class="step-marker" style={{ left: `${row.offset}%` }} /></span>
          <span class="step-main"><span class="step-heading"><span class="kind-pill">{step.kind}</span>
            {step.lane !== 'main' && <span class="step-lane">subagent</span>}
            {step.tool?.isError && <span class="failed-pill">Failed</span>}
            {step.durationMs !== undefined && <span class="step-duration">{step.durationMs.toLocaleString('en-US')} ms</span>}</span>
            <span class="step-preview">{stepPreview(step)}</span></span>
          </button>
        </div>;
      })}
      <div style={{ height: `${range.bottom}px` }} aria-hidden="true" />
    </div>
    {selected && <StepInspector key={selected.id} step={selected} onClose={() => setSelected(null)} />}
  </section>;
}
