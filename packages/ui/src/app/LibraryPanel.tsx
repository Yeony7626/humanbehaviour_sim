// Read-only programme library panel (spec §11.5: the skeleton records are "shown in a read-only library panel only";
// footer "Programme library ‹version› · ‹hash 8›", §2.6; owner 2026-10-22, D1–D10, step 2). Every value with its unit,
// provenance class, reference and who reads it today ("—" = nobody yet: a skeleton value for steps 3–4).
import { LIBRARY, type Val } from '@behavior-sim/sim-core';
import { libraryFooter } from './LabelChoices';

interface LibRow { path: string; v: string; unit: string; prov: string; ref: string; readBy: string }
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isVal = (x: unknown): x is Val => isObj(x) && 'v' in x;

/** Every Val of an entry with its path and the `read_by` of the record holding it. */
export function libraryRows(root: unknown, base = ''): LibRow[] {
  const out: LibRow[] = [];
  const go = (o: unknown, path: string, readBy: string) => {
    if (isVal(o)) { out.push({ path, v: Array.isArray(o.v) ? o.v.join('–') : String(o.v), unit: o.unit, prov: o.prov + (o.read ? ` [${o.read}]` : ''), ref: o.ref ?? '', readBy }); return; }
    if (Array.isArray(o)) { o.forEach((x, i) => go(x, `${path}[${isObj(x) && typeof x.id === 'string' ? x.id : isObj(x) && typeof x.kit === 'string' ? x.kit : isObj(x) && typeof x.tag === 'string' ? x.tag : isObj(x) && typeof x.name === 'string' ? x.name : i}]`, readBy)); return; }
    if (!isObj(o)) return;
    const rb = Array.isArray(o.read_by) ? (o.read_by.length ? o.read_by.join(', ') : '—') : readBy;
    for (const [k, x] of Object.entries(o)) go(x, path ? `${path}.${k}` : k, rb);
  };
  go(root, base, '');
  return out;
}

export function LibraryPanel() {
  return (
    <details className="library-panel" data-testid="library-panel">
      <summary>{libraryFooter()}</summary>
      {LIBRARY.entries.map((e) => (
        <details key={e.id}>
          <summary>{e.name} ({e.status})</summary>
          <table>
            <thead><tr><th>value</th><th></th><th>unit</th><th>provenance</th><th>reference</th><th>read by</th></tr></thead>
            <tbody>{libraryRows(e).map((r) => <tr key={r.path}><td>{r.path}</td><td>{r.v}</td><td>{r.unit}</td><td>{r.prov}</td><td>{r.ref}</td><td>{r.readBy}</td></tr>)}</tbody>
          </table>
        </details>
      ))}
    </details>
  );
}
