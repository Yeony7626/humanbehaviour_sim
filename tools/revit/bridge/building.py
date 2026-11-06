"""Whole-building native assembly (spec §11.8 W1-W4; owner 2026-11-03, Snowdon; spec OK 2026-11-04).

The `building:<phase id>` choice stacks every room-bearing native level of one phase. Vertical links come from source
evidence only: one elevator link per native car (a stop where a native lift door lands on supported floor in a non-shaft
room), one stair link per native stair element per pair of consecutive levels it serves (element span, stair-room section,
verified door). Nothing is inferred from XY proximity; ground blocks without a source link stay separate. Plumbing
fixtures become fixture targets in wc and cafe-kitchen rooms; review prefills carry their source evidence.
"""
import hashlib
import math
import re
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union
from tools.rhino.bridge.model import BridgeError, canonical, diagnostic
from .programme import programme_from_room

PREFIX = 'building:'
TOL = 1e-6
#: §1.2 default stair length when no run lengths are captured (D): 1.6 x rise.
STAIR_LENGTH_PER_RISE = 1.6
#: WB4 (owner default): stair width when no run width is captured, labelled assumed, editable.
STAIR_WIDTH_ASSUMED_M = 1.2
#: WB3 (owner default, connector A): car capacity; interval_s is omitted (the run preset value).
CAR_CAPACITY = 8
#: W3 (A): the fixture target lies this far in front of the native fixture, along its facing.
FIXTURE_APPROACH_M = 0.6
WC_FAMILIES = [(r'toilet|water closet|\bwc\b', 'wc'), (r'urinal', 'urinal'), (r'sink|lavatory|basin', 'lavatory')]
CAFE_FAMILIES = [(r'coffee|espresso|beverage|drink', 'drink'), (r'microwave', 'microwave')]


def _rows(source, phase_id):
    from .convert import selections
    return [row for row in selections(source, building=True) if row[2]['id'] == phase_id]


def building_choices(source):
    choices = []
    for phase in source['phases']:
        rows = _rows(source, phase['id'])
        # Offered when the phase stacks at least two room-bearing levels and one of them is not a grade level (A: grade-only
        # sets are the bounded `ground:` choice, as built).
        if len(rows) < 2 or all(row[1].get('grade') is True for row in rows): continue
        ids = {row[1]['id'] for row in rows}
        choices.append({'id': PREFIX + phase['id'], 'name': 'Whole building · ' + phase['name'],
                        'elevationM': min(row[1]['elevationM'] for row in rows), 'roomCount': sum(len(row[3]) for row in rows),
                        'furnitureCount': sum(f.get('levelId') in ids and f.get('phaseId', phase['id']) == phase['id'] for f in source.get('furnishings', []))})
    return choices


def _duplicate_ids(source):
    for key in ('rooms', 'doors', 'stairs'):
        seen = set()
        for item in source.get(key, []):
            if item.get('id') in seen:
                raise BridgeError('GROUND_IDENTITY_CONFLICT', 'Two native %s share the id %s; level identity cannot be assembled.' % (key, item.get('id')))
            seen.add(item.get('id'))


