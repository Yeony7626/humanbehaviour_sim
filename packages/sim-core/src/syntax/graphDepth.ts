// Graph step depth (spec §6, §11): unweighted BFS over the RoomGraph as built — rooms, link stops and outside nodes.
import type { RoomGraph } from '../spatial/graph';

/** `[a][b]` = edges on the shortest path from a to b; `[a][a]` = 0; unreachable = Infinity (A). Edges are undirected. */
export function graphDepth(graph: RoomGraph): Record<string, Record<string, number>> {
  const ids = graph.nodes.map((n) => n.id);
  const nbr = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of graph.edges) {
    if (!nbr.has(e.a) || !nbr.has(e.b) || e.a === e.b) continue;
    nbr.get(e.a)!.push(e.b);
    nbr.get(e.b)!.push(e.a);
  }
  const out: Record<string, Record<string, number>> = {};
  for (const root of ids) {
    const row: Record<string, number> = Object.fromEntries(ids.map((id) => [id, Infinity]));
    row[root] = 0;
    const q = [root];
    for (let h = 0; h < q.length; h++) {
      const u = q[h];
      for (const v of nbr.get(u)!) if (row[v] === Infinity) { row[v] = row[u] + 1; q.push(v); }
    }
    out[root] = row;
  }
  return out;
}
