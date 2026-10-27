// Drawing-only traces from fixtures/plans/arch540-a-private-offices.overlay.png.
// Pixel frame: private-office source image; fixture registration is A = B + (-9, -2.5).
// Boxes, flight direction and landings are traced; tread counts are schematic.
// No up/down direction or stair elevations are inferred from this plan.
const point = (x, y) => [(x - 19.5) * 0.046679, (1311 - y) * 0.046679];
const rectangle = ([x0, y0, x1, y1]) => [point(x0, y1), point(x1, y1), point(x1, y0), point(x0, y0)];
const flight = (box, axis, steps) => ({ poly: rectangle(box), axis, steps });
export const stairs = [
  { id: 'st-1', room: 'L02-stair-w1', flights: [flight([440, 335, 493, 360], 'x', 11), flight([440, 362, 493, 386], 'x', 11)], landings: [[493, 335, 518, 386]].map(rectangle) },
  { id: 'st-2', room: 'L02-stair-w2', flights: [flight([445, 940, 500, 964], 'x', 11), flight([445, 967, 500, 993], 'x', 11)], landings: [[500, 940, 522, 993]].map(rectangle) },
  { id: 'st-3', room: 'L02-stair-ne', flights: [flight([800, 450, 836, 552], 'y', 18), flight([620, 399, 667, 432], 'x', 10), flight([625, 435, 673, 468], 'x', 10)], landings: [[800, 426, 836, 450], [800, 552, 836, 570]].map(rectangle) },
  { id: 'st-4', room: 'L02-stair-se', flights: [flight([800, 770, 836, 881], 'y', 19), flight([625, 883, 674, 905], 'x', 10), flight([620, 908, 667, 930], 'x', 10)], landings: [[800, 755, 836, 770], [800, 881, 836, 903]].map(rectangle) },
];
export const lifts = [
  ...[405, 464, 523].map((x, i) => ({ id: `el-a${i + 1}`, box: [x, 588, x + 45, 626], room: 'L02-elev-lobby', front: 31.905, stopX: [19.021, 21.799, 24.530][i], north: true })),
  ...[405, 464, 523].map((x, i) => ({ id: `el-b${i + 1}`, box: [x, 700, x + 45, 738], room: 'L02-elev-lobby', front: 28.614, stopX: [19.021, 21.799, 24.530][i], north: false })),
  { id: 'el-service', box: [405, 770, 450, 806], room: 'L02-copy-support', front: 23.433, stopX: 19.021, north: true },
].map(({ box, front, stopX, north, ...rest }) => {
  const poly = rectangle(box), door = [[stopX - 0.53, front], [stopX + 0.53, front]];
  const back = north ? poly[2][1] : poly[0][1], x0 = poly[0][0], x1 = poly[1][0];
  return { ...rest, poly, door, center: [(x0 + x1) / 2, (poly[0][1] + poly[2][1]) / 2], walls: [
    { a: [x0, front], b: [x0, back], ext: false },
    { a: [x0, back], b: [x1, back], ext: false },
    { a: [x1, back], b: [x1, front], ext: false },
  ] };
});
export function cutLiftOpenings(walls) {
  return walls.flatMap(w => {
    const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], length = Math.hypot(dx, dy), ux = dx / length, uy = dy / length;
    const gaps = lifts.flatMap(({ door }) => {
      const p = door.map(([x, y]) => [(x - w.a[0]) * ux + (y - w.a[1]) * uy, Math.abs((x - w.a[0]) * uy - (y - w.a[1]) * ux)]);
      const start = Math.max(0, Math.min(p[0][0], p[1][0])), end = Math.min(length, Math.max(p[0][0], p[1][0]));
      return p.every(q => q[1] < 0.02) && end > start ? [[start, end]] : [];
    }).sort((a, b) => a[0] - b[0]);
    const pieces = [], at = t => [w.a[0] + ux * t, w.a[1] + uy * t];
    let start = 0;
    for (const [a, b] of gaps) { if (a > start + 0.01) pieces.push({ ...w, a: at(start), b: at(a), cutA: start > 0, cutB: true }); start = Math.max(start, b); }
    if (start < length - 0.01) pieces.push({ ...w, a: at(start), b: w.b, cutA: start > 0, cutB: w.cutB });
    return pieces;
  });
}
