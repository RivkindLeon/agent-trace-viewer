import type { Session } from '@agent-trace-viewer/core';
import { tokenSeries } from './tokens.ts';

const width = 900;
const height = 250;
const left = 54;
const right = 18;
const top = 24;
const bottom = 32;
const plotWidth = width - left - right;
const plotHeight = height - top - bottom;
const numeric = (value: number) => value.toLocaleString('en-US');
const x = (position: number) => left + position * plotWidth;
const y = (value: number, max: number) => top + plotHeight * (1 - value / max);
const colors = { freshInput: '#8faeff', cacheRead: '#b293ee', cacheWrite: '#d9a8d1', output: '#6ed0b5' } as const;

function Markers({ positions }: { positions: number[] }) {
  return <g class="compaction-markers">{positions.map((position, index) =>
    <line key={index} x1={x(position)} x2={x(position)} y1={top} y2={top + plotHeight} stroke="#f1b6d9" strokeDasharray="5 5" />)}</g>;
}

export function TokensView({ session }: { session: Session }) {
  const { points, compactions } = tokenSeries(session);
  const stepPositions = new Map(session.steps.map((step, index) => [step.id, index / Math.max(1, session.steps.length - 1)]));
  const maxRequest = Math.max(1, ...points.map(point => point.context + point.output));
  const maxCumulative = Math.max(1, ...points.map(point => point.cumulative));
  const markerPositions = compactions.map(marker => marker.position);
  const line = points.map(point => `${x(stepPositions.get(point.stepId) ?? 0)},${y(point.cumulative, maxCumulative)}`).join(' ');

  return <section class="tokens-section" role="tabpanel" aria-label="Tokens and context">
    <div class="section-heading"><div><div class="eyebrow">USAGE OVER TIME</div><h2>Tokens &amp; context</h2></div></div>
    <p class="tokens-intro">Each bar is one recorded model request. Bar height includes output; context is fresh input plus cache reads and writes. Dashed lines mark compaction.</p>
    <div class="token-legend" aria-label="Chart legend">
      {Object.entries(colors).map(([key, color]) => <span key={key}><i style={{ backgroundColor: color }} />{key === 'freshInput' ? 'Fresh input' : key === 'cacheRead' ? 'Cache read' : key === 'cacheWrite' ? 'Cache write' : 'Output'}</span>)}
      <span><i class="compaction-key" />Compaction</span>
    </div>
    {points.length === 0 ? <p class="notice">No per-request token usage was recorded for this session.</p> : <>
      <div class="token-chart"><h3>Per-request tokens and context</h3>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Stacked per-request token usage with context boundaries and compaction markers">
          <line x1={left} x2={width - right} y1={top + plotHeight} y2={top + plotHeight} stroke="#61708c" />
          <text x="4" y={top + 5} fill="#9daac0" fontSize="12">{numeric(maxRequest)}</text>
          <text x="4" y={top + plotHeight + 4} fill="#9daac0" fontSize="12">0</text>
          <Markers positions={markerPositions} />
          {points.map((point, index) => {
            const center = x(stepPositions.get(point.stepId) ?? 0);
            const barWidth = Math.max(5, Math.min(32, plotWidth / Math.max(2, points.length * 2)));
            let bottomValue = 0;
            return <g key={`${point.stepId}-${index}`}>
              {(['freshInput', 'cacheRead', 'cacheWrite', 'output'] as const).map(key => {
                const value = point[key];
                const lower = bottomValue;
                bottomValue += value;
                return value > 0 && <rect key={key} x={center - barWidth / 2} y={y(bottomValue, maxRequest)} width={barWidth}
                  height={y(lower, maxRequest) - y(bottomValue, maxRequest)} fill={colors[key]} />;
              })}
              <line x1={center - barWidth / 2 - 2} x2={center + barWidth / 2 + 2} y1={y(point.context, maxRequest)} y2={y(point.context, maxRequest)} stroke="#fff" strokeWidth="1.5" />
              <title>{`Request ${index + 1}: context ${numeric(point.context)}, output ${numeric(point.output)}`}</title>
            </g>;
          })}
        </svg>
      </div>
      <div class="token-chart"><h3>Cumulative tokens</h3>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Cumulative recorded tokens over the session with compaction markers">
          <line x1={left} x2={width - right} y1={top + plotHeight} y2={top + plotHeight} stroke="#61708c" />
          <text x="4" y={top + 5} fill="#9daac0" fontSize="12">{numeric(maxCumulative)}</text>
          <text x="4" y={top + plotHeight + 4} fill="#9daac0" fontSize="12">0</text>
          <Markers positions={markerPositions} />
          <polyline points={line} fill="none" stroke="#90d6f1" strokeWidth="3" strokeLinejoin="round" />
          {points.map((point, index) => <circle key={`${point.stepId}-${index}`} cx={x(stepPositions.get(point.stepId) ?? 0)} cy={y(point.cumulative, maxCumulative)} r="4" fill="#90d6f1"><title>{`Request ${index + 1}: ${numeric(point.cumulative)} cumulative tokens`}</title></circle>)}
        </svg>
      </div>
    </>}
    <div class="token-table-wrap"><table class="token-table"><caption>Recorded token usage by request</caption>
      <thead><tr><th>Request</th><th>Time</th><th>Fresh input</th><th>Cache read</th><th>Cache write</th><th>Output</th><th>Context</th><th>Cumulative</th></tr></thead>
      <tbody>{points.map((point, index) => <tr key={`${point.stepId}-${index}`}><th scope="row">{index + 1}</th><td>{point.at}</td><td>{numeric(point.freshInput)}</td><td>{numeric(point.cacheRead)}</td><td>{numeric(point.cacheWrite)}</td><td>{numeric(point.output)}</td><td>{numeric(point.context)}</td><td>{numeric(point.cumulative)}</td></tr>)}</tbody>
    </table></div>
    {compactions.length > 0 && <p class="compaction-summary">Compactions: {compactions.map(marker => marker.at).join(', ')}</p>}
  </section>;
}
