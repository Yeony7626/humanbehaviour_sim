"""P6 gate, "Whole-building Snowdon" -> "Open edges of outdoor rooms" (owner 2026-11-05, "the yellow part is outdoor. and the
pink arrow is the entry to office core.so no walls here. it is just covered outdoor from the level 2 storey"; spec OK
2026-11-05, "Spec OK, defaults"; spec §13 P6, §11.8 W10, WB29-WB35). Lines here: building.open_edge_entrances_from_source,
building.open_edge_untouched (python part; its sim-core part is packages/sim-core/test/p6-whole-building.test.ts).
Gate-author file (test agent, 2026-11-06): the coding agent builds against it and may not edit it or fixtures/whole-building/*.

Run as the existing bridge tests: py -3 -B -m unittest discover -s tools/revit/bridge -t . -p "test_*.py" (repository root).
Stdlib + the bridge's existing deps only. Fixture fixtures/whole-building/native-open-edge.json (capture + hand `meta`).

Readings (A), recorded in the gate-author report:
  - "two blocks" = two native grade levels lv-g (Block 1, kind ground) and lv-gb (Block 2, typical + grade), as Snowdon's
    blocks; the `ground:` choice named by building.open_edge_untouched needs two to four grade levels (assembly.py).
  - Segments are compared as unordered endpoint pairs (<= 1e-6 m); k counts runs along the line's native direction.
  - "listed 'open edge < 1.0 m'" = a diagnostics row whose message contains that text and whose objectIds hold the
    separation line's native id. OPEN_EDGE_UNVERIFIED = a diagnostics row with that code naming the room id in objectIds.
  - "byte-equal to the pins": SHA-256 of canonical(build_snapshot(...)) (the whole output, plan + diagnostics). The ground:
    pin is the pre-W10 output with the §11.8 W8 programme rule applied (W8 is built in the same build and adds
    sourceUse.outdoorUse to Pocket Park / Courtyard and recognises Plaza by design); the literal pre-amendment pin is in
    meta.pins.ground_pre_amendment for the record.
"""
import copy
import hashlib
import json
import pathlib
import unittest

from tools.rhino.bridge.model import canonical
from .convert import build_snapshot

ROOT = pathlib.Path(__file__).resolve().parents[3] / 'fixtures' / 'whole-building'
TOL = 1e-6


def load(name):
    raw = json.loads((ROOT / name).read_text(encoding='utf-8'))
    meta = raw.pop('meta')
    return raw, meta


def same_segment(got, want):
    def close(p, q):
        return abs(p[0] - q[0]) <= TOL and abs(p[1] - q[1]) <= TOL
    return (close(got[0], want[0]) and close(got[1], want[1])) or (close(got[0], want[1]) and close(got[1], want[0]))


def sha(out):
    return hashlib.sha256(canonical(out).encode()).hexdigest()


