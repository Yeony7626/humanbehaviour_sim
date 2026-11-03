"""Detached selection and section capture shared by saved and live readers."""
import math
from .model import BridgeError, MAX_OBJECTS, diagnostic
from .profiles import validate_profile


def _guide_section(geometry, cut, scale, tolerance):
    """Actual linear curve/plane intersections; no projected outline or area."""
    if not hasattr(geometry, 'TryGetPolyline'): return None
    polyline = geometry.TryGetPolyline()
    if isinstance(polyline, tuple):
        valid, polyline = polyline
        if not valid: return None
    if polyline is None: return None
    vertices = [[float(p.X) * scale, float(p.Y) * scale, float(p.Z) * scale] for p in polyline]
    points = []; segments = []
    for a, b in zip(vertices, vertices[1:]):
        if abs(a[2] - cut) <= tolerance and abs(b[2] - cut) <= tolerance:
            segments.append([a[:2], b[:2]])
        elif min(a[2], b[2]) <= cut <= max(a[2], b[2]) and abs(b[2] - a[2]) > 1e-12:
            t = (cut - a[2]) / (b[2] - a[2])
            points.append([a[i] + t * (b[i] - a[i]) for i in (0, 1)])
    return {'points': points, 'segments': segments}


def expand_profile_objects(roots, paths, profile, rhino, *, live=False, objects=None, definitions=None):
    """Expand selected placed instances only; never mutate document geometry."""
    G = rhino.Geometry if live else rhino
    identity = G.Transform.Identity if live else G.Transform.Identity()
    selected_ids = set(profile['slabIds']) | set(profile['objectRoles'])
    selected_roots = {key.split('/')[0] for key in selected_ids}
    records = []; found = set(); visited = [0]

    def visit(obj, transform, root_path, chain, inherited):
        visited[0] += 1
        if len(chain) > 8 or visited[0] > MAX_OBJECTS:
            raise BridgeError('MODEL_TOO_LARGE', 'Selected native blocks exceed the depth or object limit.', 413)
        object_id = str(obj.Attributes.Id); occurrence = '/'.join(chain + [object_id])
        found.add(occurrence)
        role = 'floor' if occurrence in profile['slabIds'] else profile['objectRoles'].get(occurrence, inherited)
        geometry = obj.Geometry
        is_instance = isinstance(obj, rhino.DocObjects.InstanceObject) if live else isinstance(geometry, G.InstanceReference)
        if is_instance:
            if live:
                definition = obj.InstanceDefinition
                if definition is None: raise BridgeError('MISSING_BLOCK_DEFINITION', 'A selected placed block has no definition.', details=[occurrence])
                children = list(definition.GetObjects()); combined = transform * obj.InstanceXform
            else:
                definition = definitions.get(str(geometry.ParentIdefId))
                if definition is None: raise BridgeError('MISSING_BLOCK_DEFINITION', 'A selected placed block has no definition.', details=[occurrence])
                child_ids = [str(key) for key in definition.GetObjectIds()]
                if any(key not in objects for key in child_ids): raise BridgeError('MISSING_BLOCK_DEFINITION', 'A selected block member is missing.', details=[occurrence])
                children = [objects[key] for key in child_ids]
                combined = G.Transform.Multiply(transform, geometry.Xform)
            for child in children: visit(child, combined, root_path, chain + [object_id], role)
            return
        if role is None: return
        geometry = obj.DuplicateGeometry() if live else geometry.Duplicate()
        if geometry is None: raise BridgeError('UNSUPPORTED_NATIVE_GEOMETRY', 'A selected native object cannot be copied.', details=[occurrence])
        if isinstance(geometry, G.Extrusion): geometry = geometry.ToBrep() if live else geometry.ToBrep(True)
        if not geometry.Transform(transform): raise BridgeError('INVALID_INSTANCE_TRANSFORM', 'A selected block transform failed.', details=[occurrence])
        records.append({'id': occurrence, 'role': role, 'geometry': geometry,
                        'sourcePath': root_path, 'componentPath': paths.get(obj.Attributes.LayerIndex, ''),
                        'instancePath': chain + [object_id]})

    for obj in roots:
        path = paths.get(obj.Attributes.LayerIndex, '')
        if path in profile['layerRoles'] or str(obj.Attributes.Id) in selected_roots:
            visit(obj, identity, path, [], profile['layerRoles'].get(path))
    missing = sorted(selected_ids - found)
    if missing: raise BridgeError('PROFILE_OBJECT_MISSING', 'Required source objects are missing. Review the floor selection.', details=missing)
    return records