def _rename(plan, level_native, native_levels):
    """Sections of rooms based on another native level get the per-level id `<native id>@<level>` (bridge choice)."""
    ids = {}
    for room in plan['rooms']:
        home = native_levels.get(room['id'])
        if home is not None and home != level_native: ids[room['id']] = room['id'] + '@' + level_native
    if not ids: return ids
    fix = lambda rid: ids.get(rid, rid)
    obstacle = {}
    for old, new in ids.items():
        obstacle['web-review-lift-shaft-' + old] = 'web-review-lift-shaft-' + new
    for room in plan['rooms']: room['id'] = fix(room['id'])
    for door in plan['doors']: door['rooms'] = [fix(r) for r in door['rooms']]
    for item in plan['obstacles']:
        oid = item['id']
        if oid in obstacle: item['id'] = obstacle[oid]
        else:
            for old, new in ids.items():
                if oid.startswith(old + '-void-'): item['id'] = new + oid[len(old):]
    for target in plan['targets']:
        if 'room' in target: target['room'] = fix(target['room'])
    for link in plan['vertical_links']:
        for stop in link['stops']:
            if 'room' in stop: stop['room'] = fix(stop['room'])
    ns = plan['native_source']
    for row in ns.get('arrivalProvenance', []):
        for key in ('coreRoomId', 'landingRoomId'):
            if key in row: row[key] = fix(row[key])
    for row in ns.get('walkingSurfaceAudit', []):
        if 'roomId' in row: row['roomId'] = fix(row['roomId'])
    for row in ns.get('furnishingProvenance', []):
        if 'obstacleIds' in row: row['obstacleIds'] = [obstacle.get(o, o) for o in row['obstacleIds']]
    ns['arrivalShafts'] = [fix(r) for r in ns.get('arrivalShafts', [])]
    return ids


def _floor(source, level_id, phase_id):
    from .enclosures import section_material
    data = next((d for d in source.get('enclosureGeometry', []) if d['levelId'] == level_id and d['phaseId'] == phase_id), None)
    if not data: return None
    try:
        floors = [section_material(section) for row in data.get('materials', []) if row['category'] == 'OST_Floors' for section in row['solidSections']]
    except (ValueError, TypeError, KeyError):
        return None
    shape = unary_union(floors) if floors else None
    return None if shape is None or shape.is_empty else shape


def _family(fixture):
    return (fixture.get('family', '') + ' ' + fixture.get('name', '')).lower()


def _fixtures(source, plan, level, native_id, phase_id, diagnostics, provenance):
    """W3: native plumbing fixtures in wc / cafe-kitchen rooms; drawn objects only, never moved to fit."""
    data = next((d for d in source.get('enclosureGeometry', []) if d['levelId'] == native_id and d['phaseId'] == phase_id), None)
    if not data: return []
    rooms = [(r, Polygon(r['polygon'])) for r in plan['rooms'] if r['level'] == level]
    floor = _floor(source, native_id, phase_id)
    out = []
    for fixture in sorted(data.get('fixtures', []), key=lambda f: f['id']):
        if fixture.get('category') != 'OST_PlumbingFixtures': continue
        location = fixture.get('point')
        host = next((r for r, poly in rooms if location and poly.covers(Point(location))), None) if location else None
        table = WC_FAMILIES if host and host.get('tag') == 'wc' else CAFE_FAMILIES if host and host.get('tag') == 'cafe-kitchen' else []
        kind = next((k for pattern, k in table if re.search(pattern, _family(fixture))), None)
        if kind is None:
            where = (host.get('label') or host['id']) if host else 'no room'
            diagnostics.append(diagnostic('FIXTURE_NOT_IMPORTED', 'Native plumbing family %s in %s is listed, not imported (no fixture mapping for this family and room use).' % (fixture.get('family') or fixture['id'], where), [fixture['id']]))
            continue
        facing = fixture.get('facing')
        length = math.hypot(*facing) if isinstance(facing, list) and len(facing) == 2 else 0
        point = None
        if length > .5:
            point = [round(location[0] + FIXTURE_APPROACH_M * facing[0] / length, 8), round(location[1] + FIXTURE_APPROACH_M * facing[1] / length, 8)]
        poly = next(p for r, p in rooms if r is host)
        if point is None or not poly.covers(Point(point)) or floor is None or not floor.covers(Point(point)):
            diagnostics.append(diagnostic('FIXTURE_UNPLACED', 'Native fixture %s: the point %.1f m in front of it is not on supported floor in %s; not imported.' % (fixture.get('family') or fixture['id'], FIXTURE_APPROACH_M, host.get('label') or host['id']), [fixture['id']]))
            continue
        target = {'id': 'revit-fixture-' + fixture['id'], 'level': level, 'room': host['id'], 'point': point, 'type': 'equipment', 'assignment': 'shared', 'fixture': kind,
                  'heading_deg': round(math.degrees(math.atan2(-facing[1], -facing[0])), 8)}
        out.append(target)
        provenance.append({'id': target['id'], 'nativeId': fixture['id'], 'family': fixture.get('family'), 'category': 'OST_PlumbingFixtures', 'fixture': kind,
                           'sourcePoint': location, 'facing': facing, 'evidence': 'Native plumbing fixture in %s; target %.1f m along its native facing.' % (host.get('label') or host['id'], FIXTURE_APPROACH_M)})
    return out


