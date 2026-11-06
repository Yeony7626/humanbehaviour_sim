"""Source-backed single-floor entry proposals; absent evidence never supplies a location."""
import math
import re
from shapely.geometry import Polygon,Point,LineString
from shapely.ops import unary_union,nearest_points
from .enclosures import section_material,failed_material_regions
from tools.rhino.bridge.model import diagnostic


def discover_arrivals(source,level,phase,plan,keep_links=False):
    """keep_links (whole-building assembly, spec §11.8 W2): a grade level keeps its stair / lift landings too; the assembly
    joins them into multi-stop links from source evidence only."""
    result={'links':[],'entrances':[],'provenance':[],'shafts':[],'diagnostics':[]}
    # A validated exterior threshold on an explicit grade level needs no invented spawn point.
    ground=plan['levels'][0]['kind']=='ground' or plan['levels'][0].get('grade')
    if ground:
        native={d['id']:d for d in source.get('doors',[])}
        # Spec §11.8 W10: an open edge of a recognised outdoor room (building: path only) is a street threshold too and joins
        # the equal split (WB31).
        edges={row['id']:row for row in plan.get('native_source',{}).get('doorProvenance',[]) if row.get('openEdge') and 'id' in row}
        exterior=[d for d in plan['doors'] if 'outside' in d.get('rooms',[]) and (native.get(d['id'],{}).get('hostFunction')=='Exterior' or d['id'] in edges)]
        for door in sorted(exterior,key=lambda d:d['id']):
            identifier='revit-street-'+door['id']
            result['entrances'].append({'id':identifier,'level':plan['levels'][0]['id'],'door':door['id'],'kind':'street','arrival_share':1/len(exterior)})
            if door['id'] in edges:
                result['provenance'].append({'id':identifier,'type':'street','sourceObjectIds':[door['id'],edges[door['id']]['nativeBoundaryId']],'locationEvidence':'Open edge of a recognised outdoor room on a grade level (W10).','assumptions':['Equal share per street entrance (WB31).']})
            else:
                result['provenance'].append({'id':identifier,'type':'street','sourceObjectIds':[door['id']],'locationEvidence':'Explicit grade level and verified exterior-host door.','assumptions':['Multiple exterior entries receive equal initial arrival shares; review access policy.']})
    data=next((d for d in source.get('enclosureGeometry',[]) if d['levelId']==level['id'] and d['phaseId']==phase['id']),None)
    if not data: return result
    try:
        floors=[]; structure=[]
        for row in data['materials']:
            if row['category'] not in ('OST_Floors','OST_Walls','OST_Columns','OST_StructuralColumns'): continue
            shape=unary_union([section_material(section) for section in row['solidSections']])
            (floors if row['category']=='OST_Floors' else structure).append(shape)
        floor=unary_union(floors)
    except (ValueError,TypeError):
        result['diagnostics'].append(diagnostic('ARRIVAL_FLOOR_UNVERIFIED','Automatic arrivals need complete native floor and structural sections.'))
        return result
    failed=failed_material_regions(source,level['id'],phase['id'])
    if floor.is_empty or failed is None:
        result['diagnostics'].append(diagnostic('ARRIVAL_FLOOR_UNVERIFIED','No verified floor surface is available for automatic arrivals.'))
        return result
    obstacle_shapes=[Polygon(o['polygon']) if o.get('polygon') else LineString(o['segment']) for o in plan['obstacles'] if o.get('walk')!='passable' and (o.get('polygon') or o.get('segment'))]
    blocked=unary_union([*structure,*failed,*obstacle_shapes])
    rooms={r['id']:r for r in plan['rooms']}
    polys={rid:Polygon(row['polygon']) for rid,row in rooms.items()}
    core_ids={rid for rid,r in rooms.items() if r.get('sourceUse',{}).get('kind') in ('stair','elevator','elevator-shaft') or r.get('tag')=='stair' or r.get('reviewRole')=='elevator-shaft'}
    floor_id=plan['levels'][0]['id']; elevation=level['elevationM']
    lower=[l['elevationM'] for l in source.get('referenceLevels',source['levels']) if math.isfinite(l['elevationM']) and l['elevationM']<elevation-.1]
    rise=elevation-max(lower) if lower else 3.3

    def safe(point,rid,allowed_core=None):
        disk=Point(point).buffer(.2)
        return (rid not in core_ids or rid==allowed_core) and polys[rid].covers(disk) and floor.covers(disk) and not blocked.intersects(disk) and sum(p.covers(Point(point)) for p in polys.values())==1

    def landing(core,anchor,tangent,target=None,inside=False,portal=None):
        length=math.hypot(*tangent)
        if length<.01: return None
        normal=(-tangent[1]/length,tangent[0]/length)
        inward=[s for s in (-1,1) if polys[core].contains(Point(anchor[0]+s*.2*normal[0],anchor[1]+s*.2*normal[1]))]
        if len(inward)!=1: return None
        direction=inward[0] if inside else -inward[0]
        for distance in (.5,.75,1):
            point=[round(anchor[0]+direction*distance*normal[0],8),round(anchor[1]+direction*distance*normal[1],8)]
            sweep=LineString([anchor,point]).buffer(.2,cap_style=2)
            if blocked.intersects(sweep): continue
            support=floor if portal is None else floor.union(portal)
            if sweep.difference(support).area>1e-6: continue
            candidates=[rid for rid in rooms if (target is None or rid==target) and safe(point,rid,core if inside else None)]
            if len(candidates)==1: return point,candidates[0]
        return None

    def add(core,kind,candidates):
        unique=[]
        for candidate in sorted(candidates,key=lambda c:c[2]):
            if not any(Point(candidate[0]).distance(Point(c[0]))<.1 and candidate[1]==c[1] for c in unique): unique.append(candidate)
        if len(unique)!=1:
            result['diagnostics'].append(diagnostic('ARRIVAL_REVIEW_NEEDED',rooms[core].get('label',core)+': no single supported arrival was established; review the source connection.',[core]))
            return False
        point,rid,object_id=unique[0]; identifier='revit-arrival-'+kind+'-'+core
        assumptions=['Stair width 1.2 m is an editable assumption.','Rise uses the nearest lower native level; confirm the served floor.'] if kind=='stair' else ['Lift capacity 8 is an editable assumption; waiting/boarding times use the run configuration.']
        if kind=='stair' and not lower: assumptions[1]='Rise 3.3 m is an editable assumption; no lower native level was available.'
        if kind=='stair': assumptions.append('The doorway strip follows the verified cutout and finish boundaries; its floor/threshold finish is not measured separately.')
        link={'id':identifier,'level':floor_id,'type':kind,'stops':[{'level':floor_id,'room':rid,'point':point}],'exit':True}
        link.update({'stair':{'width_m':1.2,'rise_m':rise}} if kind=='stair' else {'elevator':{'car_capacity':8}})
        result['links'].append(link)
        result['provenance'].append({'id':identifier,'type':kind,'coreRoomId':core,'landingRoomId':rid,'sourceObjectIds':[core,object_id],'point':point,
            'locationEvidence':'Supported landing inside the stair enclosure, connected through its verified door.' if kind=='stair' else 'Native elevator-door fixture, shaft boundary and supported floor side.','assumptions':assumptions})
        result['diagnostics'].append(diagnostic('SOURCE_ARRIVAL_PROPOSAL',rooms[core].get('label',core)+' arrival detected onto '+rooms[rid].get('label',rid)+'. Check the source-based position and editable parameter assumptions.',[core,object_id]))
        return True

    for core in sorted(core_ids):
        row=rooms[core]; kind=row.get('sourceUse',{}).get('kind') or row.get('tag')
        candidates=[]
        if kind=='stair':
            for door in plan['doors']:
                if core not in door.get('rooms',[]): continue
                other=next((r for r in door['rooms'] if r!=core and r in rooms),None)
                if other is None: continue
                a,b=door['segment']; point=[(a[0]+b[0])/2,(a[1]+b[1])/2]
                native=next((d for d in plan.get('native_source',{}).get('doorProvenance',[]) if d.get('id')==door['id']),None)
                portal=LineString(door['segment']).buffer(native['finishFaceGapM']/2+plan.get('epsilon_m',.01),cap_style=2) if native else None
                found=landing(core,point,[b[0]-a[0],b[1]-a[1]],core,inside=True,portal=portal)
                if found: candidates.append((*found,door['id']))
            add(core,'stair',candidates)
        elif kind in ('elevator','elevator-shaft'):
            # Floor absence alone is not enough: require native lift-door equipment too.
            if polys[core].intersection(floor).area>.0001 or any(polys[core].intersects(region) for region in failed):
                result['diagnostics'].append(diagnostic('ARRIVAL_REVIEW_NEEDED',row.get('label',core)+': shaft/lobby role is not established by native floor and door evidence.',[core]))
                continue
            for fixture in sorted(data.get('fixtures',[]),key=lambda f:f['id']):
                if not re.search(r'\b(?:elevator|lift)\b.*\bdoor\b',fixture.get('family','')+' '+fixture.get('name',''),re.I): continue
                bounds=fixture.get('bounds'); point=fixture.get('point')
                if not bounds or not point or bounds[1][2]<elevation+1.2 or bounds[0][2]>elevation+.1: continue
                origin=Point(point)
                if polys[core].boundary.distance(origin)>.5: continue
                if ground and core not in result['shafts']:result['shafts'].append(core)
                boundary=list(polys[core].exterior.coords)
                edges=[LineString([a,b]) for a,b in zip(boundary,boundary[1:])]
                edge=min(edges,key=lambda e:e.distance(origin)); anchor=nearest_points(edge,origin)[0]
                a,b=list(edge.coords); found=landing(core,[anchor.x,anchor.y],[b[0]-a[0],b[1]-a[1]])
                if found: candidates.append((*found,fixture['id']))
            if add(core,'elevator',candidates) and core not in result['shafts']: result['shafts'].append(core)
    if ground and not keep_links:
        result['links']=[]
        result['provenance']=[row for row in result['provenance'] if row['type']=='street']
    return result