def collect_profile_floor(profile, records, scale, tolerance_m, section_reader, is_brep):
    """Keep open surface segments for the kernel's explicit coverage audit."""
    if not math.isfinite(tolerance_m) or tolerance_m <= 0 or tolerance_m > .001:
        raise BridgeError('INVALID_MODEL_TOLERANCE', 'Native model tolerance must be positive and at most 1 mm.')
    slabs = [o for o in records if o['role'] == 'floor']
    if not slabs: raise BridgeError('NO_FLOOR_SOLID', 'The selected native floor has no slab geometry.')
    tops = []
    for obj in slabs:
        geometry = obj['geometry']
        if not is_brep(geometry) or not geometry.IsSolid:
            raise BridgeError('UNSUPPORTED_FLOOR', 'Selected slab geometry must be closed native solids.', details=[obj['id']])
        heights = [float(v.Location.Z) * scale for v in geometry.Vertices]
        if not heights or max(heights) - min(heights) <= .005:
            raise BridgeError('UNSUPPORTED_FLOOR', 'The selected slab is too thin to section safely.', details=[obj['id']])
        top = max(heights)
        if sum(abs(z - top) <= max(tolerance_m, .00001) for z in heights) < 3:
            raise BridgeError('UNSUPPORTED_FLOOR', 'The selected slab needs a horizontal top plane.', details=[obj['id']])
        tops.append(top)
    if max(tops) - min(tops) > .01: raise BridgeError('AMBIGUOUS_FLOOR', 'Selected slabs have different elevations.')
    elevation = sum(tops) / len(tops); cut = elevation + 1.2
    result = []; diagnostics = []; guides = []; noncrossing_guides = []
    for obj in records:
        geometry = obj['geometry']; role = obj['role']
        if not is_brep(geometry):
            crossing = _guide_section(geometry, cut, scale, tolerance_m)
            if crossing is not None:
                if crossing['points'] or crossing['segments']:
                    if role not in ('wall', 'window'):
                        raise BridgeError('UNSUPPORTED_NATIVE_GEOMETRY', 'A doorway component must supply native solid geometry.', details=[obj['id']])
                    guides.append({key: value for key, value in obj.items() if key != 'geometry'})
                    guides[-1].update(crossing, type=type(geometry).__name__)
                else:
                    noncrossing_guides.append(obj['id'])
                continue
            # A box is used only to exclude a non-crossing guide, never as output geometry.
            try: box = geometry.GetBoundingBox()
            except TypeError: box = geometry.GetBoundingBox(True)
            if box.Min.Z * scale <= cut <= box.Max.Z * scale:
                raise BridgeError('UNSUPPORTED_NATIVE_GEOMETRY', 'A selected non-Brep object crosses the floor section.',
                                  details=[obj['id'], obj['sourcePath'], type(geometry).__name__])
            noncrossing_guides.append(obj['id'])
            continue
        heights = [float(v.Location.Z) * scale for v in geometry.Vertices]
        if not heights: raise BridgeError('UNSUPPORTED_NATIVE_GEOMETRY', 'A selected native object has no trim vertices.', details=[obj['id']])
        plane = elevation - .005 if role == 'floor' else cut
        if max(heights) <= plane or min(heights) >= plane:
            if role in ('wall', 'door-leaf', 'door-frame', 'door-candidate') and elevation + .01 < max(heights) < cut:
                raise BridgeError('LOW_SOLID_SECTION_UNSUPPORTED', 'A low architectural object does not cross the section; review it explicitly.', details=[obj['id']])
            continue
        if role == 'door-candidate':
            raise BridgeError('UNCLASSIFIED_DOOR_COMPONENT', 'A crossing door component needs an explicit leaf/frame assignment.', details=[obj['id']])
        segments = section_reader(geometry, plane, scale)
        if not segments: raise BridgeError('NATIVE_SECTION_FAILED', 'A crossing native object returned no section.', details=[obj['id']])
        result.append({key: value for key, value in obj.items() if key != 'geometry'})
        result[-1].update(segments=segments, isSolid=bool(geometry.IsSolid))
    required_doors = {key for a in profile['doorAssemblies'] for field in ('leafIds', 'frameIds') for key in a[field]}
    missing = required_doors - {o['id'] for o in result}
    if missing: raise BridgeError('DOOR_ASSEMBLY_OUTSIDE_LEVEL', 'Selected door components no longer cross this floor section.', details=sorted(missing))
    if noncrossing_guides:
        diagnostics.append(diagnostic('NONCROSSING_NATIVE_GUIDES', '%d drawing guides do not cross this architectural section.' % len(noncrossing_guides), sorted(noncrossing_guides)))
    diagnostics.append(diagnostic('NATIVE_SELECTION_PROFILE', 'This floor uses an explicit native slab and material selection; review room uses and access separately.'))
    diagnostics.append(diagnostic('NATIVE_SECTION_HEIGHT', 'Native floor elevation %.3f m; architectural section %.3f m (1.2 m above floor).' % (elevation, cut)))
    return {'id': profile['id'], 'name': profile['name'], 'elevation': elevation / scale,
            'userText': {'kind': profile['kind']}, 'diagnostics': diagnostics,
            'sectionData': {'elevationM': elevation, 'cutElevationM': cut, 'toleranceM': tolerance_m,
                            'doorAssemblies': profile['doorAssemblies'], 'objects': result, 'guides': guides}}


