from shapely.validation import make_valid
"""Measured native furniture silhouettes and explicitly inferred approach targets."""
import math
import re
from shapely.geometry import Polygon,Point,LineString,box
from shapely import union_all
from shapely.errors import GEOSException
from shapely.ops import unary_union,split
from tools.rhino.bridge.model import canonical,diagnostic,BridgeError
from .enclosures import failed_material_regions,section_material


def solid_triangles(source,row):
    if row.get('solidTriangles'):return row['solidTriangles']
    mesh=next((m for m in source.get('furnitureMeshes',[]) if m.get('id')==row.get('solidMeshId')),None)
    matrix=row.get('solidTransform')
    if mesh is None or not isinstance(matrix,list) or len(matrix)!=3 or any(not isinstance(r,list) or len(r)!=4 or any(not isinstance(v,(int,float)) or not math.isfinite(v) for v in r) for r in matrix):return None
    return [[[sum(matrix[i][j]*point[j] for j in range(3))+matrix[i][3] for i in range(3)] for point in triangle] for triangle in mesh.get('triangles',[])]


def simple_parts(shape):
    pending=[shape] if shape.geom_type=='Polygon' else list(getattr(shape,'geoms',[]));parts=[]
    while pending:
        part=pending.pop()
        # Pieces under the review's minimum outline (0.001 m², review.ts polygon()) are
        # dropped: the review would reject the whole draft for them, and they sit far
        # below the 0.25 m walk grid.
        if part.geom_type!='Polygon' or part.area<1e-3:continue
        if not part.is_valid:raise ValueError('Invalid native silhouette')
        ring=[(round(x,8),round(y,8)) for x,y in list(part.exterior.coords)[:-1]]
        deduped=[pt for i,pt in enumerate(ring) if pt!=ring[i-1]]
        if len(deduped)<len(ring) and not part.interiors:
            # Consecutive vertices that coincide at output precision (8 decimals).
            part=Polygon(deduped);ring=deduped
            if part.area<1e-3 or not part.is_valid:continue
        if len(set(ring))<len(ring):
            # At output precision the ring touches itself at a vertex, which the review
            # rejects (geom.ts isSimplePolygon). Split it there into valid parts.
            fixed=make_valid(Polygon(ring))
            pieces=[g for g in getattr(fixed,'geoms',[fixed]) if g.geom_type=='Polygon']
            if len(pieces)<2 or len(parts)+len(pending)+len(pieces)>256:raise ValueError('Native silhouette pinch decomposition failed')
            pending.extend(pieces);continue
        if not part.interiors:parts.append(part);continue
        # Split through the actual hole. The resulting simple polygons preserve
        # its empty area; they do not replace the furniture by a filled hull.
        hole=Polygon(part.interiors[0]).representative_point();bounds=part.bounds
        pieces=list(split(part,LineString([(hole.x,bounds[1]-1),(hole.x,bounds[3]+1)])).geoms)
        if len(pieces)<2 or len(parts)+len(pending)+len(pieces)>256:raise ValueError('Native silhouette hole decomposition exceeds bounded parts')
        pending.extend(pieces)
    return sorted(parts,key=lambda p:(-p.area,p.bounds))


