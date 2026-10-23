"""Thresholds, grade levels and count lines from a Rhino drawing (spec §11.3 "Rhino analyzer"; owner 2026-10-22, D1-D10, step 1).

Pure Python, standard library only (no rhinoscriptsyntax), so it runs and is tested outside Rhino. plan_analyzer.py (inside
Rhino) reads the layers into the plain-data drawing below and calls `analyze`.

Input (fixtures/rhino/threshold-lines.json meta.format):
  { epsilon_m, ground: [level ids in the GROUND set], levels: [
      { id, elevation_m, user_text: {key: str},            # the level layer's user text
        rooms: [{ id, polygon: [[x, y], ...] }],            # counter-clockwise, not closed
        layers: { <name>: [{ id, line: [[x1, y1], [x2, y2]], user_text?: {key: str} }] } } ] }
  Layer names: Doors, Openings, Glazed, HalfWalls, Steps, Ramps, Walls, CountLines. An absent key = no such layer.

Output: { levels: [{id, elevation_m, kind, grade?}], doors: [...], count_lines: [...] }
  - Doors-layer line -> a door entry with NO "kind" (as before thresholds);
  - Openings / Glazed / HalfWalls / Steps / Ramps -> kind opening / glazed / half / steps / ramp, user-text fields as
    numbers (HalfWalls height_m; Steps / Ramps rise_m, length_m; Ramps speed_factor; Glazed see_through / transmission);
  - opening inference (only on a level with a Walls layer): every maximal stretch of boundary shared by two room curves
    that lies within epsilon of no wall line and no threshold line, and is longer than 0.3 m (A), -> kind "opening";
  - a level whose user text has grade=true -> "grade": true; a level in the GROUND set -> kind "ground".
"""
import math

MIN_OPENING_M = 0.3  # A (spec §15.8): shorter unwalled gaps are drafting slop, not openings

THRESHOLD_LAYERS = (
    ("Doors", None),
    ("Openings", "opening"),
    ("Glazed", "glazed"),
    ("HalfWalls", "half"),
    ("Steps", "steps"),
    ("Ramps", "ramp"),
)
# User-text fields read per kind (numbers unless listed in TEXT_FIELDS).
KIND_FIELDS = {
    None: (),
    "opening": (),
    "glazed": ("see_through", "transmission"),
    "half": ("height_m",),
    "steps": ("rise_m", "length_m"),
    "ramp": ("rise_m", "length_m", "speed_factor"),
}
TEXT_FIELDS = {"see_through"}


def _num(v):
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    return float(str(v).strip())


def _truthy(v):
    return str(v).strip().lower() in ("true", "1", "yes")


def _pt(p):
    return [float(p[0]), float(p[1])]