class OpenEdgeGate(unittest.TestCase):
    maxDiff = None

    def test_building_open_edge_entrances_from_source(self):
        """building.open_edge_entrances_from_source"""
        source, meta = load('native-open-edge.json')
        E = meta['expected']
        out = build_snapshot(copy.deepcopy(source), source['document']['id'], E['selection'])
        plan = out['plan']
        doors = {d['id']: d for d in plan['doors']}
        # The park gets exactly two `opening` thresholds, rooms [park, outside]: the west run and the long south run.
        openings = [d for d in plan['doors'] if d.get('kind') == 'opening' and 'outside' in d.get('rooms', [])]
        self.assertEqual(sorted(d['id'] for d in openings), sorted(o['id'] for o in E['openings']), 'exactly the two park openings, ids revit-open-edge-<separation line>-<k> (' + E['openings_why'] + ')')
        for want in E['openings']:
            got = doors.get(want['id'])
            self.assertIsNotNone(got, want['id'])
            self.assertEqual(got['rooms'], [E['park'], 'outside'], want['id'] + ': rooms [park, outside]')
            self.assertEqual(got['level'], E['park_level'], want['id'] + ': on the park level')
            self.assertTrue(same_segment(got['segment'], want['segment']), '%s: segment %s, expected %s (<= 1e-6 m)' % (want['id'], got['segment'], want['segment']))
            # One street entrance naming it, with no exit key.
            ents = [e for e in plan['entrances'] if e.get('door') == want['id']]
            self.assertEqual(len(ents), 1, want['id'] + ': one entrance names it')
            self.assertEqual(ents[0]['id'], want['entrance'], want['id'] + ': entrance id revit-street-<opening id>')
            self.assertEqual(ents[0]['kind'], 'street', want['id'] + ': street entrance')
            self.assertNotIn('exit', ents[0], want['id'] + ': no exit key (street resolves to true, §1.2)')
        # No other door is written: the as-built doors plus the two openings.
        self.assertEqual(sorted(doors), sorted(E['as_built_doors'] + [o['id'] for o in E['openings']]),
                         'no threshold for the café–park or park–vestibule edges, Courtyard (walled), Plaza (railings), Patio (not recognised) or Courtyard 2 (not grade)')
        for room, why in E['no_opening_rooms'].items():
            self.assertFalse([d['id'] for d in openings if room in d['rooms']], '%s: no opening (%s)' % (room, why))
        # The short south part gets no threshold and is listed "open edge < 1.0 m".
        short = E['short_part']
        self.assertFalse([d['id'] for d in plan['doors'] if same_segment(d['segment'], short['segment'])], 'the 0.6 m part gets no threshold')
        listed = [d for d in out['diagnostics'] if short['note'] in (d.get('message') or '') and short['separator'] in (d.get('objectIds') or [])]
        self.assertEqual(len(listed), 1, 'the short south part is listed "%s" once, naming %s (%s)' % (short['note'], short['separator'], [(d.get('code'), d.get('message')) for d in out['diagnostics']]))
        # Shares: E-B, west and south 1/3 each ± 1e-9, summing to 1.
        shares = {e['id']: e['arrival_share'] for e in plan['entrances']}
        self.assertEqual(sorted(shares), sorted(E['street_entrances']), 'street entrances: E-B and the two park runs')
        for eid in E['street_entrances']:
            self.assertAlmostEqual(shares[eid], E['share_each'], delta=1e-9, msg='%s share 1/3 (%s)' % (eid, E['share_why']))
        self.assertAlmostEqual(sum(shares.values()), 1, delta=1e-9, msg='shares sum to 1')
        # The railing-less variant: no park opening, one OPEN_EDGE_UNVERIFIED per recognised outdoor room on G.
        bare = copy.deepcopy(source)
        for row in bare['enclosureGeometry']:
            row['materialCategories'] = [c for c in row['materialCategories'] if c != 'OST_Railings']
        out2 = build_snapshot(bare, source['document']['id'], E['selection'])
        self.assertFalse([d['id'] for d in out2['plan']['doors'] if d.get('kind') == 'opening' and E['park'] in d.get('rooms', [])], 'railing-less capture: no park opening')
        unverified = [d for d in out2['diagnostics'] if d.get('code') == 'OPEN_EDGE_UNVERIFIED']
        named = sorted(r for d in unverified for r in (d.get('objectIds') or []) if r in E['railingless_unverified_rooms'])
        self.assertEqual(named, sorted(E['railingless_unverified_rooms']), 'one OPEN_EDGE_UNVERIFIED per recognised outdoor room on G (%s)' % E['railingless_why'])
        self.assertEqual(len(unverified), len(E['railingless_unverified_rooms']), 'exactly one per room')
        # Two calls give byte-identical canonical output.
        again = build_snapshot(copy.deepcopy(source), source['document']['id'], E['selection'])
        self.assertEqual(canonical(again), canonical(out), 'two calls: byte-identical canonical output')

    def test_building_open_edge_untouched(self):
        """building.open_edge_untouched (python part)"""
        nc, _ = load('native-capture.json')
        source, meta = load('native-open-edge.json')
        P = meta['pins']
        out = build_snapshot(copy.deepcopy(nc), nc['document']['id'], 'building:ph')
        self.assertEqual([out['revision'], sha(out)], [P['native_capture_building']['revision'], P['native_capture_building']['sha256']],
                         'native-capture.json building:ph is byte-equal to the pin (' + P['why'] + ')')
        g = build_snapshot(copy.deepcopy(source), source['document']['id'], meta['expected']['ground_selection'])
        self.assertEqual([g['revision'], sha(g)], [P['ground_with_w8_names']['revision'], P['ground_with_w8_names']['sha256']],
                         'native-open-edge.json ground:ph is byte-equal to the pin (pre-W10 output with the W8 names; ' + P['why'] + ')')


