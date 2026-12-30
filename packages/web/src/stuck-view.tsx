import type { Finding } from '@agent-trace-viewer/core';

const label: Record<Finding['kind'], string> = {
  'repeated-command': 'Repeated command',
  'same-failure': 'Same failure',
  'edit-revert': 'Edit reverted',
  'long-gap': 'Long gap',
  'context-pressure': 'Context pressure',
};

export function StuckView({ findings, onSelectFinding }: {
  findings: Finding[];
  onSelectFinding: (finding: Finding) => void;
}) {
  return <section class="stuck-section" role="tabpanel" aria-label="Session findings">
    <div class="section-heading"><div><div class="eyebrow">STUCK DETECTOR</div><h2>Where the run slowed down</h2></div>
      <span class="timeline-count">{findings.length.toLocaleString('en-US')} finding{findings.length === 1 ? '' : 's'}</span></div>
    <p class="stuck-intro">Signals from recorded steps only. Select a finding to inspect its timeline span.</p>
    {findings.length === 0 ? <p class="notice">No stuck patterns were detected in this session.</p> :
      <ol class="finding-list">{findings.map((finding, index) => <li key={`${finding.kind}-${index}`}>
        <button type="button" class="finding-link" onClick={() => onSelectFinding(finding)}>
          <span class="finding-kind">{label[finding.kind]}</span>
          <span class="finding-summary">{finding.summary}</span>
          <span class="finding-meta">{finding.stepIds.length} recorded step{finding.stepIds.length === 1 ? '' : 's'} · View timeline span →</span>
        </button>
      </li>)}</ol>}
  </section>;
}
