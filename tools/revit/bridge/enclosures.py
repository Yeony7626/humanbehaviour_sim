"""Unassigned enclosures from native wall/floor sections, never furniture lines.

Room records remain authoritative. These additional spaces are review proposals.
"""
import hashlib
import math
import re
from shapely.geometry import Polygon,LineString,Point,box
from shapely import set_precision
from shapely.ops import unary_union,polygonize_full,snap
from tools.rhino.bridge.model import canonical,diagnostic


def section_material(segments):
    lines=[LineString([(round(p[0],6),round(p[1],6)) for p in segment]) for segment in segments]
    polygons,cuts,dangles,invalid=polygonize_full(unary_union(lines))
    if any(not g.is_empty for g in (cuts,dangles,invalid)): raise ValueError('Incomplete native solid section')
    rings={}
    for polygon in polygons.geoms:
        for ring in [polygon.exterior,*polygon.interiors]:
            p=Polygon(ring); rings[p.normalize().wkb]=p
    # Each individual solid has closed material loops. Alternating nesting
    # preserves actual voids; unioning all polygonized faces would fill them.
    result=Polygon()
    for ring in rings.values(): result=result.symmetric_difference(ring)
    return result


def cutout_closure(points,direction,width,z,host,*,center=None,allow_composite=False):
    if not points or not direction or width<=0: raise ValueError('Missing native wall opening evidence')
    hits=[]
    for a,b in zip(points,points[1:]+points[:1]):
        if (a[2]<=z<b[2]) or (b[2]<=z<a[2]):
            t=(z-a[2])/(b[2]-a[2]); hits.append((a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])))
    if len(hits)!=2: raise ValueError('Opening does not form one supported walking-height span')
    normal=direction[:2]; norm=math.hypot(*normal)
    if norm<.999 or abs(direction[2])>.00001: raise ValueError('Non-horizontal cut direction')
    normal=[n/norm for n in normal]
    valid=[]
    for sign in (1,-1):
        far=[(p[0]+sign*normal[0]*width,p[1]+sign*normal[1]*width) for p in hits]
        quad=Polygon([hits[0],hits[1],far[1],far[0]])
        if quad.area<=.0001 or quad.intersection(host).area>quad.area*.0001: continue
        # Both cut jambs must be actual host material boundaries; wall width
        # or a bounding box alone is not enough to close an arbitrary gap.
        jambs=[LineString([hits[i],far[i]]) for i in range(2)]
        if all(j.intersection(host.buffer(.00001)).length>=width-.0001 for j in jambs): valid.append(quad)
    if len(valid)==1: return set_precision(valid[0],.000001)
    if allow_composite and center is not None:
        def intervals(geometry,origin):
            if geometry.geom_type=='LineString':
                ts=[(p[0]-origin[0])*normal[0]+(p[1]-origin[1])*normal[1] for p in geometry.coords]
                return [(min(ts),max(ts))] if max(ts)-min(ts)>.01 else []
            return [pair for child in getattr(geometry,'geoms',[]) for pair in intervals(child,origin)]
        extent=width+.08
        contacts=[]
        for p in hits:
            line=LineString([(p[0]-normal[0]*extent,p[1]-normal[1]*extent),(p[0]+normal[0]*extent,p[1]+normal[1]*extent)])
            contacts.append(intervals(line.intersection(host.buffer(.000001)),p))
        mid=((hits[0][0]+hits[1][0])/2,(hits[0][1]+hits[1][1])/2)
        center_t=(center[0]-mid[0])*normal[0]+(center[1]-mid[1])*normal[1]
        proposals=[]
        for a,b in contacts[0]:
            for c,d in contacts[1]:
                lo,hi=max(a,c),min(b,d)
                if not lo<=center_t<=hi or not .01<hi-lo<=width+.08: continue
                def at(p,t): return (p[0]+normal[0]*t,p[1]+normal[1]*t)
                quad=Polygon([at(hits[0],lo),at(hits[1],lo),at(hits[1],hi),at(hits[0],hi)])
                if quad.intersection(host).area<=quad.area*.0001: proposals.append(quad)
        if len(proposals)==1: return set_precision(proposals[0],.000001)
    raise ValueError('Native opening jamb depth is unverified or ambiguous')


# A closure quad comes from the cutout points, its host's cut face from the wall
# section; the two can differ by one 1e-6 grid step (Snowdon S11B: -29.676725
# vs -29.676726), leaving a hairline slit that joins the room behind the door to
# the space in front of it. Closure vertices snap onto host vertices closer than
# the 1e-5 contact tolerance used below; aligned closures are unchanged.
CLOSURE_SNAP_M=.00001

def _snapped(closure,host):
    return snap(closure,host,CLOSURE_SNAP_M)


def _polygons(geometry):
    if geometry.geom_type=='Polygon': return [geometry]
    return [p for p in getattr(geometry,'geoms',[]) if p.geom_type=='Polygon']


