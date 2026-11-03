"""Pure conversion of detached native geometry into the existing plan contract.

No Rhino imports, document writes, timestamps or credentials belong in this module.
Coordinates in the input use the document's units; explicit *_m user text is metres.
"""
import copy
import hashlib
import json
import math

try:
    from .. import thresholds
except ImportError:  # package imported from tools/rhino by the Rhino startup script
    import thresholds

PROTOCOL = "behavior-sim-rhino/1"
MAX_OBJECTS = 20000
MAX_VERTICES = 4096
LINE_LAYERS = ("Doors", "Openings", "Glazed", "HalfWalls", "Steps", "Ramps", "Walls", "CountLines")


class BridgeError(Exception):
    def __init__(self, code, message, status=422, details=None):
        super().__init__(message)
        self.code, self.message, self.status, self.details = code, message, status, details or []

    def payload(self):
        error = {"code": self.code, "message": self.message}
        if self.details: error["details"] = self.details
        return {"error": error}


def diagnostic(code, message, ids=None, severity="warning"):
    out = {"severity": severity, "code": code, "message": message}
    if ids: out["objectIds"] = ids
    return out


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def number(value, field, positive=False):
    try:
        result = float(value)
    except (ValueError, TypeError):
        raise BridgeError("INVALID_MODEL", "%s must be a finite number." % field)
    if isinstance(value, bool) or not math.isfinite(result) or positive and result <= 0:
        raise BridgeError("INVALID_MODEL", "%s must be %sfinite." % (field, "positive and " if positive else ""))
    return result


def _identity(source):
    doc = source.get("document") or {}
    if not all(isinstance(doc.get(k), str) and doc[k] for k in ("id", "name", "unitSystem")):
        raise BridgeError("DOCUMENT_CLOSED", "The connected Rhino document is no longer available.", 409)
    return {k: doc[k] for k in ("id", "name", "unitSystem")}


def _scale(source):
    if source["document"].get("unitSystem", "").lower() in ("none", "unset", "customunits", "custom"):
        raise BridgeError("UNKNOWN_UNITS", "Set standard Rhino document units before syncing.")
    return number(source.get("scaleToMetres"), "Document unit conversion", True)


def _objects(floor, layer):
    return sorted(floor.get("layers", {}).get(layer, []), key=lambda obj: obj["id"])


def materialize_floor(floor, scale):
    if "sectionData" not in floor: return floor
    from .solid_plan import reconstruct
    return reconstruct(floor, scale)


def _point(point, scale, label):
    if not isinstance(point, (list, tuple)) or len(point) not in (2, 3):
        raise BridgeError("INVALID_MODEL", "%s needs a native point." % label)
    return [round(number(coordinate, label) * scale, 8) for coordinate in point]


def _floor_point(point, scale, label, elevation):
    result = _point(point, scale, label)
    if len(result) == 3 and abs(result[2] - elevation) > .01:
        raise BridgeError("INVALID_MODEL", "%s is not on its floor elevation." % label)
    return result[:2]


def _polygon(obj, scale, elevation=None):
    raw = obj.get("polygon", [])
    if not 3 <= len(raw) <= MAX_VERTICES:
        raise BridgeError("INVALID_MODEL", "%s needs a closed footprint with 3–%d vertices." % (obj["id"], MAX_VERTICES))
    xyz = [_point(p, scale, obj["id"]) for p in raw]
    z = [p[2] for p in xyz if len(p) == 3]
    if z and max(z) - min(z) > .001:
        raise BridgeError("INVALID_MODEL", "%s is not a horizontal planar outline." % obj["id"])
    if elevation is not None and z and abs(z[0] - elevation) > .01:
        raise BridgeError("INVALID_MODEL", "%s is not on its floor elevation." % obj["id"])
    points = [p[:2] for p in xyz]
    if points[0] == points[-1]: points.pop()
    if len(points) < 3 or any(points[i] == points[(i + 1) % len(points)] for i in range(len(points))):
        raise BridgeError("INVALID_MODEL", "%s has repeated or missing outline vertices." % obj["id"])
    area = sum(p[0] * points[(i + 1) % len(points)][1] - p[1] * points[(i + 1) % len(points)][0] for i, p in enumerate(points)) / 2
    if abs(area) <= .0001:
        raise BridgeError("INVALID_MODEL", "%s has no usable footprint area." % obj["id"])
    if area < 0: points.reverse()
    # Keep the start vertex stable even if Rhino changes its closed-curve seam.
    first = min(range(len(points)), key=lambda i: (points[i][0], points[i][1]))
    return points[first:] + points[:first]


