// VGA (spec §7, §11): visibility graph on a 1.0 m grid and depthmapX "Visual Integration [HH]" (global, radius n).
// Pure computation; the browser runs it in packages/ui/src/analysis/vgaWorker.ts, never in the sim worker.
import { centre, lineOfSight, type WalkGrid } from '../spatial/grid';

/**
 * One HH value per grid cell (index iy × nx + ix). Nodes = walkable cells; i sees j iff the segment between the two cell
 * centres crosses no wall (room boundaries minus door segments, plus obstacle edges — `grid.walls`). Visual depth = BFS
 * steps on that graph; per node, k = nodes in its visual component, MD = Σ depth / (k − 1), RA = 2(MD − 1)/(k − 2),
 * D_k = 2(k(log₂((k + 2)/3) − 1) + 1)/((k − 1)(k − 2)), HH = D_k / RA (depthmapX). Non-walkable cells and nodes whose
 * HH is undefined (k < 3, or RA = 0: every node in view) are NaN (A).
 */
export function vga(grid: WalkGrid): Float32Array {
  const n = grid.nx * grid.ny;
  const out = new Float32Array(n).fill(NaN);
  const ids: number[] = [];
  for (let i = 0; i < n; i++) if (grid.walkable[i]) ids.push(i);
  const m = ids.length;
  const pts = ids.map((i) => centre(grid, i));
  // Symmetric visibility adjacency (compact node indices).
  const adj: number[][] = Array.from({ length: m }, () => []);
  for (let a = 0; a < m; a++)
    for (let b = a + 1; b < m; b++)
      if (lineOfSight(grid, pts[a], pts[b])) { adj[a].push(b); adj[b].push(a); }

  const depth = new Int32Array(m), queue = new Int32Array(m);
  for (let s = 0; s < m; s++) {
    depth.fill(-1);
    depth[s] = 0;
    let head = 0, tail = 0, total = 0, k = 1;
    queue[tail++] = s;
    while (head < tail) {
      const u = queue[head++], du = depth[u] + 1;
      for (const v of adj[u]) if (depth[v] < 0) { depth[v] = du; total += du; k++; queue[tail++] = v; }
    }
    if (k < 3) continue;
    const md = total / (k - 1), ra = (2 * (md - 1)) / (k - 2);
    if (!(ra > 0)) continue;
    const dk = (2 * (k * (Math.log2((k + 2) / 3) - 1) + 1)) / ((k - 1) * (k - 2));
    out[ids[s]] = dk / ra;
  }
  return out;
}
