// Density grid (spec §7, §5): 1 m cells aligned to the walk-grid origin; ρ at an actor = others in the 3 × 3 block ÷
// walkable area of the block (self excluded, A). Speed reads the grid of the previous step (`prev`); admission reads the
// live count, so no cell ever holds more than ⌊cap × walkable area⌋ actors (corridor cap 5.4 P/m², S5).
import type { RunConfig } from '../config';
import type { WalkGrid } from '../spatial/grid';

export interface DensityGrid {
  x0: number; y0: number; cell: number; nx: number; ny: number;
  /** Walkable m² per cell (walk-grid cells whose centre lies in the density cell). */
  area: Float64Array;
  /** Live actor count (updated as actors move in step 2) and the copy taken in the world pass of the previous step. */
  count: Int32Array; prev: Int32Array;
}

export function buildDensity(g: WalkGrid, cell: number): DensityGrid {
  const nx = Math.max(1, Math.ceil((g.nx * g.cell) / cell)), ny = Math.max(1, Math.ceil((g.ny * g.cell) / cell));
  const area = new Float64Array(nx * ny), a = g.cell * g.cell;
  for (let iy = 0; iy < g.ny; iy++)
    for (let ix = 0; ix < g.nx; ix++) {
      if (!g.walkable[iy * g.nx + ix]) continue;
      const cx = Math.min(nx - 1, Math.floor(((ix + 0.5) * g.cell) / cell)), cy = Math.min(ny - 1, Math.floor(((iy + 0.5) * g.cell) / cell));
      area[cy * nx + cx] += a;
    }
  return { x0: g.x0, y0: g.y0, cell, nx, ny, area, count: new Int32Array(nx * ny), prev: new Int32Array(nx * ny) };
}

/**
 * Density cell of a point, −1 outside the grid. A point exactly on a cell's low edge (a door midpoint on a north or east
 * wall that lies on a 1 m grid line) whose floored cell has no walkable area belongs to the walkable cell below or left of
 * that edge (defect fix, housing build 2026-10-27: such a cell had cap 0, so the door could never be entered; A).
 */
export function dcell(d: DensityGrid, x: number, y: number): number {
  const fx = (x - d.x0) / d.cell, fy = (y - d.y0) / d.cell;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const ok = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < d.nx && cy < d.ny;
  if (!ok(ix, iy)) return -1;
  const i = iy * d.nx + ix;
  if (d.area[i] > 0 || (fx !== ix && fy !== iy)) return i;
  for (const [cx, cy] of [[fx === ix ? ix - 1 : ix, iy], [ix, fy === iy ? iy - 1 : iy], [fx === ix ? ix - 1 : ix, fy === iy ? iy - 1 : iy]])
    if ((cx !== ix || cy !== iy) && ok(cx, cy) && d.area[cy * d.nx + cx] > 0) return cy * d.nx + cx;
  return i;
}

/** ρ [P/m²] in the 3 × 3 block around cell i from the previous step's counts; `self` = 1 when the actor is counted in that block. */
export function blockRho(d: DensityGrid, i: number, self: number): number {
  if (i < 0) return 0;
  const cx = i % d.nx, cy = Math.floor(i / d.nx);
  let n = 0, A = 0;
  for (let y = cy - 1; y <= cy + 1; y++)
    for (let x = cx - 1; x <= cx + 1; x++) {
      if (x < 0 || y < 0 || x >= d.nx || y >= d.ny) continue;
      n += d.prev[y * d.nx + x]; A += d.area[y * d.nx + x];
    }
  return A > 0 ? Math.max(0, n - self) / A : 0;
}

/** Most actors cell i may hold: ⌊cap × walkable area⌋ (≥ 1 on any walkable cell so a narrow cell is never sealed, A). */
export const cellCap = (d: DensityGrid, i: number, capPerM2: number) => (d.area[i] > 0 ? Math.max(1, Math.floor(capPerM2 * d.area[i] + 1e-9)) : 0);

/**
 * Kladek / Weidmann speed factor v(ρ)/v0 = 1 − exp(−γ (1/ρ − 1/ρ_jam)) (S4 S5); 1 at ρ = 0, 0 at or above ρ_jam.
 * At ρ = 2 with v0 1.34, γ 1.913, ρ_jam 5.4: 1.34 × (1 − e^−0.6022) = 0.606 m/s (spec §2.1, D).
 */
export function kladekFactor(rho: number, k: RunConfig['parameters']['kladek']): number {
  if (rho <= 0) return 1;
  if (rho >= k.rho_jam) return 0;
  return 1 - Math.exp(-k.gamma * (1 / rho - 1 / k.rho_jam));
}

/** Fruin LOS class of an area per person [m²/p] against a band table {A: [lo, hi), …} (spec §2.1, S6). */
export function losClass(m2PerPerson: number, table: Record<string, [number, number]>): string {
  for (const [cls, [lo, hi]] of Object.entries(table)) if (m2PerPerson >= lo && m2PerPerson < hi) return cls;
  return m2PerPerson >= 0 ? 'F' : 'A';
}

/**
 * Stair speed factor (spec §2.1 `stair.los_factor`, S6): the band factor of 1/ρ on the stair table; band F falls
 * linearly from E's factor at the F/E boundary to 0 at `density.stair_cap`. ρ = 0 → band A.
 */
export function stairLosFactor(rho: number, p: RunConfig['parameters']): number {
  if (rho <= 0) return p.stair.los_factor.A ?? 1;
  const cls = losClass(1 / rho, p.los.stair);
  if (cls !== 'F') return p.stair.los_factor[cls] ?? 1;
  const rhoF = 1 / p.los.stair.F[1], cap = p.density.stair_cap; // F starts at 1 / 0.5 = 2 P/m²
  return Math.max(0, (p.stair.los_factor.E ?? 0.75) * (cap - rho) / (cap - rhoF));
}

/**
 * LOS class per walk-grid cell from the `density` accumulator (person-seconds per cell): mean ρ = s ÷ (cell² × window),
 * class = band of 1/ρ (A: the mean over the window; the time-weighted mode is the Phase 5 metric, spec §11). '' = never occupied.
 */
export function losClassGrid(personSeconds: Float64Array, cell_m: number, window_s: number, table: Record<string, [number, number]>): string[] {
  return Array.from(personSeconds, (s) => (s > 0 ? losClass((cell_m * cell_m * window_s) / s, table) : ''));
}
