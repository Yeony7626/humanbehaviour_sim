// Gaze pass unit checks (coding agent; not a gate file): seeking hash and triggers, occluders, conservation, E kernel,
// config validation. Spec §2.7, §5 (seek hash), §11.1.
import { describe, expect, it } from 'vitest';
import { configHash, createGaze, encodeGaze, GAZE_MOVERS, isMoverRole, isMoverRoom, loadPlan, resolveConfig, splitmix32, type GazeOutput, type GazeSample, type Plan } from '../src/index';
import { Phi, seekU, truncCdf } from '../src/metrics/gazeMath';

const plan = (extra: Record<string, unknown> = {}): Plan => {
  const p = loadPlan({
    schema_version: '1.0', id: 'gaze-unit', units: 'm', frame: 'rhino-world-xy-zup',
    levels: [{ id: 'L00', elevation_m: 0, floor_to_floor_m: 3.5, kind: 'ground' }],
    rooms: [
      { id: 'H', level: 'L00', tag: 'lobby', polygon: [[0, 0], [20, 0], [20, 10], [0, 10]] },
      { id: 'X', level: 'L00', tag: 'corridor', polygon: [[20, 0], [24, 0], [24, 10], [20, 10]] },
    ],
    zones: [], targets: [], obstacles: [],
    doors: [
      { id: 'd0', level: 'L00', segment: [[1, 0], [2, 0]] },
      { id: 'dHX1', level: 'L00', segment: [[20, 2], [20, 3]] },
      { id: 'dHX2', level: 'L00', segment: [[20, 7], [20, 8]] },
      { id: 'dX', level: 'L00', segment: [[24, 4], [24, 5]] },
    ],
    entrances: [{ id: 'e0', level: 'L00', door: 'd0', kind: 'street', arrival_share: 1 }],
    service_points: [], vertical_links: [], ...extra,
  });
  if (Array.isArray(p)) throw new Error(JSON.stringify(p));
  return p;
};
const cfg = (gaze: Record<string, unknown> = {}) => resolveConfig({ run: { seed: 7 }, gaze: { enabled: true, ...gaze } });
const walker = (id: number, x: number, y: number, dir: number, extra: Partial<GazeSample> = {}): GazeSample =>
  ({ id, x, y, level: 'L00', heading_rad: dir, state: 2, role: 'occupant', lead_xy: [x + 1.34 * Math.cos(dir), y + 1.34 * Math.sin(dir)], remaining_m: 20, ...extra });
const total = (o: GazeOutput) => { const L = o.levels[0]; return Object.values(L.G.totals).reduce((s, b) => s + Object.values(b).reduce((t, x) => t + x, 0), 0); };