def _inside(point, polygon):
    x, y = point[:2]; hit = False
    for i, a in enumerate(polygon):
        b = polygon[(i + 1) % len(polygon)]
        if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]: hit = not hit
    return hit


def _integer(value, field, minimum=0):
    result = number(value, field)
    if result < minimum or not result.is_integer(): raise BridgeError("INVALID_MODEL", "%s must be a whole number of at least %d." % (field, minimum))
    return int(result)


def _bool(value):
    return str(value).lower().strip() in ("true", "1", "yes")


def build_status(source):
    doc = _identity(source)
    diagnostics = copy.deepcopy(source.get("diagnostics", []))
    try: scale = _scale(source)
    except BridgeError as error:
        scale = None; diagnostics.append(diagnostic(error.code, error.message, severity="error"))
    floors = []
    for floor in sorted(source.get("floors", []), key=lambda f: (f.get("elevation", 0), f["id"])):
        if scale is not None:
            try: floor = materialize_floor(floor, scale)
            except BridgeError as error:
                diagnostics.append(diagnostic(error.code,error.message,error.details,severity="error"))
        floors.append({"id": floor["id"], "name": floor["name"], "elevationM": number(floor.get("elevation", 0), "Floor elevation") * (scale or 1),
                       "roomCount": len(_objects(floor, "Rooms")), "furnitureCount": len(_objects(floor, "Furniture"))})
    if (not floors or not any(floor["roomCount"] for floor in floors)) and not any(d["severity"]=="error" for d in diagnostics):
        diagnostics.append(diagnostic("NO_MAPPED_FLOORS", "No room outlines were found. Organise closed horizontal room curves on <floor>::Rooms layers.", severity="error"))
    return {"protocol": PROTOCOL, "application": "Rhino", "applicationVersion": source.get("applicationVersion", "8"),
            "document": doc, "floors": floors, "ready": bool(floors) and scale is not None and not any(d["severity"] == "error" for d in diagnostics), "diagnostics": diagnostics}