def _classification(candidate,fixtures,annotations,doors,hints):
    def touches(fixture):
        if fixture.get('point') and candidate.buffer(.01).covers(Point(fixture['point'])): return True
        bounds=fixture.get('bounds')
        if bounds:
            footprint=box(bounds[0][0],bounds[0][1],bounds[1][0],bounds[1][1])
            return footprint.area>.001 and candidate.intersection(footprint).area>min(.02,footprint.area*.1)
        return False
    evidence_fixtures=[f for f in fixtures if touches(f)]
    fixture_text=' '.join(f.get('family','')+' '+f.get('name','') for f in evidence_fixtures)
    for door in doors:
        hint=hints.get('doorMarks',{}).get(door.get('mark'))
        if hint:
            return hint['name'],{'tag':hint['tag'],'sourceUse':{'kind':hint['tag'],'label':hint['name'],'evidence':hint['evidence']}},evidence_fixtures
    if re.search(r'water.?closet|toilet|lavatory|wash.?basin|urinal',fixture_text,re.I):
        accessible=bool(re.search(r'\bADA\b|accessible|barrier.?free|wheel.?chair',fixture_text,re.I))
        name=('Accessible washroom' if accessible else 'Washroom')+' (proposed)'
        return name,{'tag':'wc','sourceUse':{'kind':'wc','label':name,'evidence':'Native Revit plumbing fixtures: '+fixture_text[:1000]}},evidence_fixtures
    labels=[a['text'].strip() for a in annotations if a.get('point') and candidate.covers(Point(a['point'])) and len(a.get('text',''))<120]
    if any(re.search(r'\bvestibule\b',text,re.I) for text in labels):
        return 'Vestibule (proposed)',{'tag':'corridor','sourceUse':{'kind':'corridor','label':'Vestibule','evidence':'Native Revit plan annotation: '+', '.join(labels)}},evidence_fixtures
    return 'Unassigned enclosure',{},evidence_fixtures


def failed_material_regions(source,level_id,phase_id):
    regions=[]
    for failure in source.get('diagnostics',[]):
        if failure.get('code')!='ENCLOSURE_MATERIAL_UNSUPPORTED': continue
        if failure.get('levelId',level_id)!=level_id or failure.get('phaseId',phase_id)!=phase_id: continue
        bounds=failure.get('bounds')
        if not isinstance(bounds,list) or len(bounds)!=2 or any(not isinstance(p,list) or len(p)!=3 or any(not isinstance(v,(int,float)) or not math.isfinite(v) for v in p) for p in bounds) or any(bounds[0][i]>bounds[1][i] for i in range(3)):
            return None
        regions.append(box(bounds[0][0],bounds[0][1],bounds[1][0],bounds[1][1]))
    return regions


