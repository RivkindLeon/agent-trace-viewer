import type { Session } from '@agent-trace-viewer/core';
import { summarizeTools } from './tools.ts';

const milliseconds = (value?: number): string => value === undefined
  ? '—' : `${value.toLocaleString('en-US', { maximumFractionDigits: 1 })} ms`;

export function ToolsView({ session }: { session: Session }) {
  const tools = summarizeTools(session);
  return <section class="tools-section" role="tabpanel" aria-label="Session tools">
    <div class="section-heading"><div><div class="eyebrow">TOOL ACTIVITY</div><h2>Tools used</h2></div>
      <span class="timeline-count">{tools.length.toLocaleString('en-US')} tools</span></div>
    <p class="tools-intro">Failures require an explicit error flag. Durations include only calls with a recorded, valid duration; “—” means none was recorded.</p>
    {tools.length === 0 ? <p class="notice">No tool calls were recorded for this session.</p> :
      <div class="tools-table-wrap"><table class="tools-table"><thead><tr>
        <th scope="col">Tool</th><th scope="col">Calls</th><th scope="col">Failures</th>
        <th scope="col">Timed calls</th><th scope="col">Total duration</th><th scope="col">Median duration</th>
      </tr></thead><tbody>{tools.map(tool => <tr key={tool.name}>
        <th scope="row">{tool.name}</th><td>{tool.calls}</td><td>{tool.failures}</td><td>{tool.timedCalls}</td>
        <td>{milliseconds(tool.totalDurationMs)}</td><td>{milliseconds(tool.medianDurationMs)}</td>
      </tr>)}</tbody></table></div>}
  </section>;
}
