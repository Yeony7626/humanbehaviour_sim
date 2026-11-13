import { useMemo } from 'react';
import type { NativeDiagnostic } from './client';
import type { NativeDraft } from './review';
import { DROPPED_STYLE, readingCountLines, readingHeader, readingReportOf } from './readingReport';

/** Capture evidence stays local to import review and never adds a blocking review issue. */
export function NativeReadingReport({ draft, diagnostics, captureVersion }: {
  draft: NativeDraft; diagnostics: NativeDiagnostic[]; captureVersion?: number;
}) {
  const report = useMemo(() => readingReportOf(draft, diagnostics), [draft, diagnostics]);
  const lines = readingCountLines(report);
  const levelName = (id: string | null) => id ? draft.levels.find(level => level.id === id)?.name ?? id : 'Floor unknown';
  return <section className="native-reading" aria-label="Capture report">
    <p>{readingHeader(draft, { captureVersion })}</p>
    <details>
      <summary>What was read</summary>
      <p className="native-field-note">Used = included in the import. Dropped = omitted; shown in red below.</p>
      {report.mode === 'levels' && <p className="native-field-note">Counts cover this draft and reported omissions. This capture has no full 3D inventory.</p>}
      <ul>{Object.keys(report.counts).map((kind, index) => <li key={kind}>
        <details><summary>{lines[index]}</summary>
          <ul>{report.rows.filter(row => row.kind === kind).map((row, i) => <li key={`${row.nativeId}-${i}`} style={row.dropped ? { color: DROPPED_STYLE.color } : undefined}>
            <strong>{row.name || row.nativeId}</strong> · {levelName(row.level)} · {row.used ? 'Used' : 'Dropped'}
            <div>{row.reason}</div>
            <small>{row.nativeId} · {row.used ?? row.dropped}</small>
          </li>)}</ul>
        </details>
      </li>)}</ul>
    </details>
  </section>;
}
