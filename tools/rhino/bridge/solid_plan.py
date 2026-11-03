"""Detached horizontal sections -> clear spaces and native door thresholds.

The kernel does not read Rhino, files or HTTP. Section coordinates are metres.
Wall solids remain excluded. Door leaves are replaced by a centreline partition
inside their verified wall aperture, so both clear-space polygons share the
threshold while the doorway's traversable floor remains available.
"""
import hashlib
import math

from .model import BridgeError, canonical, diagnostic


def _geometry():
    try:
        from shapely.geometry import LineString, Polygon
        from shapely.ops import polygonize, unary_union
        return LineString, Polygon, polygonize, unary_union
    except ImportError:
        raise BridgeError("GEOMETRY_DEPENDENCY", "Native solid floors require Shapely 2.0.7. Run the supplied Rhino Python 3 startup script with its package requirements.")


def section_shape(segments, object_id):
    """Reconstruct nested closed rings with even/odd material occupancy."""
    _, Polygon, _, unary_union = _geometry()
    if not segments: return Polygon()
    if len(segments)>100000: raise BridgeError("MODEL_TOO_LARGE","A native solid section exceeds the 100,000 segment limit.",413)
    neighbours = {}; edges = set()
    for a, b in segments:
        if len(a)!=2 or len(b)!=2 or not all(math.isfinite(v) for v in list(a)+list(b)):
            raise BridgeError("INVALID_SECTION","A native section contains non-finite or invalid coordinates.",details=[object_id])
        a, b = tuple(round(c, 6) for c in a), tuple(round(c, 6) for c in b)
        if a == b: continue
        edge = tuple(sorted((a, b)))
        if edge in edges: continue
        edges.add(edge); neighbours.setdefault(a, []).append(b); neighbours.setdefault(b, []).append(a)
    if any(len(others) != 2 for others in neighbours.values()):
        raise BridgeError("OPEN_SECTION", "A native section is not a closed manifold outline.", details=[object_id])
    unused = set(edges); rings = []
    while unused:
        start, current = min(unused); previous = start; points = [start, current]; unused.remove(tuple(sorted((start,current))))
        while current != start:
            candidates = [p for p in neighbours[current] if p != previous]
            if len(candidates) != 1: raise BridgeError("OPEN_SECTION", "A native section could not be joined.", details=[object_id])
            following = candidates[0]; edge = tuple(sorted((current,following)))
            if edge not in unused: raise BridgeError("OPEN_SECTION", "A native section loops ambiguously.", details=[object_id])
            unused.remove(edge); points.append(following); previous,current = current,following
        polygon = Polygon(points)
        if not polygon.is_valid or polygon.area <= 1e-10: raise BridgeError("INVALID_SECTION", "A native section contains invalid rings.", details=[object_id])
        rings.append(polygon)
    parents = {}
    for i, ring in enumerate(rings):
        containers = [j for j,p in enumerate(rings) if i != j and p.area > ring.area and p.covers(ring)]
        parents[i] = min(containers,key=lambda j:rings[j].area) if containers else None
    def depth(i): return 0 if parents[i] is None else depth(parents[i])+1
    filled = []
    for i, ring in enumerate(rings):
        if depth(i)%2: continue
        holes = [list(rings[j].exterior.coords) for j in range(len(rings)) if parents[j] == i]
        filled.append(Polygon(ring.exterior.coords, holes))
    return unary_union(filled)


def _lines(geometry):
    if geometry.geom_type == "LineString": return [geometry]
    return [line for part in getattr(geometry,"geoms",[]) for line in _lines(part)]


def _polygons(geometry):
    if geometry.geom_type == "Polygon": return [geometry]
    return [poly for part in getattr(geometry,"geoms",[]) for poly in _polygons(part)]


