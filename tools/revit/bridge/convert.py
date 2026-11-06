"""Pure conversion of native Revit room boundaries and verified wall cutouts.

The existing XY/Z-up frame label is retained for plan.json compatibility.
Coordinates arrive in metres, already converted by Revit's UI-thread adapter.
"""
import hashlib
import math
import re
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union, polygonize_full
from tools.rhino.bridge.model import BridgeError, canonical, diagnostic
from .programme import programme_from_room
from .enclosures import detect_enclosures,failed_material_regions
from .arrivals import discover_arrivals

PROTOCOL = 'behavior-sim-revit/1'


def selections(source, building=False):
    """Room-bearing level selections. building=True (spec §11.8 W1): a grade level also keeps the sections of multistorey
    rooms based on another level (lift cars, stairs), which the whole-building assembly renames per level."""
    for level in sorted(source['levels'], key=lambda l: (l['elevationM'], l['id'])):
        if not any(r.get('levelId') == level['id'] and r.get('areaM2',0) > .001 and r.get('loops') for r in source['rooms']): continue
        for phase in source['phases']:
            rooms = []
            for room in source['rooms']:
                if room.get('phaseId') != phase['id'] or room.get('areaM2',0) <= .001: continue
                if level.get('grade') is True and room.get('levelId') != level['id'] and not building: continue
                if source.get('sectionMode') != 'walking-height' and room.get('levelId') == level['id'] and room.get('loops'): rooms.append(room)
                else:
                    section = next((s for s in room.get('sections',[]) if s['levelId'] == level['id']),None)
                    if not section: continue
                    loops = section.get('loops')
                    if loops is None:
                        lines = [LineString([(round(p[0],6),round(p[1],6)) for p in segment]) for segment in section['segments']]
                        polygons, cuts, dangles, invalid = polygonize_full(unary_union(lines))
                        # Zero-area slivers of the section linework (Snowdon Green Roof R100) are below the review's 0.001 m² minimum.
                        shapes = sorted((p for p in polygons.geoms if p.area >= 1e-3),key=lambda p:-p.area)
                        if not shapes or any(not item.is_empty for item in (cuts,dangles,invalid)):
                            rooms.append({**room,'loops':[], 'sectionError':'Incomplete or invalid native room section linework'})
                            continue
                        outer = shapes[0]
                        loops = [{'points':list(outer.exterior.coords)[:-1]}]+[{'points':list(h.coords)[:-1]} for h in outer.interiors]
                        shell = Polygon(outer.exterior)
                        if any(not shell.covers(p) for p in shapes[1:]):
                            loops += [{'points':list(p.exterior.coords)[:-1]} for p in shapes[1:] if not shell.covers(p)]
                    rooms.append({**room,'loops':loops,'sectionLevelId':level['id']})
            if rooms:
                yield level['id'] + ':' + phase['id'], level, phase, rooms


def build_status(source):
    floors = [{'id': key, 'name': level['name'] + ' · ' + phase['name'] + (' · '+source['selectionLabel'] if source.get('selectionLabel') else ''), 'elevationM': level['elevationM'], 'roomCount': len(rooms),
               'furnitureCount': sum(f.get('levelId') == level['id'] and f.get('phaseId',phase['id'])==phase['id'] for f in source.get('furnishings', []))} for key, level, phase, rooms in selections(source)]
    from .assembly import assembly_choices
    from .building import building_choices
    floors=assembly_choices(source)+building_choices(source)+floors
    return {'protocol': PROTOCOL, 'application': 'Revit', 'applicationVersion': source['applicationVersion'], 'document': source['document'],
            'floors': floors, 'ready': bool(floors), 'diagnostics': list(source.get('diagnostics', [])) + [diagnostic('REVIEW_REQUIRED', 'Native Revit room names and finish boundaries. Review room uses, door widths and arrival access before running.'), diagnostic('HOST_DOCUMENT_ONLY', 'Reading the architectural document only. Linked-model contents are not imported.')]}