# ---------- Snowdon follow-ups (a)-(f) (owner 2026-11-06, "Yes, all five"; spec OK 2026-11-06, proxy for Yeony) ----------
# Spec section 13 P6 "Whole-building Snowdon" -> "Snowdon follow-ups (a)-(f)"; rule section 11.8 W10 step 2 amendment (a).
# Lines here: building.open_edge_obstacles_removed (python part; its ui part is packages/ui/test/p6-native-building.test.ts),
# building.followups_bridge_untouched. Gate-author block (test agent, 2026-11-06); appended, the tests above are unchanged.
# Fixture fixtures/whole-building/native-open-edge-blocked.json (capture + hand `meta`; pins in meta.followups_pins).
#
# Readings (A), recorded in the gate-author report:
#   - "Its provenance `removed`": the run's provenance row is found anywhere in plan.native_source lists as a dict with
#     nativeBoundaryId = the separation line and a `removed` list (a run removed entirely has no door, so no door id);
#     `removed` rows {from_m, to_m, length_m, obstacleId} are compared at <= 1e-6 m.
#   - "listed 'open edge < 1.0 m'": as building.open_edge_entrances_from_source, one diagnostics row per short part whose
#     message contains it and whose objectIds hold the separation line.
#   - "Planter variant: the south output equals native-open-edge.json's": the south line's openings (doors with their
#     entrances, minus arrival_share, which follows the building's N) and its provenance row equal those of
#     native-open-edge.json's building:ph output.
#   - building.followups_bridge_untouched: native-public-space.json holds no capture (only `names` and a plan `draft`), so
#     its clause cannot be run; the test fails that clause by name until the spec names a capture (spec defect, reported).
BLOCKED = 'native-open-edge-blocked.json'


def provenance_rows(plan, separator):
    ns = plan.get('native_source') or {}
    return [row for value in ns.values() if isinstance(value, list) for row in value
            if isinstance(row, dict) and row.get('nativeBoundaryId') == separator and 'removed' in row]


def same_removed(got, want):
    if len(got) != len(want):
        return False
    key = lambda r: (r.get('from_m', 0), r.get('to_m', 0))
    for g, w in zip(sorted(got, key=key), sorted(want, key=key)):
        if g.get('obstacleId') != w['obstacleId'] or any(abs(g.get(k, 1e9) - w[k]) > TOL for k in ('from_m', 'to_m', 'length_m')):
            return False
    return True


