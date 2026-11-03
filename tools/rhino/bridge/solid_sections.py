"""Read-only solid-floor discovery and exact planar-face sections for saved files.

Live Rhino supplies its BrepPlane intersection callback to the same collector.
No geometry is transformed, meshed, repaired or replaced in either source.
"""
import math

from .model import BridgeError, diagnostic

DEFAULT_BRANCH = "DAYLIGHT - CDS::Level 3 - Offices"


def role_for_path(path, branch):
    if not path.startswith(branch+"::"): return None
    suffix=path[len(branch)+2:]
    if suffix=="Floor": return "floor"
    if suffix=="Ext Walls" or suffix.startswith("Partition "): return "wall"
    if suffix=="Doors::Glazing": return "door-leaf"
    if suffix=="Doors::Frame": return "door-frame"
    if suffix in ("Windows::Glazing","Windows::Frame"): return "window"
    return None


def planar_brep_section(brep, elevation_m, scale):
    """Exact line-plane intersections of verified planar, linear trimmed faces.

Unsupported curved crossings are rejected, never turned into a bounding box.
Trim EdgeIndex refers to the parent Brep's edge table. Bounding boxes may include
untrimmed/cached surface extents, so only actual trim edges define the section.
"""
    segments=[]
    for face in brep.Faces:
        # Broad phase only. Bounding extents never become exported geometry.
        box=face.GetBoundingBox()
        if box.Min.Z*scale>=elevation_m-1e-9 or box.Max.Z*scale<=elevation_m+1e-9: continue
        if not face.IsPlanar(.00001/scale): raise BridgeError("UNSUPPORTED_SAVED_SECTION","The saved-file reader cannot section a curved wall face. Use live Rhino for exact Brep sections.")
        crossings=[]
        for loop in face.Loops:
            for trim in loop.Trims:
                if trim.EdgeIndex<0: continue
                edge=brep.Edges[trim.EdgeIndex]
                a=[v*scale for v in (edge.PointAtStart.X,edge.PointAtStart.Y,edge.PointAtStart.Z)]
                b=[v*scale for v in (edge.PointAtEnd.X,edge.PointAtEnd.Y,edge.PointAtEnd.Z)]
                if not ((a[2]<=elevation_m<b[2]) or (b[2]<=elevation_m<a[2])): continue
                if not edge.IsLinear(.00001/scale): raise BridgeError("UNSUPPORTED_SAVED_SECTION","The saved-file reader cannot section a curved crossing edge. Use live Rhino for this geometry.")
                t=(elevation_m-a[2])/(b[2]-a[2]); crossings.append([a[i]+t*(b[i]-a[i]) for i in (0,1)])
        points=list({tuple(round(v,8) for v in p):p for p in crossings}.values())
        if len(points)%2: raise BridgeError("INVALID_SECTION","A native trimmed face has an ambiguous horizontal intersection.")
        if not points: continue
        axis=max((0,1),key=lambda i:max(p[i] for p in points)-min(p[i] for p in points))
        points.sort(key=lambda p:p[axis])
        for a,b in zip(points[::2],points[1::2]):
            if math.dist(a,b)>1e-8: segments.append([a,b])
    return segments


def collect_floor(branch, layer_id, objects, scale, section_reader, *, kind="typical"):
    """objects: detached/native read-only (id, path, Brep-or-None) tuples."""
    selected=[(object_id,role_for_path(path,branch),geometry) for object_id,path,geometry in objects if role_for_path(path,branch)]
    floors=[g for _,role,g in selected if role=="floor" and g is not None]
    if not floors: raise BridgeError("NO_FLOOR_SOLID","The selected branch needs a native solid on its Floor layer.")
    tops=[]
    for geom in floors:
        if not geom.IsSolid: raise BridgeError("UNSUPPORTED_FLOOR","The Floor layer must contain closed slab solids, not analysis grid surfaces.")
        top=max(v.Location.Z for v in geom.Vertices)*scale; bottom=min(v.Location.Z for v in geom.Vertices)*scale
        if top-bottom<=.005: raise BridgeError("UNSUPPORTED_FLOOR","The floor slab is too thin to section safely.")
        top_vertices=[v for v in geom.Vertices if abs(v.Location.Z*scale-top)<.00001]
        if len(top_vertices)<3: raise BridgeError("UNSUPPORTED_FLOOR","The selected slab has no horizontal top plane. Split or review the sloping floor before connecting.")
        tops.append(top)
    if max(tops)-min(tops)>.01: raise BridgeError("AMBIGUOUS_FLOOR","The selected Floor layer contains slabs at different elevations.")
    elevation=sum(tops)/len(tops); cut=elevation+1.2
    result=[]; diagnostics=[]
    for object_id,role,geometry in selected:
        if geometry is None:
            if role=="window":
                diagnostics.append(diagnostic("IGNORED_WINDOW_GUIDE","A non-solid window guide was excluded; solid glazing/frame sections define the walking boundary.",[object_id])); continue
            raise BridgeError("UNSUPPORTED_NATIVE_GEOMETRY","Solid-floor architectural layers require Brep or extrusion geometry.",details=[object_id])
        if not geometry.IsSolid: raise BridgeError("OPEN_ARCHITECTURAL_SOLID","An architectural solid is open. Review it before extracting spaces.",details=[object_id])
        top=max(v.Location.Z for v in geometry.Vertices)*scale
        if role in ("wall","door-frame","door-leaf") and elevation+.01<top<cut:
            raise BridgeError("LOW_SOLID_SECTION_UNSUPPORTED","A low wall or doorway does not cross the 1.2 m section plane. It has not been silently removed; review this geometry before connecting.",details=[object_id])
        segments=section_reader(geometry,elevation-.005 if role=="floor" else cut,scale)
        result.append({"id":object_id,"role":role,"segments":segments})
    diagnostics.append(diagnostic("NATIVE_SECTION_HEIGHT","Native floor elevation %.3f m; architectural section %.3f m (1.2 m above the floor). Lower-storey solids that do not cross this plane are excluded."%(elevation,cut)))
    return {"id":layer_id,"name":branch,"elevation":elevation/scale,"userText":{"kind":kind},"diagnostics":diagnostics,
            "sectionData":{"elevationM":elevation,"cutElevationM":cut,"objects":result}}
