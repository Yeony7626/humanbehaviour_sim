// Phase 5 gate — space syntax (spec §6 `vga(grid1m)` / `graphDepth(graph)`, §7 VGA grid, §11, §12, §13 P5).
// Written by the test agent (gate-author) before the build; the coding agent may not edit this file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildGrid, buildSpatial, centre, graphDepth, vga } from '../src/index';
import { load, raw } from './fixtures';

const fixture = (path: string) => readFileSync(new URL(`../../../fixtures/${path}`, import.meta.url), 'utf8');

describe('P5 syntax', () => {
  it('vga.integration_matches_depthmapx', { timeout: 120_000 }, () => {
    // Reference: depthmapXcli 0.9.1 VGA of office-floor L00, 1.0 m grid, centres (0.5 + i, 0.5 + j) in the plan frame
    // (fixtures/syntax/README.md). Our VGA grid (§7): 1.0 m cells aligned to the walk-grid origin — built here with
    // buildGrid directly (buildSpatial only accepts walk cells 0.25–0.5). vga() returns one value per grid cell
    // (index iy × nx + ix); tolerance ≤ 1e-6 relative per cell (§13 P5, owner 2026-10-18; tighter than the §12 ± 5 % band).
    const g = buildGrid(load(raw('office-floor')), 'L00', 1.0);
    const rows = fixture('syntax/office-floor.depthmapx.csv').trim().split(/\r?\n/);
    const head = rows[0].split(',');
    const cx = head.indexOf('x'), cy = head.indexOf('y'), ch = head.indexOf('Visual Integration [HH]');
    expect([cx, cy, ch].every((c) => c >= 0)).toBe(true);

    const hh = vga(g);
    expect(hh).toBeInstanceOf(Float32Array);
    expect(hh.length).toBe(g.nx * g.ny);
    expect(g.walkable.reduce((s, w) => s + w, 0)).toBe(rows.length - 1); // 480 walkable cells = 480 reference cells

    const seen = new Set<number>(), bad: string[] = [];
    for (const row of rows.slice(1)) {
      const c = row.split(',').map(Number);
      const x = c[cx], y = c[cy], ref = c[ch];
      const i = Math.floor((y - g.y0) / g.cell) * g.nx + Math.floor((x - g.x0) / g.cell);
      const [px, py] = centre(g, i);
      expect(Math.abs(px - x) + Math.abs(py - y), `cell centre for (${x}, ${y})`).toBeLessThanOrEqual(1e-6);
      expect(g.walkable[i], `(${x}, ${y}) walkable`).toBe(1);
      seen.add(i);
      const err = Math.abs(hh[i] - ref) / ref;
      if (!(err <= 1e-6)) bad.push(`(${x}, ${y}): vga ${hh[i]} vs depthmapX ${ref} (${(err * 100).toFixed(2)} %)`);
    }
    expect(seen.size).toBe(480);
    expect(bad, bad.slice(0, 10).join('; ')).toEqual([]);
  });

  it('graph.depth_equals_hand_count', () => {
    // Step depth over the RoomGraph as built (rooms + stop nodes + outside nodes), hand-counted in
    // fixtures/syntax/graph-depth.json. graphDepth(graph)[a][b] = edges on the shortest path from a to b.
    const { cases } = JSON.parse(fixture('syntax/graph-depth.json')).meta as {
      cases: { plan: string; node_count: number; depth_from: Record<string, Record<string, number>>; total_depth: Record<string, number> }[];
    };
    for (const c of cases) {
      const graph = buildSpatial(load(raw(c.plan))).graph;
      const ids = graph.nodes.map((n) => n.id);
      expect(ids.length, `${c.plan} node count`).toBe(c.node_count);
      const depth = graphDepth(graph);
      for (const [root, row] of Object.entries(c.depth_from)) {
        expect(Object.keys(row).sort(), `${c.plan}: hand row from ${root} covers every other node`).toEqual(ids.filter((id) => id !== root).sort());
        expect(depth[root][root], `${c.plan} ${root} → itself`).toBe(0);
        for (const [to, d] of Object.entries(row)) {
          expect(depth[root][to], `${c.plan} ${root} → ${to}`).toBe(d);
          expect(depth[to][root], `${c.plan} ${to} → ${root}`).toBe(d);
        }
        expect(ids.reduce((s, id) => s + depth[root][id], 0), `${c.plan} total depth from ${root}`).toBe(c.total_depth[root]);
      }
    }
  });
});