describe('gaze units', () => {
  it('seek hash = §5 formula on rng.splitmix32', () => {
    const s = (x: number) => splitmix32(x >>> 0)();
    for (const [seed, id, n] of [[1, 0, 0], [7, 12, 360000], [0xffffffff, 3, 99]]) {
      const h = s(s(s(seed ^ 0x67617a65) ^ id) ^ n);
      expect(seekU(seed, id, n)).toBe((h >>> 8) * 2 ** -24);
    }
  });

  it('truncated CDF table matches the erfc closed form', () => {
    const F = truncCdf(-10, 8, -40, 35);
    expect(F.F(-40)).toBe(0); expect(F.F(35)).toBe(1);
    const pLo = Phi(-30 / 8), Z = Phi(45 / 8) - pLo;
    for (const e of [-39.99, -23.4567, -10, -3.21, 0, 0.0137, 12.345, 34.9]) expect(Math.abs(F.F(e) - (Phi((e + 10) / 8) - pLo) / Z)).toBeLessThan(1e-12);
  });

  it('every sample conserves its mass with obstacles and bodies in view; floor under a footprint gets none', () => {
    const p = plan({ obstacles: [{ id: 'table', level: 'L00', polygon: [[8, 3], [10, 3], [10, 7], [8, 7]] }, { id: 'pod', level: 'L00', polygon: [[12, 2], [13, 2], [13, 8], [12, 8]], height_m: 2.7 }] });
    const samples: GazeSample[] = [walker(0, 5, 5, 0), { id: 1, x: 6.5, y: 5.2, level: 'L00', heading_rad: Math.PI, state: 3, role: 'occupant' }, { id: 2, x: 7, y: 4, level: 'L00', heading_rad: 0, state: 7, role: 'staff' }];
    const g = createGaze(p, cfg({ seek: { p_regular: 0 } }));
    g.observe(0, samples); g.observe(0.5, samples);
    const out = g.result(), L = out.levels[0];
    expect(Math.abs(total(out) - 3)).toBeLessThan(1e-12);
    expect(L.G.totals.walk.furniture).toBeGreaterThan(0);
    expect(L.G.totals.walk.people_near).toBeGreaterThan(0);
    expect(L.G.obstacles.table).toBeGreaterThan(0); expect(L.G.obstacles.pod).toBeGreaterThan(0);
    // Floor cells strictly inside the table footprint and behind the full-height pod (x 13..20) get nothing from the walker.
    const f = L.G.floor;
    for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
      const x0 = f.x0 + c * f.cell_m, y0 = f.y0 + r * f.cell_m;
      if (x0 >= 8 && x0 + f.cell_m <= 10 && y0 >= 3 && y0 + f.cell_m <= 7) expect(f.look_s[r * f.cols + c], `under table ${c},${r}`).toBe(0);
    }
    // The pod (2.7 m, from y 2 to 8) hides the east wall x = 20 between y 3 and 7 from the walker at (5, 5) facing east.
    const east = L.G.faces.filter((x) => x.room === 'H' && x.a[0] === 20 && x.b[0] === 20 && Math.min(x.a[1], x.b[1]) >= 3 && Math.max(x.a[1], x.b[1]) <= 7);
    expect(east.length).toBe(2); // y 3..5 and 5..7 (between the two H–X doors)
    for (const x of east) expect(x.z_bins.reduce((s, v) => s + v, 0), x.id).toBe(0);
  });

  it('a visitor seeks on entry and on a branch crossing; an occupant with p_regular 0 never does', () => {
    const p = plan();
    const g = createGaze(p, cfg({ seek: { p_regular: 0 } }));
    // Visitor 0 at the entrance (1.5, 0.3): entry window until 5 m walked and ≥ 1.5 s. Occupant 1 likewise: never seeks.
    for (let k = 0; k < 10; k++) {
      const t = k * 0.5, y = 0.3 + 0.67 * k;
      g.observe(t, [walker(0, 1.5, y, Math.PI / 2, { role: 'visitor' }), walker(1, 1.5, y, Math.PI / 2)]);
    }
    let L = g.result().levels[0];
    // Samples at walked 0, .67, …, 4.69 m (k = 0…7) seek: 8 × 0.5 s.
    expect(L.person_s.seek).toBeCloseTo(4.0, 12);
    expect(L.person_s.walk).toBeCloseTo(6.0, 12);
    expect(L.checks.visitor_seek_share.value).toBeCloseTo(0.8, 12);
    // Branch: X has degree 3 (dHX1, dHX2, dX); crossing H → X opens a 1.5 s window (3 samples).
    const h = createGaze(p, cfg({ seek: { p_regular: 0 } }));
    h.observe(10, [walker(0, 15, 5, 0, { role: 'visitor' })]); // first sample, not at an entrance
    h.event({ kind: 'door_crossing', door: 'dHX1', actor: 0, t: 10.4, dir: 'ab' });
    for (let k = 1; k <= 5; k++) h.observe(10 + 0.5 * k, [walker(0, 15 + 0.67 * k, 5, 0, { role: 'visitor' })]);
    L = h.result().levels[0];
    // Window [10.4, 11.9): samples at 10.5, 11.0, 11.5.
    expect(L.person_s.seek).toBeCloseTo(1.5, 12);
    expect(L.person_s.walk).toBeCloseTo(1.5, 12);
  });

  it('E: looked toward ≤ in view; a repeated stationary viewer adds exactly the same as the first time', () => {
    const p = plan({ targets: [{ id: 't1', level: 'L00', point: [10, 5], type: 'desk', assignment: 'assigned', heading_deg: 180 }] });
    const stander: GazeSample = { id: 0, x: 5, y: 5, level: 'L00', heading_rad: 0.2, state: 7, role: 'occupant' };
    const one = createGaze(p, cfg()); one.observe(0, [stander]);
    const two = createGaze(p, cfg()); two.observe(0, [stander]); two.observe(0.5, [stander]);
    const e1 = one.result().levels[0].E.desks.t1.passers, e2 = two.result().levels[0].E.desks.t1.passers;
    expect(e1.in_view).toBe(0.5);
    expect(e1.looked_toward).toBeGreaterThan(0);
    expect(e1.looked_toward).toBeLessThanOrEqual(e1.in_view * 0.7);
    expect(e2.in_view).toBe(1); expect(e2.looked_toward).toBe(2 * e1.looked_toward);
    const t1 = one.result().levels[0].G.totals.stand, t2 = two.result().levels[0].G.totals.stand;
    for (const b of Object.keys(t1) as (keyof typeof t1)[]) expect(Math.abs(t2[b] - 2 * t1[b])).toBeLessThan(1e-12);
    expect(encodeGaze(two.result()).length).toBe(encodeGaze(one.result()).length);
  });

  it('movers never include staff (owner 2026-10-20: signage ranking counts walkers, visitors, non-staff standers)', () => {
    const p = plan({ targets: [{ id: 't1', level: 'L00', point: [12, 5], type: 'desk', assignment: 'assigned', heading_deg: 180 }] });
    const room = p.rooms.find((r) => r.id === 'H')!;
    expect(isMoverRoom(room)).toBe(true); // lobby: a public / circulation room
    expect(GAZE_MOVERS.staff).toBe(false);
    expect(isMoverRole('staff')).toBe(false); expect(isMoverRole('visitor')).toBe(true); expect(isMoverRole('occupant')).toBe(true);
    const run = (role: GazeSample['role'], state: number) => {
      const g = createGaze(p, cfg({ seek: { p_regular: 0 } }));
      const s: GazeSample = state === 2 ? walker(0, 5, 5, 0, { role }) : { id: 0, x: 5, y: 5, level: 'L00', heading_rad: 0, state, role };
      g.observe(0, [s]); g.observe(0.5, [s]);
      return g.result().levels[0];
    };
    const sum = (a: ArrayLike<number>) => Array.from(a).reduce((x, y) => x + y, 0);
    for (const state of [2, 3, 7]) {
      const staff = run('staff', state), occ = run('occupant', state), vis = run('visitor', state);
      // Staff: no mover look anywhere, no signage ranking; still in the all-viewer wall bins and in E.
      expect(staff.G.faces.reduce((t, f) => t + sum(f.z_bins_movers) + sum(f.u_bins), 0), `staff state ${state}`).toBe(0);
      expect(staff.G.signage).toEqual([]);
      expect(staff.G.faces.reduce((t, f) => t + sum(f.z_bins), 0)).toBeGreaterThan(0);
      expect(staff.E.desks.t1.passers.in_view).toBeGreaterThan(0);
      for (const l of [occ, vis]) {
        expect(l.G.faces.reduce((t, f) => t + sum(f.z_bins_movers), 0), `non-staff state ${state}`).toBeGreaterThan(0);
        expect(l.G.signage.length).toBeGreaterThan(0);
      }
      // All-viewer values do not depend on the role.
      expect(staff.G.faces.map((f) => sum(f.z_bins))).toEqual(occ.G.faces.map((f) => sum(f.z_bins)));
    }
  });

  it('config: the gaze block stays out of config.hash and is validated only when enabled', () => {
    const base = configHash(resolveConfig({ run: { seed: 1 } }));
    expect(configHash(resolveConfig({ run: { seed: 1 }, gaze: { enabled: true, max_m: 12, seek: { p_regular: 1 } } }))).toBe(base);
    expect(() => resolveConfig({ run: { seed: 1 }, gaze: { enabled: true, sample_s: 0.3 } })).toThrow(RangeError);
    expect(() => resolveConfig({ run: { seed: 1, record_every_steps: 10 }, gaze: { enabled: true } })).toThrow(RangeError);
    expect(() => resolveConfig({ run: { seed: 1, record_every_steps: 10 } })).not.toThrow();
    expect(resolveConfig({ run: { seed: 1 }, gaze: { seek: { p_regular: 0.5 } } }).gaze.seek.duration_s).toBe(1.5);
  });
});
