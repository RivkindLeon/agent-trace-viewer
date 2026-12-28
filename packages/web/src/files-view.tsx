import { useState } from 'preact/hooks';
import type { Session } from '@agent-trace-viewer/core';
import { summarizeFiles } from './files.ts';

const date = (value: string) => {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : value;
};

export function FilesView({ session, onSelectStep }: { session: Session; onSelectStep: (stepId: string) => void }) {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const files = summarizeFiles(session);
  const selected = files.find(file => file.path === selectedPath);
  return <section class="files-section" role="tabpanel" aria-label="Session files">
    <div class="section-heading"><div><div class="eyebrow">FILE ACTIVITY</div><h2>Files touched</h2></div>
      <span class="timeline-count">{files.length.toLocaleString('en-US')} files</span></div>
    <p class="files-intro">Only operations supported by recorded tool evidence are shown. Select a file to see its steps.</p>
    {files.length === 0 ? <p class="notice">No file operations were recorded for this session.</p> : <>
      <div class="files-table-wrap"><table class="files-table"><thead><tr><th>Path</th><th>Read</th><th>Edit</th><th>Create</th><th>Delete</th><th>First touch</th><th>Last touch</th></tr></thead>
        <tbody>{files.map(file => <tr key={file.path}>
          <th scope="row"><button type="button" class="file-link" aria-expanded={selectedPath === file.path}
            onClick={() => setSelectedPath(selectedPath === file.path ? null : file.path)}>{file.path}</button></th>
          <td>{file.counts.read}</td><td>{file.counts.edit}</td><td>{file.counts.create}</td><td>{file.counts.delete}</td>
          <td>{date(file.firstAt)}</td><td>{date(file.lastAt)}</td>
        </tr>)}</tbody>
      </table></div>
      {selected && <div class="file-steps" aria-label={`Steps touching ${selected.path}`}>
        <h3>{selected.path}</h3>
        <ol>{selected.touches.map((touch, index) => <li key={`${touch.stepId}-${index}`}>
          <button type="button" class="file-step-link" onClick={() => onSelectStep(touch.stepId)}>
            Step {touch.stepIndex + 1} · {touch.op} · {date(touch.at)} → Timeline
          </button>
        </li>)}</ol>
      </div>}
    </>}
  </section>;
}