def detect_enclosures(source,level_id,phase_id,known):
    result={'rooms':[],'doorRooms':{},'diagnostics':[],'nested':[],'services':[]}
    data=next((e for e in source.get('enclosureGeometry',[]) if e['levelId']==level_id and e['phaseId']==phase_id),None)
    if data is None: return result
    elevation=data.get('floorElevationM',data['sectionElevationM']-1.2)
    # Legacy TextNote captures do not identify their view phase; omit that evidence.
    annotations=[a for a in data.get('annotations',[]) if a.get('phaseId')==phase_id]
    fixtures=[f for f in data.get('fixtures',[]) if not f.get('bounds') or f['bounds'][1][2]>elevation+.001 and f['bounds'][0][2]<data['sectionElevationM']]
    for fixture in sorted(fixtures,key=lambda f:f['id']):
        text=fixture.get('family','')+' '+fixture.get('name','')
        if fixture.get('point') and re.search(r'trash|chute',text,re.I):
            if not any(Point(s['point']).distance(Point(fixture['point']))<.01 for s in result['services']):
                result['services'].append({'id':fixture['id'],'name':'Trash chute','point':fixture['point'],'evidence':'Native Revit equipment: '+text[:1000]})
    for annotation in annotations:
        if annotation.get('point') and re.search(r'trash|chute',annotation.get('text',''),re.I):
            if any(Point(service['point']).distance(Point(annotation['point']))<1 for service in result['services']): continue
            result['services'].append({'id':annotation['id'],'name':'Trash / chute annotation','point':annotation['point'],'evidence':'Native plan annotation: '+annotation['text'][:1000]})
    failed_regions=failed_material_regions(source,level_id,phase_id)
    if failed_regions is None:
        result['diagnostics'].append(diagnostic('ENCLOSURE_CAPTURE_INCOMPLETE','Unassigned rooms withheld because unreadable native structure has no verified bounds. Authored Rooms and service markers remain available.'))
        return result
    materials={}; floors=[]
    for row in data['materials']:
        if row['category'] not in ('OST_Walls','OST_Columns','OST_StructuralColumns','OST_Floors'): continue
        try: shape=set_precision(unary_union([section_material(section) for section in row['solidSections']]),.000001)
        except (ValueError,TypeError) as error:
            result['diagnostics'].append(diagnostic('ENCLOSURE_MATERIAL_UNSUPPORTED','Enclosure recovery withheld: '+str(error),[row['id']]))
            return result
        if row['category']=='OST_Floors': floors.append(shape)
        else: materials[row['id']]=shape
    if not floors:
        result['diagnostics'].append(diagnostic('ENCLOSURE_FLOOR_UNAVAILABLE','Unassigned enclosures need native floor support; none was captured at this level.'))
        return result
    structural=unary_union(list(materials.values()))
    closures={}; barriers=list(materials.values()); door_by_id={}
    for door in source['doors']:
        if door.get('levelId')!=level_id or not door.get('cutout'): continue
        if not any(r['phaseId']==phase_id for r in door['relations']): continue
        if door.get('hostCurveType')!='Line': continue
        try:
            host=materials.get(door.get('hostId'),structural)
            closure=cutout_closure(door['cutout'],door.get('cutDirection'),door['hostWidthM'],data['sectionElevationM'],host,center=door.get('point'),allow_composite=door.get('hostId') not in materials)
            closures[door['id']]=closure; barriers.append(_snapped(closure,host));door_by_id[door['id']]=door
        except ValueError as error:
            result['diagnostics'].append(diagnostic('ENCLOSURE_DOOR_UNVERIFIED','Unassigned-space connection withheld: '+str(error),[door['id']]))
    for window in data.get('cutouts',[]):
        if window['hostId'] not in materials: continue
        try: barriers.append(_snapped(cutout_closure(window['points'],window['direction'],window['hostWidthM'],data['sectionElevationM'],materials[window['hostId']]),materials[window['hostId']]))
        except ValueError as error: result['diagnostics'].append(diagnostic('ENCLOSURE_WINDOW_UNVERIFIED',str(error),[window['id']]))
    free=set_precision(unary_union(floors),.000001).difference(unary_union(barriers))
    for poly in _polygons(free):
        if poly.area<.25: continue
        if any(poly.intersects(region) for region in failed_regions):
            result['diagnostics'].append(diagnostic('ENCLOSURE_CAPTURE_INCOMPLETE','An unassigned-space proposal intersects unreadable native structural bounds and was withheld.'))
            continue
        if any(poly.intersection(p).area>.0001 for p in known.values()): continue
        related=[door_by_id[did] for did,closure in closures.items() if poly.boundary.intersection(closure.buffer(.00001)).length>.25]
        if any(closures[d['id']].intersects(region) for d in related for region in failed_regions):
            result['diagnostics'].append(diagnostic('ENCLOSURE_CAPTURE_INCOMPLETE','An unassigned-space doorway intersects unreadable native structural bounds and was withheld.'))
            continue
        # A closed void with no modeled access is not a walkable room.
        if not related: continue
        name,programme,evidence_fixtures=_classification(poly,fixtures,annotations,related,source.get('enclosureHints',{}))
        wall_ids=sorted(wid for wid,wall in materials.items() if poly.boundary.intersection(wall.buffer(.00001)).length>.01)
        identity=[level_id,phase_id,wall_ids,sorted(d['id'] for d in related),sorted(f['id'] for f in evidence_fixtures)]
        rid='revit-enclosure-'+hashlib.sha256(canonical(identity).encode()).hexdigest()[:24]
        row={'id':rid,'name':name,'number':'','polygon':poly,'programme':programme,'doorIds':[d['id'] for d in related],'wallIds':wall_ids,'fixtureIds':[f['id'] for f in evidence_fixtures]}
        parents=[kid for kid,p in known.items() if Polygon(p.exterior).covers(poly)]
        if parents:
            result['nested'].append({**row,'parentIds':parents})
            result['diagnostics'].append(diagnostic('NESTED_ENCLOSURE_REVIEW','A fixture-supported enclosure lies inside an authored room boundary void; retained for review without creating overlapping rooms.',[rid,*parents]))
            continue
        if poly.interiors:
            result['diagnostics'].append(diagnostic('ENCLOSURE_HOLES_UNSUPPORTED','Unassigned enclosure has interior voids and needs review.',[rid]))
            continue
        result['rooms'].append(row)
        result['diagnostics'].append(diagnostic('NATIVE_ENCLOSURE_PROPOSAL',name+' recovered from native floor/wall geometry; no authored Room object exists. Review use and connections.',[rid]))
    for did,door in door_by_id.items():
        rel=next((r for r in door['relations'] if r['phaseId']==phase_id),{})
        ids=[rel.get('from'),rel.get('to')]
        candidates=[r['id'] for r in result['rooms'] if did in r['doorIds']]
        if ids.count(None)==1 and len(candidates)==1:
            other=next(i for i in ids if i is not None)
            if other in known: ids[ids.index(None)]=candidates[0];result['doorRooms'][did]=ids
        elif ids==[None,None] and len(candidates)==2: result['doorRooms'][did]=sorted(candidates)
    result['rooms'].sort(key=lambda r:r['id'])
    return result
