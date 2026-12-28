import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Session, Step } from '@agent-trace-viewer/core';
import { stepPreview, timelineRows, visibleRange } from './timeline.ts';
import { StepInspector } from './step-inspector.tsx';

const clock = (at: string): string => {
  const date = Date.parse(at);
  return Number.isFinite(date) ? new Date(date).toLocaleTimeString('en-US', { hour12: false }) : '--:--:--';
};

export function TimelineView({ session }: { session: Session }) {
  const [collapsed, setCollapsed] = useState<Set<Step['lane']>>(() =>
    new Set(session.steps.map(step => step.lane).filter(lane => lane !== 'main')));
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const [selected, setSelected] = useState<Step | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => timelineRows(session, collapsed), [session, collapsed]);
  const range = visibleRange(rows.length, scrollTop, viewportHeight);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setViewportHeight(element.clientHeight));
    observer.observe(element);
    setViewportHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);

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
      <div style={{ height: range.top }} aria-hidden="true" />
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
          <button type="button" class={`timeline-row step-row kind-${step.kind} ${step.tool?.isError ? 'step-error' : ''}`}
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
      <div style={{ height: range.bottom }} aria-hidden="true" />
    </div>
    {selected && <StepInspector key={selected.id} step={selected} onClose={() => setSelected(null)} />}
  </section>;
}
