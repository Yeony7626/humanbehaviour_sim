"""Native top-surface evidence; room ownership never establishes a walking datum."""
from shapely.geometry import Polygon,Point
from shapely.ops import unary_union
from tools.rhino.bridge.model import diagnostic
from .furnishings import simple_parts


def surface_review(source,level,phase,plan):
    elevation=level['elevationM'];plan_level=plan['levels'][0]['id'];rows=[];blocks=[];provenance=[];warnings=[]
    originals={r['id']:r for r in source.get('rooms',[]) if r.get('levelId')==level['id'] and r.get('phaseId')==phase['id']}
    surfaces=[(g,f,t) for g in source.get('groundGeometry',[]) if g.get('phaseId')==phase['id'] and g.get('category') in ('OST_Floors','OST_Toposolid','OST_Ramps') for f in g.get('surfaces',[]) for t in f.get('triangles',[])]
    if not source.get('groundGeometry'):return {'audit':[],'obstacles':[],'provenance':[],'diagnostics':[]}
    for room in plan['rooms']:
        native=originals.get(room['id']);point=native.get('point') if native else None
        if not point:continue
        hits={}
        for g,f,triangle in surfaces:
            a,b,c=triangle;poly=Polygon([[p[0],p[1]] for p in triangle])
            if poly.area<1e-9 or not poly.buffer(.00001).covers(Point(point)):continue
            den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
            u=((b[1]-c[1])*(point[0]-c[0])+(c[0]-b[0])*(point[1]-c[1]))/den
            v=((c[1]-a[1])*(point[0]-c[0])+(a[0]-c[0])*(point[1]-c[1]))/den
            z=u*a[2]+v*b[2]+(1-u-v)*c[2]
            if z<=elevation+1.5:hits[(g['id'],round(z,6))]=z
        heights=sorted({round(z,6) for z in hits.values()})
        top=max(heights) if heights else None
        offset=abs(top-elevation) if top is not None else None
        status='supported' if offset is not None and offset<=.05 else 'unverified'
        message=('Actual top at the native room point matches its level datum.' if status=='supported' else
            'Actual finish is offset from the room level by %.1f mm; review this local surface before treating it as flat.' % (offset*1000) if status=='offset-surface' else
            'Room ownership does not establish a walking floor at this elevation; actual top at the room point is '+('unavailable.' if top is None else '%.4f m versus native level %.4f m.' % (top,elevation)))
        rows.append({'roomId':room['id'],'level':plan_level,'nativeLevelId':level['id'],'levelElevation_m':elevation,'sourcePoint':point,
            'topElevations_m':heights,'sourceObjectIds':sorted({key[0] for key in hits}),'status':status,'message':message})
        if status!='supported':warnings.append(diagnostic('NATIVE_FLOOR_DATUM_MISMATCH',room.get('label',room['id'])+': '+message,[room['id'],*sorted({key[0] for key in hits})]))
    room_union=unary_union([Polygon(r['polygon']) for r in plan['rooms']]);raised={}
    for g,f,triangle in surfaces:
        zs=[p[2] for p in triangle]
        # Only measured horizontal surfaces too low to walk underneath. Slopes
        # remain unresolved connector evidence rather than invented flat patches.
        if g['category']=='OST_Ramps' or max(zs)-min(zs)>.00001 or not elevation+.05<min(zs)<elevation+1.5:continue
        polygon=Polygon([[p[0],p[1]] for p in triangle]).intersection(room_union)
        if polygon.area>1e-6:raised.setdefault((g['id'],round(max(zs),6)),[]).append(polygon)
    for (identifier,z),pieces in sorted(raised.items()):
        parts=simple_parts(unary_union(pieces));ids=[]
        for index,part in enumerate(parts):
            oid='revit-raised-surface-'+identifier+'-'+level['id']+'-'+str(index);ids.append(oid)
            blocks.append({'id':oid,'level':plan_level,'polygon':[[round(x,8),round(y,8)] for x,y in list(part.exterior.coords)[:-1]],'height_m':round(z-elevation,6),'walk':'blocks','use':'none','name':'Native raised surface; walking underneath unsupported'})
        provenance.append({'nativeId':identifier,'level':plan_level,'topElevation_m':z,'obstacleIds':ids,
            'evidence':'Actual horizontal top triangles above the walking datum, less than 1.5 m overhead clearance. Their projected footprint blocks walking underneath; no new elevated route inferred.'})
    return {'audit':rows,'obstacles':blocks,'provenance':provenance,'diagnostics':warnings}