def build_snapshot(source, document_id, level_id):
    doc = _identity(source)
    if doc["id"] != document_id: raise BridgeError("DOCUMENT_CHANGED", "The Rhino document changed. Reconnect before syncing.", 409)
    floor = next((floor for floor in source.get("floors", []) if floor["id"] == level_id), None)
    if floor is None: raise BridgeError("UNKNOWN_LEVEL", "The selected floor no longer exists. Refresh the floor list.", 404)
    scale = _scale(source)
    floor = materialize_floor(floor, scale)
    elevation = number(floor.get("elevation", 0), "Floor elevation") * scale
    diagnostics = copy.deepcopy(source.get("diagnostics", [])) + copy.deepcopy(floor.get("diagnostics", []))
    errors = [d["message"] for d in diagnostics if d.get("severity") == "error"]
    if errors: raise BridgeError("INVALID_MODEL", "Correct the marked Rhino geometry before syncing.", details=errors)
    count = sum(len(items) for items in floor.get("layers", {}).values())
    if count > MAX_OBJECTS: raise BridgeError("MODEL_TOO_LARGE", "Select a smaller floor; the connector accepts at most %d mapped objects." % MAX_OBJECTS, 413)
    ids = [obj.get("id") for items in floor.get("layers", {}).values() for obj in items]
    if any(not isinstance(i, str) or not i for i in ids) or len(set(ids)) != len(ids):
        raise BridgeError("INVALID_MODEL", "Native objects need unique, stable identifiers.")
    rooms = []
    labels = _objects(floor, "Labels")
    for obj in _objects(floor, "Rooms"):
        polygon = _polygon(obj, scale, elevation)
        ut = obj.get("userText", {})
        label = obj.get("name") or next((label.get("text", "") for label in labels if _inside(_point(label["point"], scale, label["id"]), polygon)), "Unlabelled room")
        room = {"id": obj["id"], "level": level_id, "polygon": polygon, "label": label}
        if "tag" in ut: room["tag"] = str(ut["tag"]).strip()
        if "capacity" in ut: room["capacity"] = _integer(ut["capacity"], "Room capacity")
        if "access" in ut: room["access"] = ut["access"]
        if "bedrooms" in ut: room["unit"] = {"bedrooms": _integer(ut["bedrooms"], "Bedroom count")}
        rooms.append(room)
    if not rooms: raise BridgeError("NO_ROOMS", "The selected floor needs closed horizontal room outlines.")
    ut_floor = floor.get("userText", {})
    kind = ut_floor.get("kind") or ("ground" if floor["name"] == "L00" else "typical")
    if kind not in ("ground", "typical", "parkade", "roof"): raise BridgeError("INVALID_MODEL", "Floor kind must be ground, typical, parkade or roof.")
    layers = {}
    for layer in LINE_LAYERS:
        if layer not in floor.get("layers", {}): continue
        entries = []
        for obj in _objects(floor, layer):
            line = obj.get("line", [])
            if len(line) != 2: raise BridgeError("INVALID_MODEL", "%s must be a straight line." % obj["id"])
            points = [_point(p, scale, obj["id"]) for p in line]
            if any(len(p) == 3 and abs(p[2] - elevation) > .01 for p in points): raise BridgeError("INVALID_MODEL", "%s is not on its floor elevation." % obj["id"])
            entries.append({"id": obj["id"], "line": [p[:2] for p in points], "user_text": obj.get("userText", {})})
        layers[layer] = entries
    try:
        boundaries = thresholds.analyze({"epsilon_m": .01, "ground": [level_id] if kind == "ground" else [], "levels": [{"id": level_id, "elevation_m": elevation, "user_text": ut_floor, "rooms": rooms, "layers": layers}]})
    except (ValueError, TypeError, KeyError) as error:
        raise BridgeError("INVALID_MODEL", "A threshold property is invalid: %s" % error)
    # The legacy analyzer numbers inferred openings by iteration order. Native
    # entities keep their GUIDs; derived gaps use their geometry instead.
    native_ids = set(ids)
    for door in boundaries["doors"]:
        if door["id"] not in native_ids:
            segment = sorted([[round(c, 8) for c in point] for point in door["segment"]])
            door["id"] = "gap-" + hashlib.sha256(canonical([level_id, segment]).encode("utf-8")).hexdigest()[:24]
    level = boundaries["levels"][0]; level.update(name=floor["name"], kind=kind)
    if "floor_to_floor_m" in ut_floor: level["floor_to_floor_m"] = number(ut_floor["floor_to_floor_m"], "Floor height", True)
    plan = {"schema_version": "1.0", "id": "rhino-floor-" + level_id, "name": doc["name"] + " · " + floor["name"],
            "source": {"kind": "rhino", "file": doc["name"]}, "units": "m", "frame": "rhino-world-xy-zup", "epsilon_m": .01,
            "levels": [level], "rooms": rooms, "doors": boundaries["doors"], "zones": [], "targets": [], "obstacles": [], "entrances": [], "service_points": [], "vertical_links": []}
    if boundaries["count_lines"]: plan["count_lines"] = boundaries["count_lines"]
    for obj in _objects(floor, "Entrances"):
        if not (kind == "ground" or _bool(ut_floor.get("grade", False))):
            raise BridgeError("INVALID_MODEL", "Street entrances require a ground or grade floor. Use stair/lift access for an upper-floor snapshot.")
        line = obj.get("line", [])
        if len(line) != 2: raise BridgeError("INVALID_MODEL", "Entrance %s must be a line." % obj["id"])
        plan["doors"].append({"id": obj["id"], "level": level_id, "segment": [_floor_point(p, scale, obj["id"], elevation) for p in line]})
        plan["entrances"].append({"id": "entry-" + obj["id"], "level": level_id, "door": obj["id"], "kind": "street", "arrival_share": 1})
    for entrance in plan["entrances"]: entrance["arrival_share"] = 1 / len(plan["entrances"])
    for layer, link_type in (("Stairs", "stair"), ("Elevators", "elevator")):
        for obj in _objects(floor, layer):
            ut = obj.get("userText", {})
            point = _floor_point(obj.get("point"), scale, obj["id"], elevation)
            link = {"id": obj["id"], "level": level_id, "type": link_type, "stops": [{"level": level_id, "point": point}]}
            if link_type == "stair":
                if "width_m" not in ut or "rise_m" not in ut: raise BridgeError("INVALID_MODEL", "Stair %s needs width_m and rise_m user text in metres." % obj["id"])
                link["stair"] = {key: number(ut[key], key, True) for key in ("width_m", "rise_m")}; link["exit"] = _bool(ut.get("exit", "true"))
            else:
                if "car_capacity" not in ut: raise BridgeError("INVALID_MODEL", "Lift %s needs car_capacity user text." % obj["id"])
                link["elevator"] = {"car_capacity": _integer(ut["car_capacity"], "Lift capacity", 1)}
            plan["vertical_links"].append(link)
    for obj in _objects(floor, "Furniture"):
        ut = obj.get("userText", {})
        polygon = _polygon(obj, scale)
        item = {"id": obj["id"], "level": level_id, "polygon": polygon, "name": obj.get("name") or "Rhino object", "category": ut.get("category", "furniture")}
        if "height_m" in ut: height = number(ut["height_m"], "Furniture height_m", True)
        elif obj.get("height") is not None: height = number(obj["height"], "Native furniture height", True) * scale
        else:
            height = .75; diagnostics.append(diagnostic("ASSUMED_FURNITURE_HEIGHT", "Furniture height assumed 0.75 m; set height_m user text to state its actual height.", [obj["id"]]))
        item["height_m"] = height
        if "bottom_m" in ut: item["bottom_m"] = number(ut["bottom_m"], "Furniture bottom_m")
        elif obj.get("bottom") is not None: item["bottom_m"] = number(obj["bottom"], "Native furniture underside") * scale
        if item.get("bottom_m", 0) < 0 or item.get("bottom_m", 0) >= height:
            raise BridgeError("INVALID_MODEL", "Furniture underside must be above the floor and below its top.")
        for field in ("walk", "see_through", "use"):
            if field in ut: item[field] = ut[field]
        plan["obstacles"].append(item)
    for obj in _objects(floor, "Targets"):
        ut = obj.get("userText", {}); target_type = ut.get("type", ut.get("target_type"))
        if target_type not in ("desk", "seat", "counter", "equipment", "bed"): raise BridgeError("INVALID_MODEL", "Target %s needs type desk, seat, counter, equipment or bed." % obj["id"])
        item = {"id": obj["id"], "level": level_id, "point": _floor_point(obj.get("point"), scale, obj["id"], elevation), "type": target_type, "assignment": ut.get("assignment", "shared")}
        if "heading_deg" in ut: item["heading_deg"] = number(ut["heading_deg"], "Target heading")
        plan["targets"].append(item)
    if not plan["targets"]: diagnostics.append(diagnostic("ESTIMATED_DESTINATIONS", "No native target points were supplied. Occupancy and destinations will be estimated from reviewed room programmes; furniture objects are not automatically seats."))
    for key, value in plan.items():
        if isinstance(value, list): value.sort(key=lambda entry: entry["id"])
    try: revision = hashlib.sha256(canonical(plan).encode("utf-8")).hexdigest()
    except (ValueError, TypeError) as error: raise BridgeError("INVALID_MODEL", "The native snapshot contains invalid data: %s" % error)
    diagnostics.sort(key=lambda d: (d["code"], d.get("objectIds", []), d["message"]))
    return {"protocol": PROTOCOL, "document": doc, "levelId": level_id, "revision": revision, "plan": plan, "diagnostics": diagnostics}