class FollowUpsOpenEdgeGate(unittest.TestCase):
    maxDiff = None

    def south(self, out):
        plan = out['plan']
        doors = sorted((d for d in plan['doors'] if d.get('kind') == 'opening' and d['id'].startswith('revit-open-edge-sep-park-s-')), key=lambda d: d['id'])
        ents = sorted(({k: v for k, v in e.items() if k != 'arrival_share'} for e in plan['entrances'] if e.get('door') in {d['id'] for d in doors}), key=lambda e: e['id'])
        rows = [row for row in (plan.get('native_source') or {}).get('doorProvenance', []) if row.get('nativeBoundaryId') == 'sep-park-s']
        return doors, ents, rows

    def test_building_open_edge_obstacles_removed(self):
        """building.open_edge_obstacles_removed (python part)"""
        source, meta = load(BLOCKED)
        E = meta['expected']
        out = build_snapshot(copy.deepcopy(source), source['document']['id'], E['selection'])
        plan = out['plan']
        W = E['west']
        # The west run gives no threshold and no entrance.
        west = [d['id'] for d in plan['doors'] if d['id'].startswith('revit-open-edge-' + W['separator'] + '-')]
        self.assertEqual(west, [], 'the west run gives no threshold (' + W['why'] + ')')
        self.assertFalse([e['id'] for e in plan['entrances'] if (e.get('door') or '').startswith('revit-open-edge-' + W['separator'])], 'and no entrance')
        # Its provenance `removed` lists the raised-surface span and the obstacle id.
        rows = provenance_rows(plan, W['separator'])
        self.assertEqual(len(rows), 1, 'one provenance row with `removed` for %s (%s)' % (W['separator'], (plan.get('native_source') or {}).get('doorProvenance')))
        if rows:
            self.assertTrue(same_removed(rows[0]['removed'], W['removed']), 'west removed %s, expected %s (<= 1e-6 m)' % (rows[0]['removed'], W['removed']))
        # The clear remainder is listed "open edge < 1.0 m".
        listed = [d for d in out['diagnostics'] if W['note'] in (d.get('message') or '') and W['separator'] in (d.get('objectIds') or [])]
        self.assertEqual(len(listed), len(W['short_parts']), 'each clear west part < 1.0 m is listed "%s" (%s)' % (W['note'], [(d.get('code'), d.get('message')) for d in out['diagnostics']]))
        # The south side: two `opening` thresholds with `street` entrances, segments as meta, `removed` names the planter.
        doors = {d['id']: d for d in plan['doors']}
        south = sorted(d['id'] for d in plan['doors'] if d.get('kind') == 'opening' and d['id'].startswith('revit-open-edge-sep-park-s-'))
        self.assertEqual(south, sorted(o['id'] for o in E['openings']), 'two south openings (' + E['south_why'] + ')')
        for want in E['openings']:
            got = doors.get(want['id'])
            self.assertIsNotNone(got, want['id'])
            if got is None:
                continue
            self.assertEqual([got['rooms'], got['level']], [[E['park'], 'outside'], E['park_level']], want['id'] + ': rooms [park, outside] on the park level')
            self.assertTrue(same_segment(got['segment'], want['segment']), '%s: segment %s, expected %s (<= 1e-6 m)' % (want['id'], got['segment'], want['segment']))
            ents = [e for e in plan['entrances'] if e.get('door') == want['id']]
            self.assertEqual([(e['id'], e['kind']) for e in ents], [(want['entrance'], 'street')], want['id'] + ': one street entrance revit-street-<opening id>')
            prov = [row for row in (plan.get('native_source') or {}).get('doorProvenance', []) if row.get('id') == want['id']]
            self.assertEqual(len(prov), 1, want['id'] + ': one provenance row')
            if prov:
                self.assertTrue(same_removed(prov[0].get('removed', []), E['south_removed']), '%s: removed %s, expected %s' % (want['id'], prov[0].get('removed'), E['south_removed']))
        # Shares: E-B and the two south entrances 1/3 each.
        shares = {e['id']: e['arrival_share'] for e in plan['entrances']}
        self.assertEqual(sorted(shares), sorted(E['street_entrances']), 'street entrances: E-B and the two south runs')
        for eid in E['street_entrances']:
            self.assertAlmostEqual(shares.get(eid, -1), E['share_each'], delta=1e-9, msg='%s share 1/3 (%s)' % (eid, E['share_why']))
        # Planter variant: the south output equals native-open-edge.json's.
        V = E['planter_variant']
        moved = copy.deepcopy(source)
        for row in moved['furnishings']:
            if row['id'] == V['furnishing']:
                row['point'] = [row['point'][0], row['point'][1] + V['dy_m']]
                row['solidTriangles'] = [[[p[0], p[1] + V['dy_m'], p[2]] for p in t] for t in row['solidTriangles']]
        out_v = build_snapshot(moved, source['document']['id'], E['selection'])
        oe, _ = load('native-open-edge.json')
        out_oe = build_snapshot(copy.deepcopy(oe), oe['document']['id'], E['selection'])
        self.assertEqual(self.south(out_v), self.south(out_oe), 'planter variant: the south output equals native-open-edge.json\'s (' + V['why'] + ')')
        self.assertFalse([d['id'] for d in out_v['plan']['doors'] if d['id'].startswith('revit-open-edge-' + W['separator'] + '-')], 'planter variant: the west run is still removed')
        # Two calls give byte-identical canonical output.
        again = build_snapshot(copy.deepcopy(source), source['document']['id'], E['selection'])
        self.assertEqual(canonical(again), canonical(out), 'two calls: byte-identical canonical output')

    def test_building_followups_bridge_untouched(self):
        """building.followups_bridge_untouched"""
        _, meta = load(BLOCKED)
        P = meta['followups_pins']
        nc, _ = load('native-capture.json')
        oe, oem = load('native-open-edge.json')
        cases = [('native-capture.json building:ph', nc, 'building:ph', P['native_capture_building']),
                 ('native-open-edge.json building:ph', oe, 'building:ph', P['native_open_edge_building']),
                 ('native-open-edge.json ground:ph', oe, oem['expected']['ground_selection'], P['native_open_edge_ground'])]
        for name, src, sel, pin in cases:
            with self.subTest(name):
                out = build_snapshot(copy.deepcopy(src), src['document']['id'], sel)
                self.assertEqual([out['revision'], sha(out)], [pin['revision'], pin['sha256']], name + ' is byte-equal to the pin (' + P['why'] + ')')
        with self.subTest('native-public-space.json building:ph'):
            raw = json.loads((ROOT / 'native-public-space.json').read_text(encoding='utf-8'))
            self.assertTrue('document' in raw and 'rooms' in raw and 'levels' in raw,
                            'native-public-space.json building:ph: the fixture holds no bridge capture (keys %s), so its building: assembly cannot be pinned; '
                            'spec defect reported by the gate author, awaiting the architect' % sorted(raw))


if __name__ == '__main__':
    unittest.main()
