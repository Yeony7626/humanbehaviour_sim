import { canonicalJson, pointInPolygon, polygonArea, type Plan, type Pt } from '@behavior-sim/sim-core';

const number = (n: number) => Number(n.toFixed(3));
const point = (p: Pt) => `(${p.join(', ')})`;
type Located = { id: string; level: string; polygon?: Pt[]; segment?: [Pt, Pt]; point?: Pt; room?: string; name?: string; label?: string; height_m?: number; thickness_m?: number; capacity?: number; area_m2?: number; type?: string; category?: string };

function describe(item: Located, plan: Plan): string {
  const points = item.polygon ?? item.segment ?? (item.point ? [item.point] : []);
  const centre: Pt | null = points.length ? [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length] : null;
  const rooms = item.room ? plan.rooms.filter(r => r.id === item.room) : centre ? plan.rooms.filter(r => r.level === item.level && pointInPolygon(centre, r.polygon)) : [];
  const location = rooms.length ? ` · ${rooms.map(r => `${r.label ?? r.id} [${r.id}]`).join(', ')}` : '';
  const size = item.segment ? `${number(Math.hypot(item.segment[1][0] - item.segment[0][0], item.segment[1][1] - item.segment[0][1]))} m long; endpoints ${item.segment.map(point).join(' → ')}`
    : item.polygon ? `${number(Math.max(...points.map(p => p[0])) - Math.min(...points.map(p => p[0])))} × ${number(Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1])))} m XY bounds; ${number(polygonArea(item.polygon))} m² footprint; vertices ${points.map(point).join(' ')}`
    : item.point ? `at ${point(item.point)} m` : 'no footprint';
  return `${item.name ?? item.label ?? item.category ?? item.type ?? 'Object'} [${item.id}] · level ${item.level}${location} · ${size}${item.height_m !== undefined ? `; height ${item.height_m} m` : ''}${item.thickness_m !== undefined ? `; drawn thickness ${item.thickness_m} m` : ''}${item.capacity !== undefined ? `; modelled capacity ${item.capacity}` : ''}`;
}

/** Receipt derived from actual plan differences, not the suggested move's marketing label. */
export function geometryReceipt(base: Plan, proposed: Plan): string[] {
  const lines: string[] = [];
  for (const [key, noun] of [['obstacles', 'furniture / obstacle'], ['rooms', 'room'], ['doors', 'threshold'], ['targets', 'modelled destination'], ['zones', 'zone']] as const) {
    const before = new Map<string, Located>(base[key].map(item => [item.id, item]));
    const after = new Map<string, Located>(proposed[key].map(item => [item.id, item]));
    for (const [id, item] of before) {
      const next = after.get(id);
      if (!next) lines.push(`Removed ${noun}: ${describe(item, base)}.`);
      else if (canonicalJson(item) !== canonicalJson(next)) lines.push(`Changed ${noun}: ${describe(item, base)} → ${describe(next, proposed)}.`);
    }
    for (const [id, item] of after) if (!before.has(id)) lines.push(`Added ${noun}: ${describe(item, proposed)}.`);
  }
  return lines.length ? lines : ['No changed geometry or modelled destinations.'];
}