def _prefills(plan):
    """W4 review prefills (editable, each with its source evidence; owner 2026-11-03 / WB5 / WB6)."""
    rooms = {r['id']: r for r in plan['rooms']}
    for room in plan['rooms']:
        use = room.get('sourceUse') or {}
        label = room.get('label', '')
        if not room.get('tag') and use.get('kind') == 'office':
            room['tag'] = 'open-plan'
            room['sourceUse'] = {'kind': 'office', 'label': 'Open office', 'evidence': use.get('evidence', 'Revit room name') + '; open plan (owner 2026-11-03, "office can be open plan"), assumed, editable.'}
        elif not room.get('tag') and re.search(r'\blive\s*/?\s*work\b', label, re.I):
            room['tag'] = 'unit'; room['unit'] = {'bedrooms': 0}
            room['sourceUse'] = {'kind': 'unit', 'label': 'Residential unit (live/work)', 'evidence': 'Revit room name: ' + label + '; read as a residential unit (WB5); no bedroom count in the source: studio (0 bedrooms), assumed, editable.'}
        elif room.get('tag') == 'unit' and 'No separate bedroom identified' in use.get('evidence', ''):
            room['sourceUse'] = {**use, 'evidence': use['evidence'].replace('No separate bedroom identified; owner default: open plan, 0 bedrooms.', 'no bedroom count in the source: studio (0 bedrooms), assumed, editable (owner 2026-11-03).')}
    for room in plan['rooms']:
        if room.get('tag') != 'cafe-kitchen' or room.get('access') is not None or not re.search(r'kitchen', room.get('label', ''), re.I): continue
        doors = [d for d in plan['doors'] if room['id'] in d.get('rooms', [])]
        cafe = next((d for d in doors for other in d['rooms'] if other != room['id'] and rooms.get(other, {}).get('tag') == 'cafe-kitchen' and rooms[other].get('access') == 'public'), None)
        if cafe is None: continue
        other = next(o for o in cafe['rooms'] if o != room['id'])
        room['access'] = 'staff'
        room['sourceUse'] = {'kind': 'cafe-kitchen', 'label': 'Café kitchen (staff)', 'evidence': (room.get('sourceUse') or {}).get('evidence', 'Revit room name') + '; shares door %s with %s; staff access from the room name (WB6), editable.' % (cafe['id'], rooms[other].get('label', other))}


