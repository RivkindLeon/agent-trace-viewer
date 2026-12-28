import { useEffect, useRef, useState } from 'preact/hooks';
import type { Step } from '@agent-trace-viewer/core';
import { formatToolInput, outputPreview } from './inspector.ts';

export function StepInspector({ step, onClose }: { step: Step; onClose: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const result = step.tool?.output === undefined ? undefined : outputPreview(step.tool.output, showAll);
  const at = Date.parse(step.at);
  return <div class="inspector-backdrop" onClick={onClose}>
    <div class="inspector" role="dialog" aria-modal="true" aria-label={`${step.kind} step details`}
      onClick={event => event.stopPropagation()}>
      <header class="inspector-header">
        <div><div class="eyebrow">STEP INSPECTOR</div><h2>{step.kind === 'tool' ? step.tool?.name ?? 'Tool call' : step.kind}</h2></div>
        <button ref={closeButton} type="button" class="inspector-close" aria-label="Close step inspector" onClick={onClose}>×</button>
      </header>
      <div class="inspector-meta">
        <span>{Number.isFinite(at) ? new Date(at).toLocaleString('en-US') : step.at}</span>
        <span>{step.lane}</span>
        {step.durationMs !== undefined && <span>{step.durationMs.toLocaleString('en-US')} ms</span>}
        {step.tool?.isError && <span class="inspector-error">Failed</span>}
      </div>
      {step.text !== undefined && <section class="inspector-block"><h3>{step.kind === 'thinking' ? 'Thinking' : 'Content'}</h3>
        <pre>{step.text}</pre></section>}
      {step.tool && <>
        <section class="inspector-block"><h3>Tool input</h3><pre>{formatToolInput(step.tool.input)}</pre></section>
        <section class="inspector-block"><h3>Tool output</h3>
          {result ? <><pre>{result.text || '(empty output)'}</pre>
            {result.truncated && <button type="button" class="show-all" onClick={() => setShowAll(value => !value)}>
              {showAll ? 'Show less' : 'Show all'}
            </button>}</> : <p class="inspector-muted">No result recorded</p>}
        </section>
      </>}
      {step.usage && <section class="inspector-block"><h3>Request tokens</h3>
        <div class="usage-row"><span>Input</span><strong>{step.usage.input.toLocaleString('en-US')}</strong></div>
        <div class="usage-row"><span>Output</span><strong>{step.usage.output.toLocaleString('en-US')}</strong></div>
        <div class="usage-row"><span>Cache read</span><strong>{step.usage.cacheRead.toLocaleString('en-US')}</strong></div>
        <div class="usage-row"><span>Cache write</span><strong>{step.usage.cacheWrite.toLocaleString('en-US')}</strong></div>
        {step.usage.reasoning !== undefined && <div class="usage-row"><span>Reasoning (included in output)</span><strong>{step.usage.reasoning.toLocaleString('en-US')}</strong></div>}
      </section>}
      {step.files?.length ? <section class="inspector-block"><h3>Files</h3>
        {step.files.map(file => <div class="inspector-file" key={`${file.op}:${file.path}`}><span>{file.op}</span> {file.path}</div>)}
      </section> : null}
      <div class="inspector-footer">Source line{step.raw.length === 1 ? '' : 's'}: {step.raw.join(', ')}</div>
    </div>
  </div>;
}