def _dist_point_seg(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def _edges(poly):
    n = len(poly)
    return [(poly[i], poly[(i + 1) % n]) for i in range(n)]


def _shared_stretches(rooms, eps):
    """Maximal stretches shared by two room curves, as point pairs: per room pair, the overlaps of collinear edges
    (within eps), merged along each line where they touch (a polygon may have collinear consecutive vertices)."""
    out = []
    for i in range(len(rooms)):
        for j in range(i + 1, len(rooms)):
            pieces = []  # (origin, ux, uy, lo, hi)
            for (p, q) in _edges(rooms[i]["polygon"]):
                L = math.hypot(q[0] - p[0], q[1] - p[1])
                if L <= eps:
                    continue
                ux, uy = (q[0] - p[0]) / L, (q[1] - p[1]) / L
                for (r, s) in _edges(rooms[j]["polygon"]):
                    if abs((r[0] - p[0]) * uy - (r[1] - p[1]) * ux) > eps or abs((s[0] - p[0]) * uy - (s[1] - p[1]) * ux) > eps:
                        continue
                    t0 = (r[0] - p[0]) * ux + (r[1] - p[1]) * uy
                    t1 = (s[0] - p[0]) * ux + (s[1] - p[1]) * uy
                    lo, hi = max(0.0, min(t0, t1)), min(L, max(t0, t1))
                    if hi - lo > eps:
                        pieces.append(((p[0] + lo * ux, p[1] + lo * uy), (p[0] + hi * ux, p[1] + hi * uy)))
            # merge collinear pieces that touch or overlap
            merged = True
            while merged:
                merged = False
                for x in range(len(pieces)):
                    for y in range(x + 1, len(pieces)):
                        a, b = pieces[x]
                        c, d = pieces[y]
                        if _dist_point_seg(c, a, b) <= eps or _dist_point_seg(d, a, b) <= eps or _dist_point_seg(a, c, d) <= eps:
                            L = math.hypot(b[0] - a[0], b[1] - a[1])
                            ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
                            if abs((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) > eps or abs((d[0] - a[0]) * uy - (d[1] - a[1]) * ux) > eps:
                                continue
                            ts = [0.0, L, (c[0] - a[0]) * ux + (c[1] - a[1]) * uy, (d[0] - a[0]) * ux + (d[1] - a[1]) * uy]
                            lo, hi = min(ts), max(ts)
                            pieces[x] = ((a[0] + lo * ux, a[1] + lo * uy), (a[0] + hi * ux, a[1] + hi * uy))
                            del pieces[y]
                            merged = True
                            break
                    if merged:
                        break
            out.extend(pieces)
    return out


def _covered_interval(a, b, seg, eps):
    """Parameter interval [t0, t1] (metres along a->b) of the points of a-b within eps of `seg`, or None. Exact for a
    convex distance function: ternary search for the closest point, bisection for the two ends."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    f = lambda t: _dist_point_seg((a[0] + t * ux, a[1] + t * uy), seg[0], seg[1])
    lo, hi = 0.0, L
    for _ in range(200):
        m1, m2 = lo + (hi - lo) / 3, hi - (hi - lo) / 3
        if f(m1) <= f(m2):
            hi = m2
        else:
            lo = m1
    tm = (lo + hi) / 2
    if f(tm) > eps:
        return None

    def edge(inside, outside):
        if f(outside) <= eps:
            return outside
        for _ in range(200):
            mid = (inside + outside) / 2
            if f(mid) <= eps:
                inside = mid
            else:
                outside = mid
        return inside

    return (edge(tm, 0.0), edge(tm, L))


def _uncovered(a, b, lines, eps):
    """Stretches of a-b (as point pairs) within eps of no line."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    cov = [iv for iv in (_covered_interval(a, b, s, eps) for s in lines) if iv]
    cov.sort()
    out, t = [], 0.0
    for (c0, c1) in cov:
        if c0 > t:
            out.append((t, c0))
        t = max(t, c1)
    if t < L:
        out.append((t, L))
    ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    return [((a[0] + t0 * ux, a[1] + t0 * uy), (a[0] + t1 * ux, a[1] + t1 * uy)) for (t0, t1) in out]


def analyze(doc):
    eps = float(doc.get("epsilon_m", 0.01))
    ground = set(doc.get("ground", []))
    levels, doors, count_lines = [], [], []
    used = set()
    for lv in doc.get("levels", []):
        for name, _k in THRESHOLD_LAYERS + (("CountLines", None), ("Walls", None)):
            for e in lv.get("layers", {}).get(name, []):
                used.add(e["id"])
    for lv in doc.get("levels", []):
        lid = lv["id"]
        out = {"id": lid, "elevation_m": float(lv["elevation_m"]), "kind": "ground" if lid in ground else "typical"}
        if _truthy(lv.get("user_text", {}).get("grade", "")):
            out["grade"] = True
        levels.append(out)
        layers = lv.get("layers", {})
        drawn = []
        for name, kind in THRESHOLD_LAYERS:
            for e in layers.get(name, []):
                seg = [_pt(e["line"][0]), _pt(e["line"][1])]
                d = {"id": e["id"], "level": lid, "segment": seg}
                if kind is not None:
                    d["kind"] = kind
                ut = e.get("user_text") or {}
                for f in KIND_FIELDS[kind]:
                    if f in ut:
                        d[f] = str(ut[f]).strip() if f in TEXT_FIELDS else _num(ut[f])
                doors.append(d)
                drawn.append(seg)
        for e in layers.get("CountLines", []):
            count_lines.append({"id": e["id"], "level": lid, "segment": [_pt(e["line"][0]), _pt(e["line"][1])]})
        if "Walls" not in layers:
            continue  # no Walls layer: nothing inferred, so existing drawings export as before
        walls = [[_pt(w["line"][0]), _pt(w["line"][1])] for w in layers["Walls"]]
        n = 0
        for (a, b) in _shared_stretches(lv.get("rooms", []), eps):
            for (p, q) in _uncovered(a, b, walls + drawn, eps):
                if math.hypot(q[0] - p[0], q[1] - p[1]) > MIN_OPENING_M:
                    while True:
                        n += 1
                        oid = "%s-opening-%d" % (lid, n)
                        if oid not in used:
                            break
                    used.add(oid)
                    doors.append({"id": oid, "level": lid, "segment": [[p[0], p[1]], [q[0], q[1]]], "kind": "opening"})
    return {"levels": levels, "doors": doors, "count_lines": count_lines}
