"""RhinoCommon reader. All document access is dispatched to Rhino's UI thread.

Only detached geometry is transformed/tessellated. No object-table mutation,
selection change, save, command execution or arbitrary script endpoint exists.
"""
import math
import threading

from .model import BridgeError, MAX_OBJECTS, MAX_VERTICES, build_snapshot, build_status, diagnostic

ROLES = ("Rooms", "Labels", "Doors", "Openings", "Glazed", "HalfWalls", "Steps", "Ramps", "Walls", "CountLines", "Entrances", "Stairs", "Elevators", "Furniture", "Targets")


class UiDispatcher:
    """One bounded pending native read; late cancelled callbacks never read the doc."""
    def __init__(self, invoke, timeout=10):
        self.invoke, self.timeout = invoke, timeout
        self.busy = threading.Lock()

    def call(self, read):
        if not self.busy.acquire(blocking=False): raise BridgeError("RHINO_BUSY", "Rhino is still finishing a model read. Try again shortly.", 503)
        done = threading.Event()
        state = {"cancelled": False, "result": None, "error": None}

        def callback():
            try:
                if not state["cancelled"]: state["result"] = read()
            except Exception as error: state["error"] = error
            finally:
                self.busy.release()
                done.set()

        def dispatch():
            try: self.invoke(callback)
            except Exception as error:
                if not done.is_set():
                    state["error"] = error; self.busy.release(); done.set()

        # Some Rhino host versions can block the dispatch call until the UI is
        # available. Keep the HTTP request's wait bounded even in that case.
        threading.Thread(target=dispatch, name="BehaviorSimRhinoRead", daemon=True).start()
        if not done.wait(self.timeout):
            state["cancelled"] = True
            raise BridgeError("RHINO_BUSY", "Rhino did not respond in time. Finish any active command, then sync again.", 503)
        if state["error"] is not None: raise state["error"]
        return state["result"]


def _user_text(attributes):
    values = attributes.GetUserStrings()
    return {str(key): str(values[key]) for key in values.AllKeys} if values is not None else {}


def _xyz(point): return [float(point.X), float(point.Y), float(point.Z)]


def _outline(curve, scale, Rhino, object_id, diagnostics):
    if not curve.IsClosed: raise ValueError("Use a closed outline.")
    valid, plane = curve.TryGetPlane(.001 / scale)
    if not valid or abs(abs(plane.Normal.Z) - 1) > 1e-6: raise ValueError("Use a horizontal planar outline.")
    valid, polyline = curve.TryGetPolyline()
    if not valid:
        approximation = curve.ToPolyline(.005 / scale, math.pi / 180, .001 / scale, .25 / scale)
        if approximation is None: raise ValueError("The curve could not be converted to a footprint.")
        valid, polyline = approximation.TryGetPolyline()
        if not valid: raise ValueError("The curve could not be converted to a footprint.")
        diagnostics.append(diagnostic("CURVE_APPROXIMATED", "A curved outline was approximated with 5 mm chord tolerance. Review the received shape.", [object_id]))
    points = [_xyz(point) for point in polyline]
    if points and points[0] == points[-1]: points.pop()
    if not 3 <= len(points) <= MAX_VERTICES: raise ValueError("The outline must have 3–%d vertices." % MAX_VERTICES)
    return points


def _geometry_copy(obj, transform=None):
    geometry = obj.DuplicateGeometry()
    if geometry is None: raise ValueError("The source geometry could not be copied.")
    if transform is not None and not geometry.Transform(transform): raise ValueError("The instance transform could not be applied.")
    return geometry


def _furniture_geometry(obj, Rhino, scale, elevation, diagnostics):
    object_id = str(obj.Id)
    geometry = _geometry_copy(obj)
    if isinstance(obj, Rhino.DocObjects.InstanceObject):
        footprints = []
        visited = [0]

        def visit(instance, transform, depth):
            if depth > 8: raise ValueError("Nested blocks deeper than eight levels need an explicit footprint.")
            children = instance.InstanceDefinition.GetObjects()
            visited[0] += len(children)
            if visited[0] > 1000: raise ValueError("This block is too complex; provide an explicit footprint.")
            for child in children:
                combined = transform * child.InstanceXform if isinstance(child, Rhino.DocObjects.InstanceObject) else transform
                if isinstance(child, Rhino.DocObjects.InstanceObject): visit(child, combined, depth + 1); continue
                child_geometry = _geometry_copy(child, transform)
                text = _user_text(child.Attributes)
                if isinstance(child_geometry, Rhino.Geometry.Curve) and text.get("bsim.footprint", "").lower() in ("true", "1", "yes"):
                    footprints.append(child_geometry)

        visit(obj, obj.InstanceXform, 0)
        if len(footprints) == 1: geometry = footprints[0]
        else: raise ValueError("The block needs exactly one closed curve marked bsim.footprint=true.")
    if isinstance(geometry, Rhino.Geometry.Curve):
        return {"polygon": _outline(geometry, scale, Rhino, object_id, diagnostics)}
    if isinstance(geometry, Rhino.Geometry.Extrusion):
        tangent = geometry.PathTangent
        if geometry.ProfileCount != 1 or geometry.IsMiteredAtStart or geometry.IsMiteredAtEnd or abs(tangent.X) > 1e-8 or abs(tangent.Y) > 1e-8:
            raise ValueError("Only vertical, unmitered, single-profile extrusions have a directly supported footprint.")
        profile = geometry.Profile3d(0, 0.0)
        polygon = _outline(profile, scale, Rhino, object_id, diagnostics)
        low, high = sorted((float(geometry.PathStart.Z), float(geometry.PathEnd.Z)))
        if high <= elevation: raise ValueError("The extrusion is below the floor elevation.")
        return {"polygon": polygon, "height": high - elevation, "bottom": max(0, low - elevation)}
    raise ValueError("Provide a closed footprint curve or a vertical single-profile extrusion; general Brep/mesh furniture is not reduced to a guessed box.")