def import_furnishings(source,level,phase,plan):
    result={'obstacles':[],'targets':[],'provenance':[],'diagnostics':[]}
    rows={};measured={};elevation=level['elevationM'];plan_level=plan['levels'][0]['id']
    for row in source.get('furnishings',[]):
        if row.get('levelId')!=level['id'] or row.get('phaseId')!=phase['id']:continue
        if row['id'] in rows and canonical(rows[row['id']])!=canonical(row):
            raise BridgeError('FURNITURE_IDENTITY_CONFLICT','Conflicting native furniture rows have the same identity and phase.')
        rows[row['id']]=row
    for identifier,row in sorted(rows.items()):
        triangles=solid_triangles(source,row)
        try:
            if not isinstance(triangles,list) or not triangles or len(triangles)>40000:raise ValueError('No bounded native solid triangles')
            if any(len(t)!=3 or any(len(p)!=3 or any(not isinstance(v,(int,float)) or not math.isfinite(v) for v in p) for p in t) for t in triangles):raise ValueError('Invalid native solid triangle')
            zs=[p[2] for triangle in triangles for p in triangle]
            if max(zs)<elevation+.02 or min(zs)>elevation+2:continue
            projected=[Polygon([[p[0],p[1]] for p in triangle]) for triangle in triangles]
            shape=union_all([p for p in projected if p.area>1e-10],grid_size=.000001)
            parts=simple_parts(shape)
            if not parts:raise ValueError('Silhouette is empty')
            # A true projected silhouette may have many tessellated vertices.
            # One millimetre simplification is bounded and never a box substitute.
            parts=[p.simplify(.001,preserve_topology=True) for p in parts]
            facing=row.get('facing');heading=math.degrees(math.atan2(facing[1],facing[0])) if isinstance(facing,list) and len(facing)==2 and math.hypot(*facing)>.99 else None
            proof={'id':identifier,'nativeId':identifier,'name':row.get('name',''),'family':row.get('family',''),'category':row.get('category'),
                'level':plan_level,'sourceAnchor':row.get('point'),'sourceZ_m':row.get('zM'),'heading_deg':heading,'obstacleIds':[],
                'geometrySource':'Native instance solid triangles','requiresReview':True,
                'evidence':'Footprint is the XY union of actual native solid triangles (up to 1 mm simplification); height is measured from their vertices. Family origin is not a measured sitting pose.'}
            for index,part in enumerate(parts):
                oid=identifier if len(parts)==1 else identifier+'-part-'+str(index)
                obstacle={'id':oid,'level':plan_level,'polygon':[[round(x,8),round(y,8)] for x,y in list(part.exterior.coords)[:-1]],
                    'height_m':round(max(zs)-elevation,8),'bottom_m':round(max(0,min(zs)-elevation),8),
                    'walk':'blocks','use':'none','name':(row.get('family') or '')+' · '+row.get('name',''),'category':row.get('category','Native furniture')}
                result['obstacles'].append(obstacle);proof['obstacleIds'].append(oid)
            measured[identifier]=(row,unary_union(parts),proof)
            result['provenance'].append(proof)
        except (ValueError,TypeError,KeyError,GEOSException) as error:
            result['diagnostics'].append(diagnostic('NATIVE_FURNITURE_GEOMETRY_UNVERIFIED','Native furniture retained in inventory but no footprint/target imported: '+str(error),[identifier]))
    def support_at(datum):
        return unary_union([Polygon([[p[0],p[1]] for p in triangle]) for geometry in source.get('groundGeometry',[]) if geometry.get('phaseId')==phase['id']
            for surface in geometry.get('surfaces',[]) for triangle in surface.get('triangles',[]) if all(abs(p[2]-datum)<=.05 for p in triangle)])
    support=support_at(elevation)
    # Spec §11.8 W8 "Seats on the room's own floor" (amendment (e), 2026-11-06): a disk owned by a room whose walking-surface
    # audit row is not `supported` and has a top is tested against the triangles at that top (the room's own floor datum).
    audit={row['roomId']:row for row in (plan.get('native_source') or {}).get('walkingSurfaceAudit',[]) if isinstance(row,dict) and row.get('roomId')}
    supports={}
    def room_support(rid):
        row=audit.get(rid)
        if not row or row.get('status')=='supported' or not row.get('topElevations_m'):return support
        top=max(row['topElevations_m'])
        if top not in supports:supports[top]=support_at(top)
        return supports[top]
    blocked=[Polygon(o['polygon']) for o in [*plan['obstacles'],*result['obstacles']] if o.get('polygon') and o.get('walk')!='passable']
    failed=failed_material_regions(source,level['id'],phase['id'])
    if failed is None:return result
    blocked.extend(failed)
    data=next((d for d in source.get('enclosureGeometry',[]) if d['levelId']==level['id'] and d['phaseId']==phase['id']),None)
    if data is None:return result
    if data:
        try:
            blocked.extend(section_material(section) for material in data.get('materials',[]) if material['category']!='OST_Floors' for section in material['solidSections'])
        except (ValueError,TypeError,KeyError):return result
    for failure in source.get('diagnostics',[]):
        if failure.get('code')!='GROUND_GEOMETRY_UNSUPPORTED':continue
        bounds=failure.get('bounds')
        if not bounds:return result
        if bounds[0][2]<=elevation+1.2 and bounds[1][2]>=elevation-.05:blocked.append(box(bounds[0][0],bounds[0][1],bounds[1][0],bounds[1][1]))
    blocked=unary_union(blocked)
    rooms={r['id']:Polygon(r['polygon']) for r in plan['rooms']}
    for identifier,(row,shape,proof) in measured.items():
        family=row.get('family') or ''
        kind='seat' if re.search(r'\bchair\b',family,re.I) else 'counter' if row.get('category')=='OST_Casework' and re.search(r'\bcounter\b',family,re.I) else None
        heading=proof['heading_deg'];anchor=row.get('point')
        if kind is None or heading is None or not anchor:continue
        angle=math.radians(heading);center=shape.representative_point()
        # Source-facing side first, then the opposite side. These are editable
        # approach assumptions and never presented as native seat/service poses.
        for sign in (1,-1):
            direction=(math.cos(angle)*sign,math.sin(angle)*sign)
            ray=LineString([(center.x,center.y),(center.x+direction[0]*20,center.y+direction[1]*20)])
            hit=ray.intersection(shape)
            lines=[hit] if hit.geom_type=='LineString' else [g for g in getattr(hit,'geoms',[]) if g.geom_type=='LineString']
            if not lines:continue
            distance=max(math.hypot(x-center.x,y-center.y) for line in lines for x,y in line.coords)+.35
            point=[round(center.x+direction[0]*distance,8),round(center.y+direction[1]*distance,8)]
            disk=Point(point).buffer(.2);owners=[rid for rid,p in rooms.items() if p.covers(disk)]
            if len(owners)!=1 or not room_support(owners[0]).buffer(1e-6).covers(disk) or blocked.intersects(disk):continue
            target_id='revit-approach-'+identifier
            result['targets'].append({'id':target_id,'level':plan_level,'point':point,'room':owners[0],'type':kind,'assignment':'shared','heading_deg':(heading+180)%360})
            proof.update(targetId=target_id,approachPoint=point,targetType=kind)
            proof['evidence']+=' Approach point is an editable inference 0.35 m beyond the actual silhouette on its native facing side (opposite side fallback), checked for 0.2 m floor/room/obstacle clearance; no seat capacity, service queue or operational forecast inferred.'
            break
    if result['provenance']:
        result['diagnostics'].append(diagnostic('NATIVE_FURNITURE_REVIEW_REQUIRED','Native solid furniture blocks walking. Seat/counter approach targets are labelled editable inferences; review source placement and clearance before running.',[p['id'] for p in result['provenance']]))
    return result
