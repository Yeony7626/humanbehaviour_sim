"""Plan analyzer (Phase 1 stub, spec §14; thresholds, grade levels and count lines: spec §11.3, owner 2026-10-22, D1-D10,
step 1): Rhino drawing -> plan.json (contract 1, spec §1).

Run inside Rhino (Python, rhinoscriptsyntax), e.g. through the Rhino MCP `run_python` tool. The threshold, grade-level,
count-line and opening-inference rules live in the pure-Python `thresholds.py` beside this file (standard library only,
tested outside Rhino: `py -3 -m unittest tools/rhino/test_thresholds.py`); this wrapper only reads the layers.

Drawing convention (assumption, to be agreed with Yeony):
  layer  <LEVEL>               layer user text grade=true: the level has a street at its floor (a sloped site has several)
  layer  <LEVEL>::Rooms        closed planar curves, one per room
  layer  <LEVEL>::Labels       text objects; a label belongs to the room containing its insertion point
  layer  <LEVEL>::Doors        lines on room boundaries (entries with no `kind`, as before)
  layer  <LEVEL>::Openings     lines: open boundary pieces (no leaf, no flow cap)
  layer  <LEVEL>::Glazed       lines: glazed boundary pieces (block walking, not sight)
  layer  <LEVEL>::HalfWalls    lines; object user text height_m
  layer  <LEVEL>::Steps        lines; object user text rise_m, optional length_m
  layer  <LEVEL>::Ramps        lines; object user text rise_m, optional length_m
  layer  <LEVEL>::Walls        wall centre lines; when present, every unwalled shared boundary stretch > 0.3 m is an opening
  layer  <LEVEL>::CountLines   lines: drawn counting lines (count_lines[])
  layer  <LEVEL>::Entrances    lines on the outer wall: doors + street entrances (on a ground or grade=true level), equal shares
  layer  <LEVEL>::Elevators    points; object name = link id (same name on every level it serves)
  layer  <LEVEL>::Stairs       points; object name = link id (exactly two levels)
<LEVEL> is the string level id (e.g. "L00"); elevation = Z of the level's room curves.
A level named in GROUND is kind "ground", others "typical". Object names become entity ids where given.

Tags, areas, capacity (occupant load) and door->room assignment are left to the TS loader: it maps labels through the
synonym table, derives area and NECB capacity, and finds threshold rooms by containment.
"""
import json
import os
import sys

import rhinoscriptsyntax as rs
import scriptcontext as sc

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else ".")
import thresholds  # noqa: E402

GROUND = {"L00"}
SCALE = rs.UnitScale(4)  # model unit -> metres (4 = metres)
LINE_LAYERS = ("Doors", "Openings", "Glazed", "HalfWalls", "Steps", "Ramps", "Walls", "CountLines")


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


def layer_user_text(name):
    i = sc.doc.Layers.FindByFullPath(name, -1)
    if i < 0:
        return {}
    layer = sc.doc.Layers[i]
    us = layer.GetUserStrings()
    return {k: us[k] for k in us.AllKeys} if us is not None else {}


def object_user_text(obj):
    keys = rs.GetUserText(obj) or []
    return {k: rs.GetUserText(obj, k) for k in keys}


def analyze(path):
    plan = {"schema_version": "1.0", "id": rs.DocumentName() or "rhino-plan",
            "source": {"kind": "rhino", "file": rs.DocumentPath()},
            "units": "m", "frame": "rhino-world-xy-zup",
            "levels": [], "rooms": [], "zones": [], "targets": [], "obstacles": [],
            "doors": [], "entrances": [], "service_points": [], "vertical_links": []}
    links = {}
    drawing = {"epsilon_m": 0.01, "ground": sorted(GROUND), "levels": []}
    entrance_lines = []
    levels = [l for l in rs.LayerNames() if "::" not in l and rs.IsLayer(l + "::Rooms")]
    for lv in levels:
        curves = [c for c in sublayers(lv, "Rooms") if rs.IsCurveClosed(c) and rs.IsCurvePlanar(c)]
        if not curves:
            continue
        z = rs.CurveStartPoint(curves[0])[2] * SCALE
        labels = [(rs.TextObjectPoint(t), rs.TextObjectText(t)) for t in sublayers(lv, "Labels") if rs.IsText(t)]
        rooms = []
        for i, c in enumerate(curves):
            room = {"id": rs.ObjectName(c) or "%s-r%d" % (lv, i), "level": lv, "polygon": polygon(c)}
            hit = [s for p, s in labels if rs.PointInPlanarClosedCurve(p, c) == 1]
            room["label"] = hit[0].strip() if hit else "unlabelled"
            plan["rooms"].append(room)
            rooms.append({"id": room["id"], "polygon": room["polygon"]})
        layers = {}
        for name in LINE_LAYERS:
            if not rs.IsLayer(lv + "::" + name):
                continue  # an absent layer is not drawn (no Walls layer: no opening inferred)
            entries = []
            for i, d in enumerate(sublayers(lv, name)):
                if not rs.IsLine(d):
                    continue
                entries.append({"id": rs.ObjectName(d) or "%s-%s%d" % (lv, name.lower(), i),
                                "line": [xy(rs.CurveStartPoint(d)), xy(rs.CurveEndPoint(d))],
                                "user_text": object_user_text(d)})
            layers[name] = entries
        drawing["levels"].append({"id": lv, "elevation_m": z, "user_text": layer_user_text(lv), "rooms": rooms, "layers": layers})
        for i, d in enumerate(sublayers(lv, "Entrances")):
            if rs.IsLine(d):
                entrance_lines.append((lv, rs.ObjectName(d) or "%s-e%d" % (lv, i), [xy(rs.CurveStartPoint(d)), xy(rs.CurveEndPoint(d))]))
        for kind, typ in (("Elevators", "elevator"), ("Stairs", "stair")):
            for p in sublayers(lv, kind):
                if rs.IsPoint(p):
                    lid = rs.ObjectName(p) or "%s-%s" % (typ, lv)
                    links.setdefault(lid, {"id": lid, "level": lv, "type": typ, "stops": []})["stops"].append(
                        {"level": lv, "point": xy(rs.PointCoordinates(p))})
    out = thresholds.analyze(drawing)
    plan["levels"] = out["levels"]
    plan["doors"] = out["doors"]
    if out["count_lines"]:
        plan["count_lines"] = out["count_lines"]
    street = {l["id"] for l in out["levels"] if l["kind"] == "ground" or l.get("grade")}
    for lv, did, seg in entrance_lines:
        plan["doors"].append({"id": did, "level": lv, "segment": seg})
        if lv in street:  # a street entrance on a ground or grade level; exit defaults true (§1.2)
            plan["entrances"].append({"id": "e-" + did, "level": lv, "door": did, "kind": "street", "arrival_share": 0})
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