def _polygon(room):
    if room.get('sectionError'): raise ValueError(room['sectionError'])
    loops = [Polygon(loop['points']) for loop in room['loops']]
    if any(not p.is_valid or p.area < .0001 for p in loops): raise ValueError('Invalid boundary loop')
    loops.sort(key=lambda p: -p.area)
    outer = loops[0]
    if any(not outer.contains(p) for p in loops[1:]): raise ValueError('Disconnected room regions are unsupported')
    poly = Polygon(outer.exterior.coords, [p.exterior.coords for p in loops[1:]])
    if not poly.is_valid: raise ValueError('Overlapping or nested boundary holes')
    return poly


def _coords(poly):
    return [[round(x, 8), round(y, 8)] for x, y in list(poly.exterior.coords)[:-1]]


def _obstacles_before_open_edges(source,level,phase,level_id,rooms,obstacles):
    """Spec §11.8 W10 step 2, amendment (a): the level's plan obstacles as assembled before W10 runs (room voids, native raised
    surfaces, native furniture). Only outdoor-room levels pay for it; the plan's own surface / furniture pass runs later, as built."""
    if not any((r.get('sourceUse') or {}).get('kind')=='outdoor' for r in rooms):return []
    from .surfaces import surface_review
    from .furnishings import import_furnishings
    draft={'levels':[{'id':level_id}],'rooms':rooms,'obstacles':list(obstacles),'targets':[]}
    draft['obstacles'].extend(surface_review(source,level,phase,draft)['obstacles'])
    draft['obstacles'].extend(import_furnishings(source,level,phase,draft)['obstacles'])
    return draft['obstacles']

def _cutout_span(door, elevation, *, allow_raised=False):
    cutout = door.get('cutout')
    width = float(door.get('widthM', 0))
    if door.get('hostCurveType') != 'Line': raise ValueError('Only verified straight wall hosts are supported')
    if not cutout or width <= .05 or not door.get('point'): raise ValueError('Missing native cutout or nominal door width')
    u = door['tangent']; length = math.hypot(*u)
    if length < .99 or length > 1.01: raise ValueError('Invalid wall direction')
    u = (u[0]/length, u[1]/length); n = (-u[1], u[0]); c = door['point']
    def local(p): return ((p[0]-c[0])*u[0]+(p[1]-c[1])*u[1], (p[0]-c[0])*n[0]+(p[1]-c[1])*n[1])
    def world(x, y): return (c[0]+u[0]*x+n[0]*y, c[1]+u[1]*x+n[1]*y)
    normals = [local(p)[1] for p in cutout]
    if max(normals)-min(normals) > .00001: raise ValueError('Non-planar or slanted native cutout is unsupported')
    # Intersect the actual cut loop at walking section height; reject non-planar/partial openings.
    zs = [p[2] for p in cutout]
    if (min(zs) > elevation + .05 and not allow_raised) or max(zs) < elevation + 1.2: raise ValueError('Cutout does not span the walking section')
    hits = []
    for p, q in zip(cutout, cutout[1:]+cutout[:1]):
        if (p[2] <= elevation+1.2 < q[2]) or (q[2] <= elevation+1.2 < p[2]):
            t = (elevation+1.2-p[2])/(q[2]-p[2]); hits.append(local((p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])))[0])
    if len(hits) != 2: raise ValueError('Cutout is not one supported aperture at walking height')
    lo, hi = sorted(hits); width = min(width, hi-lo)
    if width <= .05: raise ValueError('Invalid cutout width')
    mid = (lo+hi)/2; lo, hi = mid-width/2, mid+width/2
    depth = float(door.get('hostWidthM', 0)) + .08
    if not .08 <= depth <= 2: raise ValueError('Unsupported wall thickness')
    return local,world,lo,hi,width,depth


