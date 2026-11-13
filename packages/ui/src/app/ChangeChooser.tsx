import type { ChangeMode } from './places';

/** Try a change (navigation design 2026-11-03): three ways in. Compare is offered only when the plan has a partner. */
export function ChangeChooser(p: { mode: ChangeMode; partner?: string; fromFinding?: string; onPick: (m: ChangeMode) => void }) {
  const ways: { m: ChangeMode; title: string; line: string }[] = [
    { m: 'move', title: 'Suggested adjustments', line: p.fromFinding ? `From this finding: ${p.fromFinding}` : 'Preview a validated design move, then test the original against the option.' },
    ...(p.partner ? [{ m: 'compare' as const, title: 'Compare with option B', line: `${p.partner}: same day and people, every finding side by side.` }] : []),
    { m: 'draw', title: 'Manual editor', line: 'Draw or adjust rooms, doors, furniture and screens.' },
  ];
  return (
    <div className="changechooser" role="group" aria-label="Try a change">
      {ways.map((w) => (
        <button key={w.m} className={`changecard${p.mode === w.m ? ' on' : ''}`} aria-current={p.mode === w.m || undefined} onClick={() => p.onPick(w.m)}>
          <b>{w.title}</b><span>{w.line}</span>
        </button>
      ))}
    </div>
  );
}
