// Place an element from typed coordinates (UX loop 1, R11e): a keyboard route to What-if — preset, level, x / y of the
// centre (footprints) or of both ends (lines), and a rotation, in plan metres as the Properties panel shows them.
import { useState } from 'react';
import type { WhatIfCtl } from './run';
import { ELEMENT_PRESETS, presetOf } from './presets';
import { nextElementId, placePolygon, placeSegment } from './model';
import { floorGroups, levelAtPoint } from '../view/floors';

export function TypedPlace({ ctl }: { ctl: WhatIfCtl }) {
  const [preset, setPreset] = useState(ELEMENT_PRESETS[0]?.key ?? '');
  // The floor choice of the plan views (owner 2026-11-05, "Yes, all tabs"): a split floor places on the member level
  // whose room holds the typed point.
  const floors = floorGroups(ctl.base);
  const [level, setLevel] = useState(ctl.base.levels[0]?.id ?? '');
  const members = floors.find((g) => g.members.includes(level))?.members ?? [level];
  const [v, setV] = useState({ x: '', y: '', x2: '', y2: '', rot: '0' });
  const pr = presetOf(preset);
  const n = (s: string) => (s.trim() === '' ? NaN : Number(s));
  const seg = pr?.shape === 'segment';
  const ok = !!pr && Number.isFinite(n(v.x)) && Number.isFinite(n(v.y)) && (!seg || (Number.isFinite(n(v.x2)) && Number.isFinite(n(v.y2))));
  const place = () => {
    if (!pr || !ok) return;
    const id = nextElementId([ctl.base, ctl.shown], pr.key);
    const lv = levelAtPoint(ctl.base, members, [n(v.x), n(v.y)]);
    const el = seg ? placeSegment(pr, id, lv, [n(v.x), n(v.y)], [n(v.x2), n(v.y2)]) : placePolygon(pr, id, lv, [n(v.x), n(v.y)], n(v.rot) || 0);
    ctl.edit({ op: 'add', element: el });
    ctl.select(id);
  };
  const f = (k: keyof typeof v, label: string) => <label>{label} <input type="number" step={0.05} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} style={{ width: 70 }} /></label>;
  return (
    <details className="typedplace">
      <summary>Place by typed coordinates</summary>
      <div className="row gap wrap">
        <label>element <select value={preset} onChange={(e) => setPreset(e.target.value)}>{ELEMENT_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label>
        {floors.length > 1 && <label>level <select value={members[0]} onChange={(e) => setLevel(e.target.value)}>{floors.map((g) => <option key={g.members[0]} value={g.members[0]}>{g.name}</option>)}</select></label>}
        {seg ? <>{f('x', 'from x [m]')}{f('y', 'y')}{f('x2', 'to x')}{f('y2', 'y')}</> : <>{f('x', 'centre x [m]')}{f('y', 'y')}{f('rot', 'rotation [°]')}</>}
        <button onClick={place} disabled={!ok}>Place</button>
      </div>
      <p className="sub">Plan metres, as in the element properties. Then select it and use the arrow keys to nudge (5 cm, Shift 0.5 m) and R to rotate.</p>
    </details>
  );
}