def _street_segment(door,poly,elevation,*,allow_raised=False):
    local,world,lo,hi,width,depth=_cutout_span(door,elevation,allow_raised=allow_raised)
    mid=(lo+hi)/2
    hit=poly.intersection(LineString([world(mid,-depth),world(mid,depth)]))
    if hit.geom_type!='LineString' or hit.is_empty: raise ValueError('Exterior cutout does not meet one supported room boundary')
    contact=min((local(p)[1] for p in hit.coords),key=abs)
    segment=[world(lo,contact),world(hi,contact)]
    if poly.boundary.buffer(.000001).intersection(LineString(segment)).length<width-1e-5: raise ValueError('Exterior door does not lie along the native room boundary')
    return segment


def _door_aperture_evidence(door):
    """A curtain cell is a nominal panel opening, never measured clear width."""
    if door.get('cutout'): return door
    cell=door.get('curtainCell') or door.get('nominalPanelOpening')
    if not cell or cell.get('panelId')!=door['id'] or cell.get('hostId')!=door.get('hostId'): return door
    points=cell.get('points')
    if not points or len(points)>256 or any(len(p)!=3 or any(not math.isfinite(v) for v in p) for p in points): return door
    # Adjacent tessellated edges repeat vertices. A single planar rectangular
    # curtain cell is required; skew, holes and non-rectangular cells are withheld.
    points=list(dict.fromkeys(tuple(p) for p in points))
    if len(points)!=4:return door
    tangent=door.get('tangent',[])
    if len(tangent)!=2 or abs(math.hypot(*tangent)-1)>.001:return door
    normal=(-tangent[1],tangent[0])
    ns=[p[0]*normal[0]+p[1]*normal[1] for p in points]
    us=[p[0]*tangent[0]+p[1]*tangent[1] for p in points]
    zs=[p[2] for p in points]
    if max(ns)-min(ns)>1e-5 or len({round(u,5) for u in us})!=2 or len({round(z,5) for z in zs})!=2:return door
    if len({(round(u,5),round(z,5)) for u,z in zip(us,zs)})!=4:return door
    nominal=bool(door.get('nominalPanelOpening')) and not door.get('curtainCell')
    return {**door,'cutout':[list(p) for p in points],'point':[sum(p[i] for p in points)/4 for i in (0,1)],'apertureSource':('Native curtain-door family geometry and nominal Width/Height; review proposal, not measured cutout' if nominal else 'Native curtain-grid cell matched to door panel; nominal width; clear passage needs review'),**({'reviewNote':'Curtain door proposal from native family geometry and nominal dimensions. Check jamb clearance and public access before running.'} if nominal else {})}


def _supported_threshold(door,elevation):
    contacts=door.get('floorContacts')
    if not door.get('cutout') or not isinstance(contacts,list) or len(contacts)!=2:return None
    heights=[c.get('topM') for c in contacts]
    if any(not isinstance(z,(int,float)) or not math.isfinite(z) for z in heights):return None
    if max(abs(z-elevation) for z in heights)>.4 or min(abs(z-elevation) for z in heights)>.05:return None
    bottom=min(p[2] for p in door['cutout'])
    if abs(bottom-max(heights))>.05 and not 0<bottom-min(heights)<=.15:return None
    return max(bottom,*heights)-min(heights)


def _aperture(door, a, b, elevation, *, allow_raised=False):
    local,world,lo,hi,width,depth=_cutout_span(door,elevation,allow_raised=allow_raised)
    mid=(lo+hi)/2
    probe = LineString([world(mid,-depth),world(mid,depth)])
    contacts = []
    for poly in (a,b):
        hit = poly.intersection(probe)
        if hit.is_empty: raise ValueError('Cutout does not meet both native room boundaries')
        ys = [local(p)[1] for p in hit.coords] if hit.geom_type == 'LineString' else []
        if not ys: raise ValueError('Ambiguous native room contact')
        contacts.append(min(ys, key=abs))
    va, vb = contacts
    if va*vb > 1e-8 or abs(va-vb) > depth: raise ValueError('Rooms do not bracket the native wall aperture')
    center = (va+vb)/2
    patches = []
    for v in (va,vb):
        low, high = sorted((v,center))
        # Tiny overlap ensures a robust union, while extension ends exactly at the threshold.
        if v < center: low -= .000001
        else: high += .000001
        patches.append(Polygon([world(lo,low),world(hi,low),world(hi,high),world(lo,high)]))
    result = [poly.union(patch) for poly,patch in zip((a,b),patches)]
    if any(p.geom_type != 'Polygon' or not p.is_valid for p in result): raise ValueError('Aperture creates invalid or disconnected room geometry')
    segment = [world(lo,center),world(hi,center)]
    threshold = LineString(segment)
    if any(p.boundary.intersection(threshold).length < width-1e-5 for p in result): raise ValueError('Threshold is not shared by both room boundaries')
    return result, segment


