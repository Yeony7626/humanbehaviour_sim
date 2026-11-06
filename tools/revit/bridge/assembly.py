"""Bounded native ground assembly. No elevation remapping or proximity links."""
import hashlib
from tools.rhino.bridge.model import BridgeError,canonical,diagnostic


def members(source,phase_id):
    from .convert import selections
    return [row for row in selections(source) if row[1].get('grade') is True and row[2]['id']==phase_id]


def assembly_choices(source):
    choices=[]
    for phase in source['phases']:
        rows=members(source,phase['id'])
        if 2<=len(rows)<=4:
            choices.append({'id':'ground:'+phase['id'],'name':'Whole ground floor · '+phase['name'],
                'elevationM':min(row[1]['elevationM'] for row in rows),'roomCount':sum(len(row[3]) for row in rows),
                'furnitureCount':sum(f.get('levelId') in {row[1]['id'] for row in rows} and f.get('phaseId',phase['id'])==phase['id'] for f in source.get('furnishings',[]))})
    return choices


def build_assembly(source,document_id,selection_id):
    from .convert import build_snapshot,PROTOCOL
    phase_id=selection_id.removeprefix('ground:');rows=members(source,phase_id)
    if not 2<=len(rows)<=4:raise BridgeError('UNKNOWN_LEVEL','The bounded ground assembly needs two to four explicitly configured native grade levels in one phase.',404)
    snapshots=[build_snapshot(source,document_id,row[0]) for row in rows]
    first=snapshots[0]['plan']
    plan={key:value for key,value in first.items() if key not in ('native_source','levels','rooms','doors','targets','obstacles','entrances','vertical_links','zones','service_points')}
    plan.update(id='revit-'+selection_id,name=source['document']['name']+' · Whole ground floor')
    for key in ('levels','rooms','doors','targets','obstacles','entrances','vertical_links','zones','service_points'):
        objects={}
        for snapshot in snapshots:
            for item in snapshot['plan'][key]:
                if item['id'] in objects and objects[item['id']]!=item:
                    raise BridgeError('GROUND_IDENTITY_CONFLICT','A native object has conflicting geometry or level identity across ground selections.')
                objects[item['id']]=item
        plan[key]=list(objects.values())
    source_level_kinds=[{'id':level['id'],'kind':level['kind']} for level in plan['levels']]
    # Contract 1 reserves kind=ground for the primary datum. Every native
    # grade remains explicit without changing any level identity or elevation.
    plan['levels']=[{**level,'kind':'ground' if index==0 else 'typical','grade':True} for index,level in enumerate(plan['levels'])]
    if plan['entrances']:
        total=sum(e.get('arrival_share',0) for e in plan['entrances'])
        if total>0:plan['entrances']=[{**e,'arrival_share':e.get('arrival_share',0)/total} for e in plan['entrances']]
    level_ids=[row[1]['id'] for row in rows]
    plan['native_source']={'application':'Revit','documentId':source.get('persistentProjectId',document_id),'phaseId':phase_id,
        'groundAssembly':{'id':selection_id,'levelIds':level_ids,'phaseId':phase_id},'sourceLevelKinds':source_level_kinds,
        'levelProvenance':[{key:value for key,value in snapshot['plan']['native_source'].items() if key!='groundGeometry'} for snapshot in snapshots],
        'groundGeometry':[g for g in source.get('groundGeometry',[]) if g.get('phaseId')==phase_id],
        'furnishingLocations':[{k:v for k,v in f.items() if k not in ('solidTriangles',)} for f in source.get('furnishings',[]) if f.get('phaseId')==phase_id and f.get('levelId') in level_ids]}
    for key in ('doorProvenance','arrivalProvenance','derivedEnclosures','serviceFixtures','furnishingProvenance','walkingSurfaceAudit','raisedSurfaceProvenance'):
        plan['native_source'][key]=[item for snapshot in snapshots for item in snapshot['plan']['native_source'].get(key,[])]
    # Individual floor exits are explicit arrival proposals, not evidence of a
    # connecting stair/lift between these grade levels. Preserve source proposals
    # but never synthesize cross-level links from nearby footprints.
    diagnostics=[item for snapshot in snapshots for item in snapshot['diagnostics']]
    diagnostics.append(diagnostic('GROUND_CONNECTION_UNRESOLVED','Native ground levels retain their elevations. Cross-level connections require captured paths, widths and supported landings; no connection was inferred from XY proximity.',level_ids))
    return {'protocol':PROTOCOL,'document':source['document'],'levelId':selection_id,'revision':hashlib.sha256(canonical(plan).encode()).hexdigest(),'plan':plan,'diagnostics':diagnostics}