def reconstruct(floor, scale):
    if "doorAssemblies" in floor["sectionData"]:
        from .profile_plan import reconstruct_profile
        return reconstruct_profile(floor, scale)
    LineString, Polygon, polygonize, unary_union = _geometry()
    section = floor["sectionData"]
    objects = [{**obj,"shape":section_shape(obj["segments"],obj["id"])} for obj in section["objects"]]
    slab = unary_union([o["shape"] for o in objects if o["role"] == "floor"])
    if slab.is_empty or not slab.is_valid: raise BridgeError("NO_FLOOR_SECTION", "The selected floor has no valid native slab section.")
    walls = unary_union([o["shape"] for o in objects if o["role"] == "wall"])
    frames = [o for o in objects if o["role"] == "door-frame" and not o["shape"].is_empty]
    leaves = [o for o in objects if o["role"] == "door-leaf" and not o["shape"].is_empty]
    if len(leaves)>200: raise BridgeError("MODEL_TOO_LARGE","Select a floor with at most 200 modeled doors.",413)
    glazing = [o["shape"] for o in objects if o["role"] == "window"]
    blocked = unary_union([walls]+[o["shape"] for o in frames]+glazing)
    clear = slab.difference(blocked)
    assemblies = []; used_frames = set()
    for leaf in sorted(leaves,key=lambda o:o["id"]):
        shape = leaf["shape"]
        if shape.geom_type != "Polygon" or shape.interiors: raise BridgeError("UNSUPPORTED_DOOR", "Door leaves need one simple native section.",details=[leaf["id"]])
        coords = list(shape.simplify(.000002,preserve_topology=True).exterior.coords)[:-1]
        if len(coords) != 4: raise BridgeError("UNSUPPORTED_DOOR", "Only straight rectangular native door leaves are currently supported.",details=[leaf["id"]])
        a,b = max(zip(coords,coords[1:]+coords[:1]),key=lambda pair:math.dist(*pair))
        length=math.dist(a,b); unit=[(b[i]-a[i])/length for i in (0,1)]
        if tuple(unit)<(0,0): unit=[-v for v in unit]
        center=[shape.centroid.x,shape.centroid.y]
        candidates=[f for f in frames if f["shape"].distance(shape)<=.02]
        if len(candidates)!=1 or candidates[0]["id"] in used_frames:
            raise BridgeError("DOOR_ASSEMBLY_AMBIGUOUS", "Pair each door leaf with one nearby native frame.",details=[leaf["id"]])
        frame=candidates[0]; used_frames.add(frame["id"])
        ray=LineString([[center[i]-(length/2+.5)*unit[i] for i in (0,1)],[center[i]+(length/2+.5)*unit[i] for i in (0,1)]])
        hits=[]
        for line in _lines(ray.intersection(walls)):
            hits.extend(sum((p[i]-center[i])*unit[i] for i in (0,1)) for p in line.coords)
        negative=[t for t in hits if t < -length*.45]; positive=[t for t in hits if t > length*.45]
        if not negative or not positive:
            raise BridgeError("DOOR_APERTURE_UNVERIFIED", "A modeled door is not bracketed by wall material. Check its placement.",details=[leaf["id"],frame["id"]])
        lo,hi=max(negative)-.001,min(positive)+.001
        cut=LineString([[center[i]+t*unit[i] for i in (0,1)] for t in (lo,hi)])
        assemblies.append({"id":leaf["id"],"frameId":frame["id"],"center":center,"unit":unit,"cut":cut})
    cells=list(polygonize(unary_union([clear.boundary]+[a["cut"] for a in assemblies])))
    cells=[p for p in cells if clear.covers(p.representative_point()) and p.area>1e-6]
    cells.sort(key=lambda p:(-round(p.centroid.y,5),round(p.centroid.x,5)))
    if not cells: raise BridgeError("NO_ROOMS", "No enclosed usable spaces could be reconstructed from this floor.")
    if len(cells)>1000: raise BridgeError("MODEL_TOO_LARGE","Select a floor with at most 1,000 derived spaces.",413)
    if any(p.interiors for p in cells):
        raise BridgeError("ROOM_HOLES_UNSUPPORTED", "A usable space wraps around an enclosed void. This floor needs explicit connected analysis subdivisions before it can be simulated; the void has not been filled.")
    if abs(sum(p.area for p in cells)-clear.area)>.0001:
        raise BridgeError("SPACE_AREA_MISMATCH", "The reconstructed spaces do not preserve the native walkable area.")
    pairs=[]; room_signatures=[[] for p in cells]
    for assembly in assemblies:
        matches=[]
        for i,a in enumerate(cells):
            for j in range(i+1,len(cells)):
                for shared in _lines(a.boundary.intersection(cells[j].boundary)):
                    if shared.length>.05 and shared.distance(assembly["cut"])<.00001 and shared.hausdorff_distance(assembly["cut"])<.6:
                        matches.append((shared,i,j))
        if not matches: raise BridgeError("DOOR_NOT_CONNECTED", "A native doorway does not connect two derived spaces.",details=[assembly["id"]])
        shared,i,j=max(matches,key=lambda item:item[0].length)
        if len({(a,b) for _,a,b in matches})!=1: raise BridgeError("DOOR_CONNECTION_AMBIGUOUS", "A native doorway touches more than two spaces.",details=[assembly["id"]])
        coords=list(shared.coords)
        if len(coords)!=2: raise BridgeError("UNSUPPORTED_DOOR", "A derived threshold is not a straight segment.",details=[assembly["id"]])
        pairs.append({"assembly":assembly,"segment":coords,"indices":[i,j]})
        normal=[-assembly["unit"][1],assembly["unit"][0]]
        for index in (i,j):
            p=cells[index].representative_point(); sign=1 if (p.x-assembly["center"][0])*normal[0]+(p.y-assembly["center"][1])*normal[1]>0 else -1
            room_signatures[index].append([assembly["id"],sign])
    z=floor["elevation"]
    rooms=[]
    for index,cell in enumerate(cells):
        signature=sorted(room_signatures[index])
        if not signature:
            # Disconnected spaces have no door-derived identity; retain a
            # documented relative-location identity until native names exist.
            signature=["unconnected",round(cell.centroid.x-slab.centroid.x,2),round(cell.centroid.y-slab.centroid.y,2)]
        room_id="space-"+hashlib.sha256(canonical([floor["id"],signature]).encode()).hexdigest()[:24]
        rooms.append({"id":room_id,"name":"Space %d"%(index+1),"polygon":[[x/scale,y/scale,z] for x,y in list(cell.exterior.coords)[:-1]],"userText":{}})
    if len({r["id"] for r in rooms})!=len(rooms): raise BridgeError("ROOM_ID_AMBIGUOUS","Derived spaces have ambiguous native identities.")
    doors=[{"id":pair["assembly"]["id"],"line":[[x/scale,y/scale,z] for x,y in pair["segment"]],"userText":{}} for pair in pairs]
    diagnostics=list(floor.get("diagnostics",[]))
    diagnostics.extend([
        diagnostic("DERIVED_NATIVE_SPACES","Spaces were derived from actual slab/wall sections. Door leaves are represented by shared thresholds inside their modeled apertures; walls remain excluded."),
        diagnostic("ROOM_NAMES_NOT_SUPPLIED","The source supplies no room names or programmes for this branch. Space numbers are review labels; choose room uses and occupancy before running."),
        diagnostic("ARRIVAL_NOT_SUPPLIED","No stair/lift arrival or population was supplied for this upper floor. Place and review arrival access before running."),
        diagnostic("NATIVE_FURNITURE_NOT_SUPPLIED","No furniture or activity targets were supplied in this selected architectural branch. Activity destinations require explicit review assumptions.")])
    return {**floor,"layers":{"Rooms":rooms,"Doors":doors},"diagnostics":diagnostics,
            "sectionMetrics":{"slabAreaM2":slab.area,"walkableAreaM2":clear.area,"roomAreasM2":[p.area for p in cells],
                "physicalDoorCount":len(doors),"analysisSeamCount":0,"doorAssemblies":[{"doorId":p["assembly"]["id"],"frameId":p["assembly"]["frameId"],"widthM":LineString(p["segment"]).length,"rooms":[rooms[i]["id"] for i in p["indices"]]} for p in pairs]}}