def build_snapshot(source, document_id, level_id, building=False):
    if source['document']['id'] != document_id: raise BridgeError('DOCUMENT_CHANGED', 'The active Revit document changed. Reconnect.', 409)
    if level_id.startswith('ground:'):
        from .assembly import build_assembly
        return build_assembly(source,document_id,level_id)
    if level_id.startswith('building:'):
        from .building import build_building
        return build_building(source,document_id,level_id)
    selection = next((row for row in selections(source, building) if row[0] == level_id), None)
    if selection is None: raise BridgeError('UNKNOWN_LEVEL', 'The selected Revit level and phase are unavailable.', 404)
    _, level, phase, native_rooms = selection
    grade=level.get('grade') is True or level.get('name','').strip().lower() in ('ground','ground floor','ground level')
    failed_regions=failed_material_regions(source,level['id'],phase['id'])
    diagnostics = list(source.get('diagnostics', [])); polys = {}; room_rows = {}
    spanning=[room for room in native_rooms if room.get('levelId') != level['id']]
    if spanning:
        diagnostics.append(diagnostic('SPANNING_ROOM_SECTIONS', 'Spaces crossing levels: '+', '.join(r['name'] for r in spanning)+'. These are room-volume sections, not verified horizontal walking surfaces. Check landings, mezzanines and atrium voids before whole-floor simulation.', [r['id'] for r in spanning]))
    for room in sorted(native_rooms, key=lambda r: r['id']):
        try:
            poly = _polygon(room)
            if any(poly.intersection(p).area > .001 for p in polys.values()): raise ValueError('Overlapping native rooms')
            # A shared-edge sliver under the review's 0.001 m² minimum (Snowdon Bandstand R101 on Green Roof R100: 0.0005 m²)
            # is trimmed from this room, so the outlines no longer overlap.
            touching=[p for p in polys.values() if poly.intersection(p).area > 1e-9]
            if touching:
                trimmed=poly.difference(unary_union(touching))
                parts=sorted(getattr(trimmed,'geoms',[trimmed]),key=lambda g:-g.area)
                if not parts or parts[0].geom_type!='Polygon' or not parts[0].is_valid or poly.area-parts[0].area>.001: raise ValueError('Overlapping native rooms')
                poly=parts[0]
            polys[room['id']] = poly; room_rows[room['id']] = room
        except (ValueError, TypeError) as error:
            diagnostics.append(diagnostic('UNSUPPORTED_ROOM', 'Room %s withheld: %s' % (room.get('name'), error), [room['id']]))
    if not polys: raise BridgeError('NO_ROOMS', 'No supported Revit room outlines on this level/phase.')
    nested = [rid for rid,p in polys.items() if any(Polygon(p.exterior).intersection(q).area > .0001 and p.intersection(q).area <= .0001 for other,q in polys.items() if other != rid)]
    def shaft_section(other):
        # A lift / stair section based on another level, passing through the outer room's void (Snowdon roof: lift E2 in
        # the overrun void of Green Roof R100). The void stays a blocking obstacle; the pass-through section is dropped here.
        row=room_rows[other]
        return row.get('levelId')!=level['id'] and (programme_from_room(row).get('sourceUse') or {}).get('kind') in ('stair','elevator','elevator-shaft')
    for rid in list(nested):
        inner=[o for o,q in polys.items() if o!=rid and Polygon(polys[rid].exterior).intersection(q).area>.0001 and polys[rid].intersection(q).area<=.0001]
        if inner and all(shaft_section(o) for o in inner):
            for o in inner: del polys[o]; del room_rows[o]
            diagnostics.append(diagnostic('PASS_THROUGH_SHAFT_IN_VOID','Lift or stair section passing through the void of '+(room_rows[rid].get('name') or rid)+' is not drawn on this level; the void blocks walking.',inner))
            nested.remove(rid)
    for rid in nested:
        diagnostics.append(diagnostic('NESTED_ROOM_UNSUPPORTED', 'Outer room withheld because its void contains another room; simple room polygons cannot represent this nesting safely.', [rid]))
        del polys[rid]
    if not polys: raise BridgeError('NO_ROOMS', 'No supported non-nested Revit rooms on this floor.')
    enclosures={'rooms':[],'doorRooms':{},'diagnostics':[],'nested':[],'services':[]}
    if not source.get('selectionRoomIds'):
        enclosures=detect_enclosures(source,level['id'],phase['id'],polys)
        diagnostics.extend(enclosures['diagnostics'])
        for row in enclosures['rooms']:
            polys[row['id']]=row['polygon'];room_rows[row['id']]=row
    doors = []; provenance = []
    def swing(door, threshold, pair, to_room):
        # Revit: a door swings to its facing side, which is also its To Room (A, checked on Snowdon S10). Facing is
        # recovered from the captured tangent (tangent = facing rotated +90°). Only an ordinary door carries `swing`.
        if threshold.get('kind')!='door':return {}
        t=door.get('tangent');p=door.get('point')
        if isinstance(t,list) and len(t)==2 and isinstance(p,list) and len(p)>=2:
            probe=Point(p[0]+t[1]*.5,p[1]-t[0]*.5)
            for side,rid in (('into-a',pair[0]),('into-b',pair[1])):
                if rid in polys and polys[rid].contains(probe):return {'swing':side}
            back=Point(p[0]-t[1]*.5,p[1]+t[0]*.5)
            if pair[1]=='outside' and pair[0] in polys and polys[pair[0]].contains(back):return {'swing':'into-b'}
        if to_room in pair:return {'swing':'into-a' if pair[0]==to_room else 'into-b'}
        return {}
    for door in sorted(source['doors'], key=lambda d: d['id']):
        door=_door_aperture_evidence(door)
        if grade and door.get('levelId') and door['levelId']!=level['id']:continue
        cutout=door.get('cutout')
        if cutout and not min(p[2] for p in cutout) <= level['elevationM']+1.2 <= max(p[2] for p in cutout) and door.get('levelId') != level['id']: continue
        rel = next((r for r in door['relations'] if r['phaseId'] == phase['id']), {})
        native_to=rel.get('to')
        if door['id'] in enclosures['doorRooms']:
            pair=enclosures['doorRooms'][door['id']];rel={'from':pair[0],'to':pair[1]}
        ids = [rel.get('from'),rel.get('to')]
        if not any(i in polys for i in ids): continue
        floor_rise=_supported_threshold(door,level['elevationM']) if grade else None
        threshold={'kind':'steps','rise_m':round(floor_rise,8)} if floor_rise is not None and floor_rise>.05 else {'kind':'door'}
        threshold_note=('Native cutout and floor surfaces show a modeled %.0f mm raised threshold; imported as steps. Verify the sill in the model; this is not a level accessible doorway.' % (floor_rise*1000)) if threshold['kind']=='steps' else door.get('reviewNote')
        if grade and door.get('hostFunction')=='Exterior' and ids.count(None)==1 and sum(i in polys for i in ids)==1:
            rid=next(i for i in ids if i in polys)
            try:
                segment=_street_segment(door,polys[rid],level['elevationM'],allow_raised=floor_rise is not None)
                if failed_regions is None or any(LineString(segment).intersects(region) for region in failed_regions): raise ValueError('Exterior threshold intersects unreadable structural bounds')
                doors.append({'id':door['id'],'level':level_id,**threshold,**swing(door,threshold,[rid,'outside'],native_to),'segment':[[round(x,8),round(y,8)] for x,y in segment],'rooms':[rid,'outside'],**({'label':door['mark']} if door.get('mark') else {}),**({'reviewNote':threshold_note} if threshold_note else {})})
                provenance.append({'id':door['id'],'cutout':door['cutout'],'nominalWidthM':door['widthM'],'hostWidthM':door.get('hostWidthM'),'hostFunction':door['hostFunction'],'apertureSource':door.get('apertureSource','Native wall cutout'),'widthSource':door.get('widthSource','DOOR_WIDTH parameter'),**({'floorContacts':door['floorContacts']} if floor_rise is not None else {})})
            except (ValueError,TypeError) as error: diagnostics.append(diagnostic('UNVERIFIED_EXTERIOR_ENTRY','Exterior entry withheld: '+str(error),[door['id']]))
            continue
        if len(set(ids)) != 2 or not all(i in polys for i in ids):
            diagnostics.append(diagnostic('UNRESOLVED_DOOR_ROOM', 'Door has an unresolved or excluded adjacent room; no arrival was inferred.', [door['id']]))
            continue
        try:
            correction=source.get('enclosureHints',{}).get('doorCorrections',{}).get(door['id'],{})
            approved=correction.get('condition')=='level-door'
            new, segment = _aperture(door, polys[ids[0]], polys[ids[1]], level['elevationM'],allow_raised=approved or floor_rise is not None)
            if failed_regions is None or any(new[i].difference(polys[ids[i]]).intersection(region).area>1e-10 for i in range(2) for region in failed_regions):
                raise ValueError('Added doorway passage intersects unreadable structural bounds, or their location is unknown')
            width=LineString(segment).length
            gap=sum(new[i].area-polys[ids[i]].area for i in range(2))/width
            if gap > door.get('hostWidthM',0)+.01:
                diagnostics.append(diagnostic('ADDITIONAL_FINISH_DEPTH', 'Door finish-face gap exceeds nominal host thickness by %.1f mm. The connecting strip is a review proposal; verify additional finish/adjacent material before relying on it.' % ((gap-door.get('hostWidthM',0))*1000), [door['id']]))
            if any(new[i].intersection(poly).area > .0001 for i in range(2) for rid, poly in polys.items() if rid != ids[i] and rid != ids[1-i]): raise ValueError('Aperture overlaps another room')
            polys.update(zip(ids,new))
            doors.append({'id':door['id'], 'level':level_id, **threshold, **swing(door,threshold,ids,native_to), 'segment':[[round(x,8),round(y,8)] for x,y in segment], 'rooms':ids,**({'label':door['mark']} if door.get('mark') else {}),**({'reviewNote':threshold_note} if threshold_note else {})})
            evidence={'id':door['id'], 'cutout':door['cutout'], 'nominalWidthM':door['widthM'], 'hostWidthM':door.get('hostWidthM'), 'finishFaceGapM':gap, 'widthSource':door.get('widthSource','DOOR_WIDTH parameter')}
            if floor_rise is not None:evidence['floorContacts']=door['floorContacts']
            if door.get('apertureSource'):evidence['apertureSource']=door['apertureSource']
            if approved:
                evidence.update({'sourceSillOffsetM':min(p[2] for p in door['cutout'])-level['elevationM'],'correctionEvidence':correction['evidence']})
                doors[-1]['reviewNote']=('Owner correction: treat the modeled +%.0f mm opening offset as an ordinary level door. Original model evidence is retained.' % (evidence['sourceSillOffsetM']*1000)) if evidence['sourceSillOffsetM']>.05 else 'Owner confirmed an ordinary level door. The current model opening is already at floor level.'
                diagnostics.append(diagnostic('OWNER_DOOR_OFFSET_CORRECTION',(door.get('mark') or door['id'])+': ordinary level door per owner correction; original modeled opening bottom retained in provenance.',[door['id']]))
            provenance.append(evidence)
        except (ValueError, TypeError, AttributeError) as error:
            diagnostics.append(diagnostic('UNVERIFIED_DOOR_APERTURE', 'Door withheld: %s' % error, [door['id']]))
    from .assembly import verified_open_boundaries
    open_doors,open_provenance,open_diagnostics=verified_open_boundaries(source,level,phase,polys,room_rows)
    doors.extend(open_doors);provenance.extend(open_provenance);diagnostics.extend(open_diagnostics)
    obstacles = []
    for rid, poly in polys.items():
        for index, hole in enumerate(poly.interiors):
            obstacles.append({'id':rid+'-void-'+str(index), 'level':level_id, 'polygon':_coords(Polygon(hole)), 'height_m':3, 'name':'Native room boundary void'})
    rooms=[]
    for rid,poly in polys.items():
        row=room_rows[rid];programme=programme_from_room(row)
        if programme.get('tag')=='unit':
            bedrooms=[]
            for child in native_rooms:
                if child['id']==rid or not re.search(r'\bbed\s*room\b|\bbedroom\b',child['name'],re.I) or programme_from_room(child).get('tag')=='unit': continue
                try:
                    if Polygon(poly.exterior).covers(_polygon(child)): bedrooms.append(child['id'])
                except (ValueError,TypeError): pass
            programme=programme_from_room({**row,'detectedBedroomCount':len(bedrooms)})
            if row.get('levelId') and row['levelId']!=level['id']:
                owner_level=next((l['name'] for l in source.get('referenceLevels',source['levels']) if l['id']==row['levelId']),'another level')
                programme={'tag':'other','capacity':0,'reviewRole':'upper-unit-volume','sourceUse':{'kind':'upper-unit-volume','label':'Upper part of unit — entry on '+owner_level,'evidence':'Native Room belongs to '+owner_level+'. This section is context on the selected floor; it creates no second household or independent entry requirement.'}}
                diagnostics.append(diagnostic('UPPER_UNIT_CONTEXT',row['name']+' belongs to '+owner_level+'; upper section retained as context, with no independent household on this floor.',[rid]))
        elif building and row.get('levelId') and row['levelId']!=level['id'] and (programme.get('sourceUse') or {}).get('kind') not in ('stair','elevator','elevator-shaft'):
            # Spec §11.8 W1 (whole building): a room's volume section on another level is not a second room. Same
            # rule as the upper part of a unit: context only, no demand, so a café or shop is simulated once, on its own level.
            owner_level=next((l['name'] for l in source.get('referenceLevels',source['levels']) if l['id']==row['levelId']),'another level')
            programme={'tag':'other','capacity':0,'reviewRole':'upper-unit-volume','sourceUse':{'kind':'upper-unit-volume','label':'Upper part of room — floor on '+owner_level,'evidence':'Native Room belongs to '+owner_level+'. This section of its volume is context on this level, with no destination or demand of its own.'}}
            diagnostics.append(diagnostic('UPPER_ROOM_CONTEXT',row['name']+' belongs to '+owner_level+'; its section here is context only, with no demand.',[rid]))
        rooms.append({'id':rid,'level':level_id,'label':(row.get('number','')+' · '+row['name']).strip(' ·'),'polygon':_coords(poly),**programme,**row.get('programme',{})})
    if building and level.get('grade') is True:
        # Spec §11.8 W10: open edges of recognised outdoor rooms are street thresholds (`building:` path only).
        from .assembly import open_edge_runs
        edge_doors,edge_provenance,edge_diagnostics=open_edge_runs(source,level,phase,level_id,polys,rooms,doors,plan_obstacles=_obstacles_before_open_edges(source,level,phase,level_id,rooms,obstacles))
        doors.extend(edge_doors);provenance.extend(edge_provenance);diagnostics.extend(edge_diagnostics)
    diagnostics.append(diagnostic('NOMINAL_DOOR_WIDTH', 'Door spans use the smaller of the native wall cutout and nominal family Width. Check clear jamb width; door frames/leaf clearance are not measured.', [d['id'] for d in doors]))
    diagnostics.append(diagnostic('ESTIMATED_DESTINATIONS', 'Native furniture is inventoried but footprints/seating are not imported. Review programmes and occupancy; generated destinations are estimates.'))
    connected = {i for d in doors for i in d['rooms']}
    for room in rooms:
        if room['id'] not in connected and room.get('reviewRole')!='upper-unit-volume': diagnostics.append(diagnostic('UNCONNECTED_NATIVE_SPACE','No verified door connects '+room['label']+'.', [room['id']]))
    plan = {'schema_version':'1.0', 'id':'revit-floor-'+level_id, 'name':source['document']['name']+' · '+level['name']+' · '+phase['name'], 'units':'m', 'frame':'rhino-world-xy-zup', 'epsilon_m':.01,
            'levels':[{'id':level_id,'name':level['name']+' · '+phase['name']+(' · '+source['selectionLabel'] if source.get('selectionLabel') else ''),'elevation_m':level['elevationM'],'kind':'ground' if grade else 'typical'}], 'rooms':rooms,'doors':doors,'obstacles':obstacles,
            'targets':[],'entrances':[],'vertical_links':[],'zones':[],'service_points':[],
            'native_source':{'application':'Revit','documentId':source.get('persistentProjectId',document_id),'levelId':level['id'],'phaseId':phase['id'],'selectedRoomIds':source.get('selectionRoomIds'),'doorProvenance':provenance,
                'derivedEnclosures':[{key:r[key] for key in ('id','name','wallIds','doorIds','fixtureIds')} for r in enclosures['rooms']], 'serviceFixtures':enclosures['services'],
                'unreadableStructuralBounds':None if failed_regions is None else [list(region.bounds) for region in failed_regions],
                'furnishingLocations':[{k:v for k,v in f.items() if k not in ('solidTriangles',)} for f in source.get('furnishings',[]) if f.get('levelId')==level['id'] and f.get('phaseId')==phase['id']],
                'groundGeometry':[g for g in source.get('groundGeometry',[]) if g.get('phaseId')==phase['id']]}}
    arrivals=discover_arrivals(source,level,phase,plan,keep_links=building)
    plan['vertical_links']=arrivals['links'];plan['entrances']=arrivals['entrances']
    plan['native_source']['arrivalProvenance']=arrivals['provenance']
    if building: plan['native_source']['arrivalShafts']=list(arrivals['shafts'])
    diagnostics.extend(arrivals['diagnostics'])
    for rid in arrivals['shafts']:
        room=next(r for r in plan['rooms'] if r['id']==rid)
        room.update({'tag':'other','capacity':0,'reviewRole':'elevator-shaft','sourceUse':{'kind':'elevator-shaft','label':'Lift / elevator shaft','evidence':'Native Revit elevator-door fixture, enclosed lift room and no native floor support inside the shaft.'}})
        plan['obstacles'].append({'id':'web-review-lift-shaft-'+rid,'level':level_id,'polygon':room['polygon'],'walk':'blocks','height_m':3,'name':'Lift / elevator shaft (source proposal)'})
    from .surfaces import surface_review
    surfaces=surface_review(source,level,phase,plan)
    plan['obstacles'].extend(surfaces['obstacles']);plan['native_source']['walkingSurfaceAudit']=surfaces['audit']
    plan['native_source']['raisedSurfaceProvenance']=surfaces['provenance'];diagnostics.extend(surfaces['diagnostics'])
    from .furnishings import import_furnishings
    furnishings=import_furnishings(source,level,phase,plan)
    plan['obstacles'].extend(furnishings['obstacles']);plan['targets'].extend(furnishings['targets'])
    plan['native_source']['furnishingProvenance']=furnishings['provenance'];diagnostics.extend(furnishings['diagnostics'])
    return {'protocol':PROTOCOL,'document':source['document'],'levelId':level_id,'revision':hashlib.sha256(canonical(plan).encode()).hexdigest(),'plan':plan,'diagnostics':diagnostics}
