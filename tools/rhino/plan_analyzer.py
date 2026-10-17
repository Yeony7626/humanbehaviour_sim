"""Plan analyzer stub (Phase 1, spec §14): Rhino drawing -> plan.json (contract 1, spec §1).

Run inside Rhino (Python, rhinoscriptsyntax), e.g. through the Rhino MCP `run_python` tool.

Drawing convention (assumption, to be agreed with Yeony):
  layer  <LEVEL>::Rooms      closed planar curves, one per room
  layer  <LEVEL>::Labels     text objects; a label belongs to the room containing its insertion point
  layer  <LEVEL>::Doors      lines on room boundaries
  layer  <LEVEL>::Entrances  lines on the outer wall (street doors); emitted as doors + entrances, equal shares
  layer  <LEVEL>::Elevators  points; object name = link id (same name on every level it serves)
  layer  <LEVEL>::Stairs     points; object name = link id (exactly two levels)
<LEVEL> is the string level id (e.g. "L00"); elevation = Z of the level's room curves.
A level named in GROUND is kind "ground", others "typical".

Tags, areas, capacity (occupant load) and door->room assignment are left to the TS loader:
it maps labels through the synonym table, derives area and NECB capacity, and finds door rooms by
containment. Entrance inference beyond the Entrances layer is the owner's part (build process P1).
"""
import json
import rhinoscriptsyntax as rs

GROUND = {"L00"}
SCALE = rs.UnitScale(4)  # model unit -> metres (4 = metres)


def xy(p):
    return [round(p[0] * SCALE, 4), round(p[1] * SCALE, 4)]


def sublayers(level, name):
    path = level + "::" + name
    return (rs.ObjectsByLayer(path) or []) if rs.IsLayer(path) else []


def polygon(curve):
    pts = rs.CurvePoints(rs.ConvertCurveToPolyline(curve, 0.1, 0.01, True) or curve)
    if rs.PointCompare(pts[0], pts[-1]):
        pts = pts[:-1]
    if rs.ClosedCurveOrientation(curve) == -1:  # clockwise -> make CCW
        pts = pts[::-1]
    return [xy(p) for p in pts]


def analyze(path):
    plan = {"schema_version": "1.0", "id": rs.DocumentName() or "rhino-plan",
            "source": {"kind": "rhino", "file": rs.DocumentPath()},
            "units": "m", "frame": "rhino-world-xy-zup",
            "levels": [], "rooms": [], "zones": [], "targets": [], "obstacles": [],
            "doors": [], "entrances": [], "service_points": [], "vertical_links": []}
    links = {}
    levels = [l for l in rs.LayerNames() if "::" not in l and rs.IsLayer(l + "::Rooms")]
    for lv in levels:
        curves = [c for c in sublayers(lv, "Rooms") if rs.IsCurveClosed(c) and rs.IsCurvePlanar(c)]
        if not curves:
            continue
        z = rs.CurveStartPoint(curves[0])[2] * SCALE
        plan["levels"].append({"id": lv, "elevation_m": z, "kind": "ground" if lv in GROUND else "typical"})
        labels = [(rs.TextObjectPoint(t), rs.TextObjectText(t)) for t in sublayers(lv, "Labels") if rs.IsText(t)]
        for i, c in enumerate(curves):
            room = {"id": "%s-r%d" % (lv, i), "level": lv, "polygon": polygon(c)}
            hit = [s for p, s in labels if rs.PointInPlanarClosedCurve(p, c) == 1]
            room["label"] = hit[0].strip() if hit else "unlabelled"
            plan["rooms"].append(room)
        for kind in ("Doors", "Entrances"):
            for i, d in enumerate(sublayers(lv, kind)):
                if not rs.IsLine(d):
                    continue
                did = "%s-%s%d" % (lv, kind[0].lower(), i)
                plan["doors"].append({"id": did, "level": lv, "segment": [xy(rs.CurveStartPoint(d)), xy(rs.CurveEndPoint(d))]})
                if kind == "Entrances":
                    plan["entrances"].append({"id": "e-" + did, "level": lv, "door": did, "kind": "street", "arrival_share": 0})
        for kind, typ in (("Elevators", "elevator"), ("Stairs", "stair")):
            for p in sublayers(lv, kind):
                if rs.IsPoint(p):
                    lid = rs.ObjectName(p) or "%s-%s" % (typ, lv)
                    links.setdefault(lid, {"id": lid, "level": lv, "type": typ, "stops": []})["stops"].append(
                        {"level": lv, "point": xy(rs.PointCoordinates(p))})
    for link in links.values():
        if link["type"] == "elevator":
            link["elevator"] = {"car_capacity": 13}  # A: interval from the run preset
        else:
            link["stair"] = {"width_m": 1.2}  # A
        plan["vertical_links"].append(link)
    n = len(plan["entrances"])
    for e in plan["entrances"]:
        e["arrival_share"] = 1.0 / n
    with open(path, "w") as f:
        json.dump(plan, f, indent=2)
    return path


if __name__ == "__main__":
    out = rs.SaveFileName("Export plan.json", "JSON (*.json)|*.json||")
    if out:
        print("wrote", analyze(out))
