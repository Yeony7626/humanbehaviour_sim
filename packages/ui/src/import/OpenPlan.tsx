// "Open plan…" beside the plan picker (spec §11.3 "Import entry"; owner 2026-10-22, D1–D10, step 1): a file input (.json),
// the error list `code · <array>/<id>.<field> · message` on any error (the open plan does not change), warnings shown and
// not blocking on success, and "Export plan.json" (the stated file as canonical JSON, §2.6). The format is documented
// in docs/plan-format.md.
import { useRef, useState } from 'react';
import { errorLine, exportPlanJson, importPlanText, type ImportError } from './importPlan';
import type { Plan,PartialRunConfig } from '@behavior-sim/sim-core';

export interface OpenedPlan { plan: Plan; rawPlan: unknown; hash: string; file: string; warnings: string[]; runConfig?:PartialRunConfig; runLabel?:string }

export function OpenPlanButton(props: { onOpen: (p: OpenedPlan) => void; current?: { rawPlan: unknown; id: string } }) {
  const input = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<{ file: string; list: ImportError[] } | null>(null);
  const [warnings, setWarnings] = useState<{ file: string; list: string[] } | null>(null);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const text = await f.text();
    const r = importPlanText(text);
    if (!r.ok) { setErrors({ file: f.name, list: r.errors }); setWarnings(null); return; }
    setErrors(null);
    setWarnings(r.warnings.length ? { file: f.name, list: r.warnings } : null);
    props.onOpen({ plan: r.plan, rawPlan: r.rawPlan, hash: r.hash, file: f.name, warnings: r.warnings });
  };
  const exportCurrent = () => {
    if (!props.current) return;
    const blob = new Blob([exportPlanJson(props.current.rawPlan)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${props.current.id}.plan.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <span className="openplan">
      <button onClick={() => input.current?.click()} title="Open your own plan.json (the format is in docs/plan-format.md); it is kept in this browser by its plan hash">Open plan…</button>
      <input ref={input} type="file" accept=".json,application/json" hidden data-testid="open-plan-input"
        onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      {props.current && <button className="ghost" onClick={exportCurrent} title="Download the plan as it was stated (canonical JSON); reloading it gives the same plan hash">Export plan.json</button>}
      {errors && (
        <div className="importerr" role="alert" data-testid="import-errors">
          <b>{errors.file} was not opened</b> ({errors.list.length} problem{errors.list.length > 1 ? 's' : ''}; the open plan is unchanged):
          <ul>{errors.list.map((e, i) => <li key={i}><code>{errorLine(e)}</code></li>)}</ul>
          <button className="ghost inline" onClick={() => setErrors(null)}>Dismiss</button>
        </div>
      )}
      {warnings && (
        <div className="importwarn" role="status">
          {warnings.file} opened with {warnings.list.length} warning{warnings.list.length > 1 ? 's' : ''}:
          <ul>{warnings.list.slice(0, 8).map((w, i) => <li key={i}><code>{w}</code></li>)}</ul>
          {warnings.list.length > 8 && <span className="muted">… and {warnings.list.length - 8} more</span>}
          <button className="ghost inline" onClick={() => setWarnings(null)}>Dismiss</button>
        </div>
      )}
    </span>
  );
}