def build_building(source, document_id, selection_id):
    from .convert import build_snapshot, PROTOCOL
    phase_id = selection_id[len(PREFIX):]
    phase = next((p for p in source['phases'] if p['id'] == phase_id), None)
    rows = _rows(source, phase_id) if phase else []
    if len(rows) < 2: raise BridgeError('UNKNOWN_LEVEL', 'The whole-building assembly needs at least two native levels with rooms in one phase.', 404)
    _duplicate_ids(source)
    native_levels = {r['id']: r.get('levelId') for r in source['rooms']}
    included = [row[1] for row in rows]
    snapshots = []
    for row in rows:
        snap = build_snapshot(source, document_id, row[0], building=True)
        _rename(snap['plan'], row[1]['id'], native_levels)
        snapshots.append((row[1], snap))
    first = snapshots[0][1]['plan']
    keys = ('levels', 'rooms', 'doors', 'targets', 'obstacles', 'entrances', 'zones', 'service_points')
    plan = {k: v for k, v in first.items() if k not in ('native_source', 'vertical_links') + keys}
    plan.update(id='revit-' + selection_id, name=source['document']['name'] + ' · Whole building')
    for key in keys:
        objects = {}
        for _, snap in snapshots:
            for item in snap['plan'][key]:
                if item['id'] in objects and objects[item['id']] != item:
                    raise BridgeError('GROUND_IDENTITY_CONFLICT', 'A native object has conflicting geometry or level identity across building levels.')
                objects[item['id']] = item
        plan[key] = list(objects.values())
    diagnostics = [item for _, snap in snapshots for item in snap['diagnostics']]
    # ---- W1 levels ----
    grade = [l for l in included if l.get('grade') is True]
    lowest_grade = min(grade, key=lambda l: (l['elevationM'], l['id']))['id'] if grade else None
    order = sorted(plan['levels'], key=lambda l: (l['elevation_m'], l['id']))
    source_levels = {l['id']: l for l in included}
    levels = []
    for i, level in enumerate(order):
        native = source_levels[level['id'].rsplit(':', 1)[0]]
        if native['id'] == lowest_grade: kind = 'ground'
        elif native.get('grade') is True: kind = 'typical'
        elif re.search(r'\bpark(?:ing|ade)\b', native.get('name', ''), re.I): kind = 'parkade'
        else: kind = 'typical'
        up = order[i + 1]['elevation_m'] - level['elevation_m'] if i + 1 < len(order) else level['elevation_m'] - order[i - 1]['elevation_m']
        row = {'id': level['id'], 'name': level['name'], 'elevation_m': level['elevation_m'], 'kind': kind, 'floor_to_floor_m': round(up, 8)}
        if native.get('grade') is True: row['grade'] = True
        levels.append(row)
    plan['levels'] = levels
    level_ids = [l['id'] for l in included]
    excluded = [{'id': l['id'], 'name': l.get('name'), 'elevationM': l['elevationM'], 'reason': 'no rooms'}
                for l in sorted(source['levels'], key=lambda l: (l['elevationM'], l['id'])) if l['id'] not in level_ids]
    plan_level = {l['id']: l['id'] + ':' + phase_id for l in included}
    elevation = {l['id']: l['elevationM'] for l in included}
    # ---- W2 vertical links (from source only) ----
    landings = {}  # (kind, native core id, native level id) -> (point, stop room, object id)
    for native, snap in snapshots:
        for prov in snap['plan']['native_source'].get('arrivalProvenance', []):
            if prov['type'] not in ('stair', 'elevator'): continue
            core = prov['coreRoomId'].split('@')[0]
            landings[(prov['type'], core, native['id'])] = (prov['point'], prov['landingRoomId'], prov['sourceObjectIds'][-1])
    by_elev = sorted(included, key=lambda l: (l['elevationM'], l['id']))
    links, link_provenance = [], []
    rooms_native = [r for r in source['rooms'] if r.get('phaseId') == phase_id]
    stair_rooms = [r for r in rooms_native if programme_from_room(r).get('tag') == 'stair']
    plan_polys = {r['id']: Polygon(r['polygon']) for r in plan['rooms']}
    for stair in sorted((s for s in source.get('stairs', []) if s.get('phaseId', phase_id) == phase_id), key=lambda s: s['id']):
        (x0, y0, z0), (x1, y1, z1) = stair['bounds']
        centre = Point((x0 + x1) / 2, (y0 + y1) / 2)
        home = next((r for r in sorted(stair_rooms, key=lambda r: r['id']) if any(rid.split('@')[0] == r['id'] and poly.covers(centre) for rid, poly in plan_polys.items())), None)
        if home is None:
            diagnostics.append(diagnostic('STAIR_NOT_LINKED', '%s: no stair room around the native stair (a private unit stair, WB13); no link.' % stair.get('name', stair['id']), [stair['id']]))
            continue
        served = [l for l in by_elev if z0 - .05 <= l['elevationM'] <= z1 + .05 and ('stair', home['id'], l['id']) in landings]
        if len(served) < 2:
            diagnostics.append(diagnostic('LINK_UNRESOLVED', '%s: the native stair serves fewer than two levels with a verified door to its stair room; no link.' % stair.get('name', stair['id']), [stair['id'], home['id']]))
            continue
        for lo, hi in zip(served, served[1:]):
            rise = hi['elevationM'] - lo['elevationM']
            runs = [r for r in stair.get('runs', []) if r.get('baseElevationM', -math.inf) >= lo['elevationM'] - .05 and r.get('topElevationM', math.inf) <= hi['elevationM'] + .05]
            length = sum(r['lengthM'] for r in runs) if runs and all(isinstance(r.get('lengthM'), (int, float)) for r in runs) else STAIR_LENGTH_PER_RISE * rise
            widths = [r.get('widthM') for r in runs]
            width_captured = bool(runs) and all(isinstance(w, (int, float)) and w > 0 for w in widths)
            width = min(widths) if width_captured else STAIR_WIDTH_ASSUMED_M
            stops = []
            for l in (lo, hi):
                point, room, _ = landings[('stair', home['id'], l['id'])]
                stops.append({'level': plan_level[l['id']], 'room': room, 'point': point})
            identifier = 'revit-stair-%s-%s-%s' % (stair['id'], lo['id'], hi['id'])
            links.append({'id': identifier, 'level': plan_level[lo['id']], 'type': 'stair', 'stops': stops, 'exit': True,
                          'stair': {'rise_m': round(rise, 8), 'length_m': round(length, 8), 'width_m': width}})
            assumptions = [] if width_captured else ['Stair width %.1f m is an editable assumption; no native run width was captured (WB4).' % STAIR_WIDTH_ASSUMED_M]
            if not runs: assumptions.append('Length 1.6 x rise; no native run lengths were captured.')
            link_provenance.append({'id': identifier, 'type': 'stair', 'coreRoomId': stops[0]['room'], 'sourceObjectIds': [stair['id'], home['id'], *[r['id'] for r in runs]],
                                    'locationEvidence': 'Native stair element spanning both levels; stair-room section with a verified door on each served level.', 'assumptions': assumptions})
    cars = sorted((r for r in rooms_native if programme_from_room(r).get('sourceUse', {}).get('kind') == 'elevator'), key=lambda r: r['id'])
    car_ids = {c['id'] for c in cars}
    for car in cars:
        served = [l for l in by_elev if ('elevator', car['id'], l['id']) in landings]
        if len(served) < 2:
            diagnostics.append(diagnostic('LINK_UNRESOLVED', '%s: native lift doors on fewer than two levels; no lift link.' % (car.get('name') or car['id']), [car['id']]))
            continue
        stops = []
        for l in served:
            point, room, _ = landings[('elevator', car['id'], l['id'])]
            stops.append({'level': plan_level[l['id']], 'room': room, 'point': point})
        identifier = 'revit-lift-' + car['id']
        links.append({'id': identifier, 'level': stops[0]['level'], 'type': 'elevator', 'stops': stops, 'exit': False, 'elevator': {'car_capacity': CAR_CAPACITY}})
        link_provenance.append({'id': identifier, 'type': 'elevator', 'coreRoomId': car['id'], 'sourceObjectIds': [car['id'], *[landings[('elevator', car['id'], l['id'])][2] for l in served]],
                                'locationEvidence': 'One native lift car; a stop on each level with a native lift door landing on supported floor.',
                                'assumptions': ['Lift capacity %d is an editable assumption; the dispatch interval is the run preset value (WB3).' % CAR_CAPACITY]})
    plan['vertical_links'] = links
    # Every section of a lift car is its shaft (blocking footprint, no activity capacity), with or without a door there.
    obstacle_ids = {o['id'] for o in plan['obstacles']}
    for room in plan['rooms']:
        if room['id'].split('@')[0] not in car_ids: continue
        room.update({'tag': 'other', 'capacity': 0, 'reviewRole': 'elevator-shaft', 'sourceUse': {'kind': 'elevator-shaft', 'label': 'Lift / elevator shaft', 'evidence': 'Native Revit lift car room; shaft footprint on every level it passes.'}})
        oid = 'web-review-lift-shaft-' + room['id']
        if oid not in obstacle_ids:
            plan['obstacles'].append({'id': oid, 'level': room['level'], 'polygon': room['polygon'], 'walk': 'blocks', 'height_m': 3, 'name': 'Lift / elevator shaft (source proposal)'})
            obstacle_ids.add(oid)
    # ---- entrances: street doors and W10 openings of the grade levels, 1/N each over the building (§11.8 W10, D7) ----
    street = [e for e in plan['entrances'] if e.get('kind') == 'street']
    if street and len(street) == len(plan['entrances']):
        plan['entrances'] = [{**e, 'arrival_share': 1 / len(street)} for e in plan['entrances']]
    else:
        total = sum(e.get('arrival_share', 0) for e in plan['entrances'])
        if total > 0: plan['entrances'] = [{**e, 'arrival_share': e.get('arrival_share', 0) / total} for e in plan['entrances']]
    # ---- W3 fixtures ----
    fixture_provenance = []
    for native in by_elev:
        plan['targets'].extend(_fixtures(source, plan, plan_level[native['id']], native['id'], phase_id, diagnostics, fixture_provenance))
    plan['service_points'] = []
    # ---- W4 prefills ----
    _prefills(plan)
    plan['native_source'] = {
        'application': 'Revit', 'documentId': source.get('persistentProjectId', document_id), 'phaseId': phase_id,
        'buildingAssembly': {'id': selection_id, 'levelIds': [l['id'] for l in by_elev], 'phaseId': phase_id}, 'excludedLevels': excluded,
        'sourceLevelKinds': [{'id': l['id'], 'kind': l['kind']} for l in levels],
        'levelProvenance': [{k: v for k, v in snap['plan']['native_source'].items() if k not in ('groundGeometry', 'arrivalProvenance', 'arrivalShafts')} for _, snap in snapshots],
        'groundGeometry': [g for g in source.get('groundGeometry', []) if g.get('phaseId') == phase_id],
        'furnishingLocations': [{k: v for k, v in f.items() if k != 'solidTriangles'} for f in source.get('furnishings', []) if f.get('phaseId') == phase_id and f.get('levelId') in level_ids],
        'arrivalProvenance': [row for _, snap in snapshots for row in snap['plan']['native_source'].get('arrivalProvenance', []) if row['type'] == 'street'] + link_provenance,
        'fixtureProvenance': fixture_provenance,
    }
    for key in ('doorProvenance', 'derivedEnclosures', 'serviceFixtures', 'furnishingProvenance', 'walkingSurfaceAudit', 'raisedSurfaceProvenance'):
        plan['native_source'][key] = [item for _, snap in snapshots for item in snap['plan']['native_source'].get(key, [])]
    diagnostics.append(diagnostic('BUILDING_LINKS_FROM_SOURCE', 'Whole building: %d native levels; vertical links only from native lift doors and stair elements. Blocks without a source link stay separate.' % len(by_elev), level_ids))
    return {'protocol': PROTOCOL, 'document': source['document'], 'levelId': selection_id, 'revision': hashlib.sha256(canonical(plan).encode()).hexdigest(), 'plan': plan, 'diagnostics': diagnostics}
