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