def capture_document(doc, Rhino=None, solid_branch=None, profile=None):
    """Call on the UI thread with an explicit document; returns detached plain data."""
    if Rhino is None: import Rhino
    unit_name = str(doc.ModelUnitSystem)
    if unit_name.lower() in ("none", "unset", "customunits", "custom"):
        raise BridgeError("UNKNOWN_UNITS", "Set standard Rhino document units before connecting.")
    scale = float(Rhino.RhinoMath.UnitScale(doc.ModelUnitSystem, Rhino.UnitSystem.Meters))
    if not math.isfinite(scale) or scale <= 0: raise BridgeError("UNKNOWN_UNITS", "Rhino document units could not be converted to metres.")
    if profile is not None:
        from .profile_sources import live_profile_floor
        floor = live_profile_floor(doc, Rhino, profile, scale)
        return {"applicationVersion": str(Rhino.RhinoApp.Version), "document": {"id": "rhino-document-%s" % doc.RuntimeSerialNumber,
                "name": str(doc.Name or "Untitled Rhino model"), "unitSystem": unit_name}, "scaleToMetres": scale, "floors": [floor], "diagnostics": []}
    layers = {str(layer.FullPath): layer for layer in doc.Layers if not layer.IsDeleted}
    from .solid_sections import collect_floor, role_for_path
    solid_roots=sorted({path.rsplit("::",1)[0] for path in layers if path.endswith("::Floor")
                        and (solid_branch is None or path.rsplit("::",1)[0]==solid_branch)})
    solid_roots=[root for root in solid_roots if root+"::Ext Walls" in layers or any(path.startswith(root+"::Partition ") for path in layers)]
    if solid_branch is not None and solid_branch not in solid_roots:
        raise BridgeError("UNKNOWN_LEVEL","The selected architectural branch is not present in this document.",404)
    solid_paths={path for path in layers if any(role_for_path(path,root) for root in solid_roots)}
    settings = Rhino.DocObjects.ObjectEnumeratorSettings()
    settings.NormalObjects = True; settings.LockedObjects = True; settings.HiddenObjects = True
    settings.ActiveObjects = True; settings.DeletedObjects = False; settings.IdefObjects = False
    settings.IncludeGrips = False; settings.IncludeLights = False; settings.ReferenceObjects = False
    settings.SpaceFilter = Rhino.DocObjects.ActiveSpace.ModelSpace
    by_layer = {}
    object_count = 0
    for obj in doc.Objects.GetObjectList(settings):
        layer = doc.Layers[obj.Attributes.LayerIndex]
        path = str(layer.FullPath)
        if path.rsplit("::", 1)[-1] not in ROLES and path not in solid_paths: continue
        object_count += 1
        if object_count > MAX_OBJECTS: raise BridgeError("MODEL_TOO_LARGE", "The model has too many mapped objects. Connect a smaller document.", 413)
        by_layer.setdefault(path, []).append(obj)
    floors = []
    roots = sorted({path.rsplit("::", 1)[0] for path in layers if path.endswith("::Rooms")})
    for root in roots:
        parent = layers.get(root)
        if parent is None: continue
        diagnostics = []
        floor = {"id": str(parent.Id), "name": root, "elevation": 0, "userText": _user_text(parent), "layers": {}, "diagnostics": diagnostics}
        if str(parent.Name) == "L00" and "kind" not in floor["userText"]: floor["userText"]["kind"] = "ground"
        for role in ROLES:
            path = root + "::" + role
            if path not in layers: continue
            entries = []
            for obj in sorted(by_layer.get(path, []), key=lambda obj: str(obj.Id)):
                entry = {"id": str(obj.Id), "name": str(obj.Attributes.Name or ""), "userText": _user_text(obj.Attributes)}
                try:
                    if role == "Furniture":
                        entry.update(_furniture_geometry(obj, Rhino, scale, floor["elevation"], diagnostics))
                    else:
                        geometry = _geometry_copy(obj)
                        if role == "Rooms":
                            if not isinstance(geometry, Rhino.Geometry.Curve): raise ValueError("Room definitions must be closed native curves.")
                            entry["polygon"] = _outline(geometry, scale, Rhino, entry["id"], diagnostics)
                            if not entries: floor["elevation"] = entry["polygon"][0][2]
                        elif role == "Labels":
                            if not isinstance(geometry, Rhino.Geometry.TextEntity): raise ValueError("Room labels must be text objects.")
                            entry.update(point=_xyz(geometry.Plane.Origin), text=str(geometry.PlainText))
                        elif role in ("Stairs", "Elevators", "Targets"):
                            if not isinstance(geometry, Rhino.Geometry.Point): raise ValueError("Use a native point object for access or target positions.")
                            entry["point"] = _xyz(geometry.Location)
                        else:
                            if not isinstance(geometry, Rhino.Geometry.Curve) or not geometry.IsLinear(.001 / scale): raise ValueError("Threshold and wall definitions must be straight native lines.")
                            entry["line"] = [_xyz(geometry.PointAtStart), _xyz(geometry.PointAtEnd)]
                    entries.append(entry)
                except (ValueError, TypeError, AttributeError) as error:
                    severity = "warning" if role in ("Furniture", "Labels") else "error"
                    diagnostics.append(diagnostic("UNSUPPORTED_NATIVE_GEOMETRY", "%s / %s: %s" % (root, role, error), [entry["id"]], severity))
            floor["layers"][role] = entries
        floors.append(floor)
    for root in solid_roots:
        if any(floor["name"]==root for floor in floors): continue
        entries=[]; section_diagnostics=[]
        for path,objects in by_layer.items():
            if not role_for_path(path,root): continue
            for obj in objects:
                geometry=_geometry_copy(obj)
                if isinstance(geometry,Rhino.Geometry.Extrusion): geometry=geometry.ToBrep()
                if not isinstance(geometry,Rhino.Geometry.Brep): geometry=None
                entries.append((str(obj.Id),path,geometry))
        def read_section(brep,elevation_m,unit_scale):
            # The broad phase uses native trim vertices, not potentially stale
            # underlying-surface bounding boxes found in some saved files.
            heights=[vertex.Location.Z*unit_scale for vertex in brep.Vertices]
            if not heights or max(heights)<=elevation_m or min(heights)>=elevation_m: return []
            plane=Rhino.Geometry.Plane(Rhino.Geometry.Point3d(0,0,elevation_m/unit_scale),Rhino.Geometry.Vector3d.ZAxis)
            success,curves,_points=Rhino.Geometry.Intersect.Intersection.BrepPlane(brep,plane,.00001/unit_scale)
            if not success: raise BridgeError("NATIVE_SECTION_FAILED","Rhino could not section an architectural solid.")
            segments=[]
            for curve in curves or []:
                valid,polyline=curve.TryGetPolyline()
                if not valid:
                    approximation=curve.ToPolyline(.001/unit_scale,math.pi/180,.0001/unit_scale,.1/unit_scale)
                    if approximation is None: raise BridgeError("NATIVE_SECTION_FAILED","A curved native section could not be represented safely.")
                    valid,polyline=approximation.TryGetPolyline()
                    section_diagnostics.append(diagnostic("SECTION_CURVE_APPROXIMATED","A curved native section was tessellated with 1 mm chord tolerance; review its boundary."))
                if not valid: raise BridgeError("NATIVE_SECTION_FAILED","Rhino returned an unusable section curve.")
                points=[[float(p.X)*unit_scale,float(p.Y)*unit_scale] for p in polyline]
                segments.extend([[a,b] for a,b in zip(points,points[1:])])
            return segments
        floor=collect_floor(root,str(layers[root].Id),entries,scale,read_section)
        floor["diagnostics"].extend(section_diagnostics)
        floors.append(floor)
    return {"applicationVersion": str(Rhino.RhinoApp.Version), "document": {"id": "rhino-document-%s" % doc.RuntimeSerialNumber,
            "name": str(doc.Name or "Untitled Rhino model"), "unitSystem": unit_name}, "scaleToMetres": scale, "floors": floors, "diagnostics": []}


class RhinoProvider:
    def __init__(self, document, timeout=10, branch=None, profile=None):
        import Rhino
        import System
        self.Rhino = Rhino
        self.serial = document.RuntimeSerialNumber
        self.branch = branch
        from .profiles import validate_profile
        self.profile = validate_profile(profile) if profile is not None else None
        self.dispatcher = UiDispatcher(lambda callback: Rhino.RhinoApp.InvokeOnUiThread(System.Action(callback)), timeout)

    def _read(self):
        def capture():
            doc = self.Rhino.RhinoDoc.FromRuntimeSerialNumber(self.serial)
            if doc is None: raise BridgeError("DOCUMENT_CLOSED", "The connected Rhino document was closed. Start a new connector session.", 409)
            return capture_document(doc, self.Rhino, self.branch, self.profile)
        return self.dispatcher.call(capture)

    def status(self): return build_status(self._read())
    def snapshot(self, document_id, level_id): return build_snapshot(self._read(), document_id, level_id)
