// Shared cell-grid painter for the accumulator layers (walk grid, ready.levels) and the VGA overlay (1 m grid).
// Cell (i, j) covers x0 + i·cell … x0 + (i+1)·cell, y0 + j·cell … (index = j·cols + i, sim-core grid.ts).
import { toScreen, type View } from '../view/transform';

export interface CellGrid { x0: number; y0: number; cell: number; cols: number; rows: number }

/** Paint one RGBA colour per cell (null = transparent) as a nearest-neighbour bitmap under the view transform. */
export function paintCells(ctx: CanvasRenderingContext2D, v: View, g: CellGrid, colourOf: (i: number) => [number, number, number] | null, alpha = 0.85, interpolate = false) {
  if (!g.cols || !g.rows) return;
  const img = new ImageData(g.cols, g.rows);
  for (let j = 0; j < g.rows; j++) for (let i = 0; i < g.cols; i++) {
    const c = colourOf(j * g.cols + i);
    if (!c) continue;
    const o = 4 * ((g.rows - 1 - j) * g.cols + i); // bitmap row 0 = top = highest y
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = Math.round(255 * alpha);
  }
  const off = new OffscreenCanvas(g.cols, g.rows);
  off.getContext('2d')!.putImageData(img, 0, 0);
  const [x, y] = toScreen(v, g.x0, g.y0 + g.rows * g.cell);
  ctx.save();
  ctx.imageSmoothingEnabled = interpolate;
  ctx.drawImage(off, x, y, g.cols * g.cell * v.scale, g.rows * g.cell * v.scale);
  ctx.restore();
}

const inside = (x: number, y: number, p: readonly (readonly [number, number])[] | number[][]) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** 1 where the cell centre is inside one of the polygons (rooms of the level), else 0. */
export function cellMask(g: CellGrid, polygons: (readonly (readonly [number, number])[] | number[][])[]): Uint8Array {
  const m = new Uint8Array(g.cols * g.rows);
  for (let j = 0; j < g.rows; j++) for (let i = 0; i < g.cols; i++) {
    const x = g.x0 + (i + 0.5) * g.cell, y = g.y0 + (j + 0.5) * g.cell;
    if (polygons.some((p) => inside(x, y, p))) m[j * g.cols + i] = 1;
  }
  return m;
}

/** Gaussian smoothing (σ = r / 2 cells, kernel radius r), then masked: a legible heat field from point-like
 *  accumulations (a desk is one cell). Cells outside the mask are cleared. Memoised on `key` when given. */
export function smooth(g: CellGrid, a: ArrayLike<number>, r: number, mask?: Uint8Array, key?: string): Float64Array {
  if (key) { const hit = cache.get(key); if (hit) return hit; }
  let out = Float64Array.from(a);
  if (r >= 1) {
    const s2 = 2 * (r / 2) ** 2, w: number[] = [];
    for (let k = -r; k <= r; k++) w.push(Math.exp(-(k * k) / s2));
    const tot = w.reduce((p, q) => p + q, 0);
    const pass = (src: Float64Array, dx: number, dy: number) => {
      const dst = new Float64Array(src.length);
      for (let j = 0; j < g.rows; j++) for (let i = 0; i < g.cols; i++) {
        let s = 0;
        for (let k = -r; k <= r; k++) { const ii = i + k * dx, jj = j + k * dy; if (ii >= 0 && jj >= 0 && ii < g.cols && jj < g.rows) s += w[k + r] * src[jj * g.cols + ii]; }
        dst[j * g.cols + i] = s / tot;
      }
      return dst;
    };
    out = pass(pass(out, 1, 0), 0, 1);
  }
  if (mask) for (let i = 0; i < out.length; i++) if (!mask[i]) out[i] = 0;
  if (key) { cache.set(key, out); if (cache.size > 24) cache.delete(cache.keys().next().value!); }
  return out;
}
const cache = new Map<string, Float64Array>();

/** Value at quantile q of the positive entries (scale cap that one hot cell cannot flatten). */
export function positiveQuantile(a: ArrayLike<number>, q: number): number {
  const pos: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] > 0) pos.push(a[i]);
  if (!pos.length) return 0;
  pos.sort((x, y) => x - y);
  return pos[Math.min(pos.length - 1, Math.floor(q * (pos.length - 1)))];
}