def verified_open_boundaries(source,level,phase,polys,room_rows):
    """Require matching native separators, actual top support and captured clearance."""
    from shapely.geometry import Polygon,LineString,box
    from shapely import set_precision
    from shapely.ops import unary_union,linemerge
    from .enclosures import failed_material_regions,section_material
    doors=[];provenance=[];diagnostics=[]
    data=next((d for d in source.get('enclosureGeometry',[]) if d['levelId']==level['id'] and d['phaseId']==phase['id']),None)
    failed=failed_material_regions(source,level['id'],phase['id'])
    if data is None or failed is None:return doors,provenance,diagnostics
    if source.get('captureVersion',0)>=5 and not {'OST_CurtainWallPanels','OST_CurtainWallMullions','OST_Railings'}.issubset(data.get('materialCategories',[])):
        return doors,provenance,[diagnostic('OPEN_BOUNDARY_UNVERIFIED','Room-separator clearance needs a reader with curtain-panel, mullion and railing capture.',[level['id']])]
    blocked=[]
    try:
        for material in data.get('materials',[]):
            if material['category'] in ('OST_Walls','OST_Columns','OST_StructuralColumns','OST_CurtainWallPanels','OST_CurtainWallMullions','OST_Railings'):
                blocked.extend(section_material(section) for section in material['solidSections'])
        for warning in source.get('diagnostics',[]):
            if warning.get('code')!='GROUND_GEOMETRY_UNSUPPORTED':continue
            bounds=warning.get('bounds')
            if not bounds:return doors,provenance,diagnostics
            if bounds[0][2]<=level['elevationM']+1.2 and bounds[1][2]>=level['elevationM']-.05:blocked.append(box(bounds[0][0],bounds[0][1],bounds[1][0],bounds[1][1]))
        support=unary_union([Polygon([[p[0],p[1]] for p in triangle])
            for geometry in source.get('groundGeometry',[]) if geometry.get('phaseId')==phase['id']
            for surface in geometry.get('surfaces',[]) for triangle in surface.get('triangles',[])
            if all(abs(p[2]-level['elevationM'])<=.05 for p in triangle)])
        blocked=unary_union([*blocked,*failed])
    except (ValueError,TypeError,KeyError):return doors,provenance,diagnostics
    separators={}
    originals={r['id']:r for r in source.get('rooms',[]) if r.get('phaseId')==phase['id'] and r.get('levelId')==level['id']}
    for rid in polys:
        for loop in originals.get(rid,room_rows[rid]).get('loops',[]):
            for segment in loop.get('segments',[]):
                if segment.get('category')=='OST_RoomSeparationLines' and segment.get('nativeId') and len(segment.get('points',[]))>=2:
                    separators.setdefault(segment['nativeId'],{}).setdefault(rid,[]).append(set_precision(LineString(segment['points']),.000001))
    for native_id,owners in sorted(separators.items()):
        if len(owners)!=2:continue
        a,b=sorted(owners);shared=set_precision(polys[a],.000001).boundary.intersection(set_precision(polys[b],.000001).boundary)
        # Revit room-shell meshes use float vertices while boundary curves use
        # doubles. Match their evidence within 10 micrometres, never a wall gap.
        candidate=shared.intersection(unary_union(owners[a]).buffer(.00001,cap_style=2)).intersection(unary_union(owners[b]).buffer(.00001,cap_style=2))
        if candidate.geom_type=='MultiLineString':candidate=linemerge(candidate)
        candidate=candidate.simplify(.000001,preserve_topology=True)
        if candidate.geom_type!='LineString' or candidate.length<.3:continue
        coords=list(candidate.coords)
        if len(coords)!=2:continue
        strip=candidate.buffer(.2,cap_style=2)
        if not support.buffer(1e-6).covers(strip) or blocked.intersection(strip).area>1e-8:
            diagnostics.append(diagnostic('OPEN_BOUNDARY_UNVERIFIED','Native separator has no verified continuous floor support or structural clearance.',[native_id,a,b]));continue
        identifier='revit-opening-'+native_id
        doors.append({'id':identifier,'level':level['id']+':'+phase['id'],'kind':'opening','rooms':[a,b],'segment':[[round(x,8),round(y,8)] for x,y in coords]})
        provenance.append({'id':identifier,'nativeBoundaryId':native_id,'sourceObjectIds':[native_id,a,b],
            'apertureSource':'Shared native room-separation curve; actual upward floor triangles support both sides; captured material sections and failure bounds clear the opening.'})
    return doors,provenance,diagnostics


