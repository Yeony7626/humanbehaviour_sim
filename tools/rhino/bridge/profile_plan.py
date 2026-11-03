"""Explicit architectural selections; no guessed closures or door-leaf axes."""
import hashlib
import math

from .model import BridgeError, canonical, diagnostic
from .solid_plan import _geometry, _lines, _polygons, section_shape


def _door(spec, by_id, walls, tolerance):
    LineString, _, _, unary_union = _geometry()
    ids=spec['frameIds']+spec['leafIds']
    if any(key not in by_id or by_id[key]['shape'].is_empty for key in ids):
        raise BridgeError('DOOR_ASSEMBLY_INCOMPLETE','A selected doorway component does not cross this floor section.',details=ids)
    jambs=_polygons(unary_union([by_id[key]['shape'] for key in spec['frameIds']]))
    if len(jambs)!=2 or any(p.interiors for p in jambs):
        raise BridgeError('UNSUPPORTED_DOOR_FRAME','The selected frame must section into exactly two solid jambs.',details=spec['frameIds'])
    a,b=sorted(jambs,key=lambda p:(p.centroid.x,p.centroid.y))
    origin=[(a.centroid.x+b.centroid.x)/2,(a.centroid.y+b.centroid.y)/2]
    vector=[b.centroid.x-a.centroid.x,b.centroid.y-a.centroid.y]; separation=math.hypot(*vector)
    if separation<.1 or separation>10:
        raise BridgeError('UNSUPPORTED_DOOR_FRAME','The native jamb spacing is outside the supported doorway range.',details=spec['frameIds'])
    unit=[v/separation for v in vector]
    def point(t): return [origin[i]+t*unit[i] for i in (0,1)]
    def projection(p): return sum((p[i]-origin[i])*unit[i] for i in (0,1))
    ray=LineString([point(-separation/2-.5),point(separation/2+.5)])
    ranges=[]
    for jamb in (a,b):
        hits=[projection(p) for line in _lines(ray.intersection(jamb)) for p in line.coords]
        if len(hits)<2 or jamb.distance(walls)>tolerance*2:
            raise BridgeError('DOOR_APERTURE_UNVERIFIED','Both native jambs must meet actual wall material.',details=ids)
        ranges.append((min(hits),max(hits)))
    lo,hi=ranges[0][1],ranges[1][0]
    aperture=LineString([point(lo),point(hi)])
    if hi-lo<.1 or aperture.intersection(walls.buffer(-tolerance)).length>tolerance:
        raise BridgeError('DOOR_APERTURE_UNVERIFIED','The frame does not bound a clear opening through the native wall.',details=ids)
    hits=[projection(p) for line in _lines(ray.intersection(walls)) for p in line.coords]
    negatives=[t for t in hits if t<lo]; positives=[t for t in hits if t>hi]
    if not negatives or not positives:
        raise BridgeError('DOOR_APERTURE_UNVERIFIED','The native doorway is not bracketed by wall material.',details=ids)
    leaf_lengths=[]; hinged=[]
    for key in spec['leafIds']:
        shape=by_id[key]['shape']; polygons=_polygons(shape)
        if len(polygons)!=1 or polygons[0].interiors:
            raise BridgeError('UNSUPPORTED_DOOR','Each selected door leaf needs one simple native section.',details=[key])
        coords=list(shape.simplify(tolerance*2,preserve_topology=True).exterior.coords)[:-1]
        if len(coords)!=4:
            raise BridgeError('UNSUPPORTED_DOOR','The selected door leaves must be rectangular.',details=[key])
        lengths=sorted(math.dist(p,q) for p,q in zip(coords,coords[1:]+coords[:1]))
        if lengths[0]>.25 or abs(lengths[-1]-lengths[-2])>tolerance*4:
            raise BridgeError('UNSUPPORTED_DOOR','The selected section is not a supported door panel.',details=[key])
        distances=[shape.distance(j) for j in (a,b)]; hinge=min(range(2),key=lambda i:distances[i])
        if distances[hinge]>.02:
            raise BridgeError('DOOR_APERTURE_UNVERIFIED','A selected door leaf no longer meets its frame.',details=[key])
        hinged.append(hinge);leaf_lengths.append(lengths[-1])
    if not 1<=len(leaf_lengths)<=2 or len(set(hinged))!=len(hinged) or abs(sum(leaf_lengths)-(hi-lo))>max(.05,(hi-lo)*.05):
        raise BridgeError('DOOR_ASSEMBLY_AMBIGUOUS','The selected leaves do not fit the frame opening.',details=ids)
    # Extend only through the verified jamb/wall bracket. No wall is removed.
    cut=LineString([point(max(negatives)-tolerance*2),point(min(positives)+tolerance*2)])
    return {'id':spec['id'],'frameId':spec['frameIds'][0],'frameIds':spec['frameIds'],
            'leafIds':spec['leafIds'],'center':origin,'unit':unit,'cut':cut,'aperture':aperture}