def saved_profile_floor(model, rhino, paths, profile, scale, section_reader):
    profile = validate_profile(profile)
    objects = {str(obj.Attributes.Id): obj for obj in model.Objects}
    definitions = {str(item.Id): item for item in model.InstanceDefinitions}
    roots = [obj for obj in objects.values() if not obj.Attributes.IsInstanceDefinitionObject
             and str(getattr(obj.Attributes, 'Space', 'ModelSpace')).endswith('ModelSpace')]
    records = expand_profile_objects(roots, paths, profile, rhino, objects=objects, definitions=definitions)
    return collect_profile_floor(profile, records, scale, float(model.Settings.ModelAbsoluteTolerance) * scale,
                                 section_reader, lambda g: isinstance(g, rhino.Brep))


def live_profile_floor(doc, Rhino, profile, scale):
    """UI-thread only. Every captured object is duplicated before transforms."""
    profile = validate_profile(profile)
    paths = {layer.Index: str(layer.FullPath) for layer in doc.Layers if not layer.IsDeleted}
    settings = Rhino.DocObjects.ObjectEnumeratorSettings()
    settings.NormalObjects = True; settings.LockedObjects = True; settings.HiddenObjects = True
    settings.ActiveObjects = True; settings.DeletedObjects = False; settings.IdefObjects = False
    settings.IncludeGrips = False; settings.IncludeLights = False; settings.ReferenceObjects = False
    settings.SpaceFilter = Rhino.DocObjects.ActiveSpace.ModelSpace
    records = expand_profile_objects(doc.Objects.GetObjectList(settings), paths, profile, Rhino, live=True)
    tolerance_m = float(doc.ModelAbsoluteTolerance) * scale
    diagnostics = []

    def section_reader(brep, elevation_m, unit_scale):
        plane = Rhino.Geometry.Plane(Rhino.Geometry.Point3d(0, 0, elevation_m / unit_scale), Rhino.Geometry.Vector3d.ZAxis)
        success, curves, _points = Rhino.Geometry.Intersect.Intersection.BrepPlane(brep, plane, tolerance_m / unit_scale)
        if not success: raise BridgeError('NATIVE_SECTION_FAILED', 'Rhino could not section selected native geometry.')
        segments = []
        for curve in curves or []:
            valid, polyline = curve.TryGetPolyline()
            if not valid:
                approximation = curve.ToPolyline(.001 / unit_scale, math.pi / 180, .0001 / unit_scale, .1 / unit_scale)
                if approximation is None: raise BridgeError('NATIVE_SECTION_FAILED', 'A selected curved section could not be represented safely.')
                valid, polyline = approximation.TryGetPolyline()
                diagnostics.append(diagnostic('SECTION_CURVE_APPROXIMATED', 'A curved native section uses a 1 mm chord tolerance; review its boundary.'))
            if not valid: raise BridgeError('NATIVE_SECTION_FAILED', 'Rhino returned an unusable section curve.')
            points = [[float(p.X) * unit_scale, float(p.Y) * unit_scale] for p in polyline]
            segments.extend([[a, b] for a, b in zip(points, points[1:])])
        return segments

    floor = collect_profile_floor(profile, records, scale, tolerance_m, section_reader,
                                  lambda g: isinstance(g, Rhino.Geometry.Brep))
    floor['diagnostics'].extend(diagnostics)
    return floor