OPEN_EDGE_MIN_M=1.0  # spec §11.8 W10 step 3 (A, WB29): the shortest open run that gets an entrance
OPEN_EDGE_SHORT_NOTE='open edge < 1.0 m, no entrance'


def open_edge_runs(source,level,phase,level_id,polys,rooms,doors,epsilon=.01,plan_obstacles=()):
    """Spec §11.8 W10 (owner 2026-11-05; `building:` path only, grade levels): open runs of recognised outdoor rooms.

    Candidates are the parts of a room's own OST_RoomSeparationLines boundary segments within `epsilon` of no other room's
    boundary. The parts whose 0.2 m flat-capped strip meets the captured walls, columns, curtain panels, mullions, railings,
    failed material regions or GROUND_GEOMETRY_UNSUPPORTED bounds are removed, as is the span of any existing threshold on
    it. Each remaining contiguous part >= 1.0 m is one `opening` threshold [room, outside]. No floor-support test (WB33).
    Amendment (a), 2026-11-06: `plan_obstacles` (every plan obstacle of the level with walk != passable, assembled before W10:
    native furniture, raised surfaces, any other blocking obstacle) are tested with the same strip; each span they remove is
    recorded in the run's provenance `removed` {from_m, to_m, length_m, obstacleId}. A line whose runs are removed entirely
    keeps one provenance row (openEdge, no `id`) carrying `removed`, for the review.
    Returns (doors, provenance, diagnostics)."""
    from shapely.geometry import LineString,Point,box
    from shapely.ops import unary_union
    from .enclosures import failed_material_regions,section_material
    outdoor=[r for r in rooms if (r.get('sourceUse') or {}).get('kind')=='outdoor' and r['id'] in polys]
    if not outdoor:return [],[],[]
    def unverified(why):
        return [],[],[diagnostic('OPEN_EDGE_UNVERIFIED',(r.get('label') or r['id'])+': open edges not verified ('+why+'); no street entrance from the room boundary.',[r['id']]) for r in outdoor]
    data=next((d for d in source.get('enclosureGeometry',[]) if d['levelId']==level['id'] and d['phaseId']==phase['id']),None)
    failed=failed_material_regions(source,level['id'],phase['id'])
    if data is None or failed is None:return unverified('no enclosure data at this level')
    if source.get('captureVersion',0)>=5 and not {'OST_CurtainWallPanels','OST_CurtainWallMullions','OST_Railings'}.issubset(data.get('materialCategories',[])):
        return unverified('the capture lacks curtain-panel, mullion or railing sections')
    blocked=[];names={}
    try:
        for material in data.get('materials',[]):
            if material['category'] in ('OST_Walls','OST_Columns','OST_StructuralColumns','OST_CurtainWallPanels','OST_CurtainWallMullions','OST_Railings'):
                for section in material['solidSections']:
                    blocked.append(section_material(section));names[len(blocked)-1]=material.get('elementId') or material.get('id')
        for warning in source.get('diagnostics',[]):
            if warning.get('code')!='GROUND_GEOMETRY_UNSUPPORTED':continue
            bounds=warning.get('bounds')
            if not bounds:return unverified('unsupported ground geometry without bounds')
            if bounds[0][2]<=level['elevationM']+1.2 and bounds[1][2]>=level['elevationM']-.05:blocked.append(box(bounds[0][0],bounds[0][1],bounds[1][0],bounds[1][1]))
        blocked.extend(failed)
    except (ValueError,TypeError,KeyError):return unverified('unreadable material sections')
    from shapely.geometry import Polygon
    obstacle_shapes=[]
    for obstacle in plan_obstacles:
        if obstacle.get('walk')=='passable' or len(obstacle.get('polygon') or [])<3:continue
        shape=Polygon(obstacle['polygon'])
        if not shape.is_valid:shape=shape.buffer(0)
        if not shape.is_empty:obstacle_shapes.append((obstacle['id'],shape))
    originals={r['id']:r for r in source.get('rooms',[]) if r.get('phaseId')==phase['id'] and r.get('levelId')==level['id']}
    r8=lambda v:round(v,8)
    out_doors=[];out_prov=[];out_diag=[]
    for room in sorted(outdoor,key=lambda r:r['id']):
        rid=room['id']
        others=unary_union([p.boundary for o,p in polys.items() if o!=rid])
        near=None if others.is_empty else others.buffer(epsilon)
        for loop in (originals.get(rid) or {}).get('loops',[]):
            for segment in loop.get('segments',[]):
                if segment.get('category')!='OST_RoomSeparationLines' or not segment.get('nativeId') or len(segment.get('points',[]))<2:continue
                line=LineString([(p[0],p[1]) for p in segment['points']])
                if line.length<=1e-9:continue
                free=line if near is None else line.difference(near)
                parts=[g for g in getattr(free,'geoms',[free]) if not g.is_empty and g.length>1e-9]
                # 1-D intervals along the line's native direction.
                spans=sorted((min(line.project(Point(c)) for c in g.coords),max(line.project(Point(c)) for c in g.coords)) for g in parts)
                removed=[];hits=[]
                for a,b in spans:
                    if b-a<=1e-9:continue
                    strip=LineString([line.interpolate(a).coords[0],line.interpolate(b).coords[0]]).buffer(.2,cap_style=2)
                    for index,shape in enumerate(blocked):
                        hit=shape.intersection(strip)
                        if hit.area<=1e-8:continue
                        for poly in getattr(hit,'geoms',[hit]):
                            if poly.geom_type!='Polygon' or poly.area<=1e-8:continue
                            ts=[line.project(Point(c)) for c in poly.exterior.coords]
                            removed.append((max(a,min(ts)),min(b,max(ts))))
                            if index in names and names[index] not in hits:hits.append(names[index])
                # Amendment (a): blocking plan obstacles, same strip, one `removed` entry per obstacle span.
                by_obstacle=[]
                for a,b in spans:
                    if b-a<=1e-9:continue
                    strip=LineString([line.interpolate(a).coords[0],line.interpolate(b).coords[0]]).buffer(.2,cap_style=2)
                    for oid,shape in obstacle_shapes:
                        hit=shape.intersection(strip)
                        if hit.area<=1e-8:continue
                        own=[]
                        for poly in getattr(hit,'geoms',[hit]):
                            if poly.geom_type!='Polygon' or poly.area<=1e-8:continue
                            ts=[line.project(Point(c)) for c in poly.exterior.coords]
                            own.append((max(a,min(ts)),min(b,max(ts))))
                        for x,y in sorted(own):
                            if by_obstacle and by_obstacle[-1][2]==oid and x<=by_obstacle[-1][1]+1e-9:by_obstacle[-1]=(by_obstacle[-1][0],max(by_obstacle[-1][1],y),oid)
                            else:by_obstacle.append((x,y,oid))
                        if own and oid not in hits:hits.append(oid)
                removed.extend((x,y) for x,y,_ in by_obstacle)
                obstacle_removed=[{'from_m':r8(x),'to_m':r8(y),'length_m':r8(y-x),'obstacleId':oid} for x,y,oid in by_obstacle if y-x>1e-9]
                for door in doors:
                    if rid not in door.get('rooms',[]):continue
                    ends=[Point(p[0],p[1]) for p in door['segment']]
                    if all(line.distance(p)<=epsilon for p in ends):
                        ts=[line.project(p) for p in ends];removed.append((min(ts)-epsilon,max(ts)+epsilon))
                merged=[]
                for x,y in sorted(removed):
                    if merged and x<=merged[-1][1]+1e-9:merged[-1]=(merged[-1][0],max(merged[-1][1],y))
                    else:merged.append((x,y))
                remaining=[]
                for a,b in spans:
                    t=a
                    for x,y in merged:
                        if y<=a or x>=b:continue
                        if x>t:remaining.append((t,x))
                        t=max(t,y)
                    if b>t:remaining.append((t,b))
                runs=[(a,b) for a,b in remaining if b-a>=OPEN_EDGE_MIN_M-1e-9]
                short=[(a,b) for a,b in remaining if 1e-6<b-a<OPEN_EDGE_MIN_M-1e-9]
                for k,(a,b) in enumerate(runs,1):
                    identifier='revit-open-edge-%s-%d'%(segment['nativeId'],k)
                    pa=line.interpolate(a).coords[0];pb=line.interpolate(b).coords[0]
                    out_doors.append({'id':identifier,'level':level_id,'kind':'opening','rooms':[rid,'outside'],'segment':[[r8(pa[0]),r8(pa[1])],[r8(pb[0]),r8(pb[1])]]})
                    row={'id':identifier,'openEdge':True,'nativeBoundaryId':segment['nativeId'],'roomId':rid,'runLengthM':r8(b-a),
                         'removedSpansM':[[r8(x),r8(y)] for x,y in merged if y-x>1e-9],'sourceObjectIds':[segment['nativeId'],rid,*hits],
                         'apertureSource':'Open edge of a recognised outdoor room (spec §11.8 W10): a one-owner room-separation line clear of captured walls, columns, curtain panels, mullions and railings at the level section.'}
                    if obstacle_removed:row['removed']=obstacle_removed
                    if short:row['shortPartsM']=[[r8(x),r8(y)] for x,y in short]
                    out_prov.append(row)
                if not runs and obstacle_removed:
                    row={'openEdge':True,'nativeBoundaryId':segment['nativeId'],'roomId':rid,
                         'removedSpansM':[[r8(x),r8(y)] for x,y in merged if y-x>1e-9],'removed':obstacle_removed,'sourceObjectIds':[segment['nativeId'],rid,*hits],
                         'apertureSource':'Open edge of a recognised outdoor room (spec §11.8 W10): removed entirely under blocking plan obstacles (amendment (a)); no opening, no street entrance.'}
                    if short:row['shortPartsM']=[[r8(x),r8(y)] for x,y in short]
                    out_prov.append(row)
                for a,b in short:
                    out_diag.append(diagnostic('OPEN_EDGE_SHORT','%s: %s (%.2f m of separation line %s).'%(room.get('label') or rid,OPEN_EDGE_SHORT_NOTE,b-a,segment['nativeId']),[segment['nativeId'],rid]))
    return out_doors,out_prov,out_diag