def reconstruct_profile(floor, scale):
    LineString, Polygon, polygonize, unary_union = _geometry()
    section=floor['sectionData'];tolerance=section.get('toleranceM',.000001)
    if not math.isfinite(tolerance) or tolerance<=0 or tolerance>.001:
        raise BridgeError('UNSUPPORTED_MODEL_TOLERANCE','The selected model needs a positive architectural tolerance no larger than 1 mm.')
    objects=[];sheets=[];diagnostics=list(floor.get('diagnostics',[]))
    for obj in section['objects']:
        if not obj.get('isSolid',True):
            if obj['role'] in ('floor','door-frame','door-leaf'):
                raise BridgeError('OPEN_ARCHITECTURAL_SOLID','Selected slabs and doorway components must be solid.',details=[obj['id']])
            sheets.append(obj);continue
        objects.append({**obj,'shape':section_shape(obj['segments'],obj['id'])})
    by_id={o['id']:o for o in objects}
    if len(by_id)!=len(objects):raise BridgeError('DUPLICATE_SOURCE_ID','Native instance component IDs must be unique.')
    slab=unary_union([o['shape'] for o in objects if o['role']=='floor'])
    if slab.is_empty or not slab.is_valid:raise BridgeError('NO_FLOOR_SECTION','The selected slab has no valid native section.')
    walls=unary_union([o['shape'] for o in objects if o['role']=='wall'])
    blocked=unary_union([o['shape'] for o in objects if o['role'] in ('wall','window','door-frame')])
    clear=slab.difference(blocked)
    # Open sheets are not silently converted to area or discarded. Every exact
    # section segment must be outside the slab or covered by supported material.
    accounted_sheets=[]
    for obj in sheets:
        segments=obj['segments']
        if len(segments)>100000 or any(len(p)!=2 or not all(math.isfinite(v) for v in p) for segment in segments for p in segment):
            raise BridgeError('INVALID_SECTION','An open native surface contains an invalid section.',details=[obj['id']])
        lines=unary_union([LineString(s) for s in segments])
        uncovered=lines.intersection(slab).difference(blocked.buffer(tolerance))
        # Slab-boundary roundoff is bounded by the same source tolerance.
        uncovered=uncovered.intersection(slab.buffer(-tolerance))
        if uncovered.length>tolerance:
            raise BridgeError('OPEN_SURFACE_BARRIER_UNSUPPORTED','An open native surface introduces a barrier inside the walking area. Model it as a solid or explicitly review its boundary before connecting.',details=[obj['id']])
        if not lines.is_empty:
            accounted_sheets.append(obj['id'])
    if accounted_sheets:
        diagnostics.append(diagnostic('OPEN_SURFACE_ACCOUNTED_FOR','%d open surface sections are outside the selected floor or covered by solid barrier material within the source tolerance. Their original lines remain in the connector source record.'%len(accounted_sheets),sorted(accounted_sheets)))
    guides=section.get('guides',[])
    if guides:
        from shapely.geometry import Point
        walking_interior=slab.buffer(-tolerance).difference(blocked.buffer(tolerance))
        for guide in guides:
            points=guide.get('points',[]);segments=guide.get('segments',[])
            if len(points)+len(segments)>100000 or any(len(p)!=2 or not all(math.isfinite(v) for v in p) for p in points+[p for s in segments for p in s]):
                raise BridgeError('INVALID_SECTION','A native guide contains invalid plane-intersection coordinates.',details=[guide['id']])
            crossings=unary_union([Point(p) for p in points]+[LineString(s) for s in segments])
            if not crossings.intersection(walking_interior).is_empty:
                raise BridgeError('NATIVE_GUIDE_BARRIER_UNSUPPORTED','A non-solid native guide crosses the walking interior. Review its physical meaning before connecting; it has not been silently ignored.',details=[guide['id']])
        diagnostics.append(diagnostic('NATIVE_GUIDE_ACCOUNTED_FOR','%d native guide intersections are outside the floor or covered by solid barrier material within the source tolerance. Exact crossing points and segments remain in the connector source record.'%len(guides),sorted(g['id'] for g in guides)))
    specs=section['doorAssemblies']
    assigned=[key for spec in specs for key in spec['frameIds']+spec['leafIds']]
    door_ids={o['id'] for o in objects if o['role'] in ('door-frame','door-leaf') and not o['shape'].is_empty}
    if len(assigned)!=len(set(assigned)) or set(assigned)!=door_ids:
        raise BridgeError('DOOR_ASSEMBLY_INCOMPLETE','Every crossing door component must belong to exactly one explicit native assembly.',details=sorted(door_ids.symmetric_difference(assigned)))
    assemblies=[_door(spec,by_id,walls,tolerance) for spec in sorted(specs,key=lambda s:s['id'])]
    cells=list(polygonize(unary_union([clear.boundary]+[a['cut'] for a in assemblies])))
    cells=[p for p in cells if clear.covers(p.representative_point()) and p.area>1e-6]
    cells.sort(key=lambda p:(-round(p.centroid.y,5),round(p.centroid.x,5)))
    if not cells:raise BridgeError('NO_ROOMS','No usable spaces could be reconstructed from the selected floor.')
    if len(cells)>1000:raise BridgeError('MODEL_TOO_LARGE','Select a floor with at most 1,000 spaces.',413)
    if any(p.interiors for p in cells):raise BridgeError('ROOM_HOLES_UNSUPPORTED','A usable space encloses a void. Review connected analysis subdivisions; the void has not been filled.')
    if abs(sum(p.area for p in cells)-clear.area)>.0001:raise BridgeError('SPACE_AREA_MISMATCH','The derived spaces do not preserve the native walkable area.')
    pairs=[];signatures=[[] for _ in cells]
    for assembly in assemblies:
        matches=[]
        for i,a in enumerate(cells):
            for j in range(i+1,len(cells)):
                for shared in _lines(a.boundary.intersection(cells[j].boundary)):
                    if shared.length>.05 and shared.hausdorff_distance(assembly['aperture'])<tolerance*4:
                        matches.append((shared,i,j))
        if len(matches)!=1:raise BridgeError('DOOR_NOT_CONNECTED','A verified doorway must join exactly two derived spaces.',details=[assembly['id']])
        shared,i,j=matches[0];coords=list(shared.coords)
        if len(coords)!=2:raise BridgeError('UNSUPPORTED_DOOR','A derived threshold must be one straight segment.',details=[assembly['id']])
        pairs.append({'assembly':assembly,'segment':coords,'indices':[i,j]})
        normal=[-assembly['unit'][1],assembly['unit'][0]]
        for index in (i,j):
            p=cells[index].representative_point();sign=1 if (p.x-assembly['center'][0])*normal[0]+(p.y-assembly['center'][1])*normal[1]>0 else -1
            signatures[index].append([assembly['id'],sign])
    rooms=[];z=floor['elevation']
    for i,cell in enumerate(cells):
        signature=sorted(signatures[i]) or ['unconnected',round(cell.centroid.x-slab.centroid.x,2),round(cell.centroid.y-slab.centroid.y,2)]
        room_id='space-'+hashlib.sha256(canonical([floor['id'],signature]).encode()).hexdigest()[:24]
        rooms.append({'id':room_id,'name':'Space %d'%(i+1),'polygon':[[x/scale,y/scale,z] for x,y in list(cell.exterior.coords)[:-1]],'userText':{}})
        if not signatures[i]:diagnostics.append(diagnostic('UNCONNECTED_NATIVE_SPACE','This space has no modeled doorway to another space. Review the missing connection; no door was invented.',[room_id]))
    if len({r['id'] for r in rooms})!=len(rooms):raise BridgeError('ROOM_ID_AMBIGUOUS','The selected spaces have ambiguous source identities.')
    doors=[{'id':p['assembly']['id'],'line':[[x/scale,y/scale,z] for x,y in p['segment']],'userText':{}} for p in pairs]
    diagnostics.extend([
        diagnostic('DERIVED_NATIVE_SPACES','Spaces use actual slab and barrier sections. Door leaves are replaced by one frame-derived threshold per verified assembly; walls remain excluded.'),
        diagnostic('ROOM_NAMES_NOT_SUPPLIED','Source room names and uses are unknown. Review programme and occupancy before running.'),
        diagnostic('ARRIVAL_NOT_SUPPLIED','No arrival access or population was supplied. Review arrival access before running.'),
        diagnostic('NATIVE_FURNITURE_NOT_SUPPLIED','No furniture or activity targets were mapped for this floor. Review activity destinations before running.')])
    return {**floor,'layers':{'Rooms':rooms,'Doors':doors},'diagnostics':diagnostics,
            'sectionMetrics':{'slabAreaM2':slab.area,'walkableAreaM2':clear.area,'roomAreasM2':[p.area for p in cells],
                'physicalDoorCount':len(doors),'analysisSeamCount':0,'openSurfaceCount':len(sheets),'guideCount':len(guides),
                'doorAssemblies':[{'doorId':p['assembly']['id'],'frameId':p['assembly']['frameId'],'frameIds':p['assembly']['frameIds'],
                    'leafIds':p['assembly']['leafIds'],'widthM':LineString(p['segment']).length,'rooms':[rooms[i]['id'] for i in p['indices']]} for p in pairs]}}
