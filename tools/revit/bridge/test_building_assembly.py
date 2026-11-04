"""P6 gate, "Whole-building Snowdon" (owner 2026-11-03; spec OK 2026-11-04, "Spec OK both, defaults"; spec §13 P6, §11.8 W1-W3,
§12 "Whole-building assembly" row: exact; <= 1e-6 m). Lines here: building.levels_and_links_from_source,
building.fixtures_and_counters_from_native_only. Gate-author file (test agent): the coding agent builds against it and may not
edit it or fixtures/whole-building/*.

Run as the existing bridge tests: python -m unittest discover -s tools/revit/bridge -t . -v (from the repository root;
`py` on Windows). Stdlib + the bridge's existing deps only. No test reads the RVT or .playwright-mcp/.

API assumed (spec names; shapes are the gate author's readings, recorded in the gate-author report):
  build_snapshot(source, document_id, 'building:<phase id>') (convert.py dispatches to assembly.py, as 'ground:' does today);
    it returns {protocol, document, levelId, revision, plan, diagnostics}. build_status(source)['floors'] lists the choice
    'building:<phase id>'.
  Review items are diagnostics rows {code, message, objectIds?}: LINK_UNRESOLVED names the car's native shaft room id in
    objectIds; an unknown plumbing family is "listed" = a diagnostic whose objectIds holds its native id.
  GROUND_IDENTITY_CONFLICT is the code of a raised BridgeError (as built) or of a diagnostic row.
  plan.native_source.excludedLevels rows {id (native level id, or its plan id), reason, ...}.
  Links are identified by type and stop levels (the bridge chooses link ids); stair X / Y by the stair room its stops lie in,
  lift cars by the side of the landing (each car's door is at its own y, fixture meta.expected.lift_links.stop_y).
  Capture fields the add-in does not write yet (stairs[], fixtures[].facing): fixtures/whole-building/README.md.
"""
import copy
import json
import pathlib
import unittest

from tools.rhino.bridge.model import BridgeError, canonical
from .convert import build_snapshot, build_status

FIXTURE = pathlib.Path(__file__).resolve().parents[3] / 'fixtures' / 'whole-building' / 'native-capture.json'
TOL = 1e-6


def load():
    raw = json.loads(FIXTURE.read_text(encoding='utf-8'))
    meta = raw.pop('meta')
    return raw, meta


def snapshot(source, meta):
    return build_snapshot(source, source['document']['id'], meta['expected']['selection'])


def codes(out):
    return [d.get('code') for d in out.get('diagnostics', [])]


def stop_levels(link):
    return sorted(s['level'] for s in link['stops'])


def inside(point, box):
    return box[0] - TOL <= point[0] <= box[2] + TOL and box[1] - TOL <= point[1] <= box[3] + TOL


class BuildingAssemblyGate(unittest.TestCase):
    maxDiff = None

    def test_building_levels_and_links_from_source(self):
        """building.levels_and_links_from_source"""
        source, meta = load()
        E = meta['expected']
        self.assertIn(E['selection'], [f['id'] for f in build_status(copy.deepcopy(source))['floors']], 'build_status offers the building: choice')
        out = snapshot(copy.deepcopy(source), meta)
        plan = out['plan']
        # Levels: exactly the room-bearing ones, in elevation order; kinds and floor_to_floor_m as §11.8 W1.
        self.assertEqual([l['id'] for l in plan['levels']], [l['id'] for l in E['levels']], 'room-bearing levels in elevation order')
        for got, want in zip(plan['levels'], E['levels']):
            self.assertAlmostEqual(got['elevation_m'], want['elevation_m'], delta=TOL, msg=want['id'] + ' elevation')
            self.assertEqual(got['kind'], want['kind'], want['id'] + ' kind: ' + want['why'])
            if want.get('grade'):
                self.assertIs(got.get('grade'), True, want['id'] + ' grade: true')
            self.assertAlmostEqual(got.get('floor_to_floor_m', float('nan')), want['floor_to_floor_m'], delta=TOL, msg=want['id'] + ' floor_to_floor_m: ' + want['why'])
        excluded = plan.get('native_source', {}).get('excludedLevels')
        self.assertIsInstance(excluded, list, 'native_source.excludedLevels is written')
        for want in E['excluded_levels']:
            rows = [r for r in excluded if r.get('id') in (want['id'], want['id'] + ':' + source['phases'][0]['id'])]
            self.assertEqual(len(rows), 1, 'the parapet datum is listed once in excludedLevels')
            self.assertEqual(rows[0].get('reason'), want['reason'])
        self.assertEqual(len(excluded), len(E['excluded_levels']), 'only the datum-only level is excluded')
        # Stair links: X A-L2 and L2-L3 only, Y B-L2; rise = elevation difference, width = native run (Y: WB4 1.2 m).
        stairs = [l for l in plan['vertical_links'] if l['type'] == 'stair']
        self.assertEqual(sorted(stop_levels(l) for l in stairs), sorted(sorted(w['stops']) for w in E['stair_links']),
                         'stair links: ' + E['stair_links_never'])
        for want in E['stair_links']:
            got = [l for l in stairs if stop_levels(l) == sorted(want['stops']) and all(inside(s['point'], want['in']) for s in l['stops'])]
            self.assertEqual(len(got), 1, 'one stair link %s with its stops in its stair room %s: %s' % (want['stops'], want['in'], want['why']))
            self.assertEqual(len(got[0]['stops']), 2, 'two stops per stair link')
            self.assertAlmostEqual(got[0]['stair']['rise_m'], want['rise_m'], delta=TOL, msg='rise ' + want['why'])
            self.assertAlmostEqual(got[0]['stair']['width_m'], want['width_m'], delta=TOL, msg='width ' + want['why'])
        a, b = E['levels'][1]['id'], E['levels'][2]['id']
        self.assertFalse([l['id'] for l in plan['vertical_links'] if {a, b} <= {s['level'] for s in l['stops']}], 'no link joins the grade levels A and B')
        # Lift links: one per native car, never merged; a stop iff a lift door on that level.
        lifts = [l for l in plan['vertical_links'] if l['type'] == 'elevator']
        self.assertEqual(len(lifts), len(E['lift_links']), 'one elevator link per native car (E1, E3, E2)')
        for want in E['lift_links']:
            lo, hi = want['stop_y']
            got = [l for l in lifts if all(lo < s['point'][1] < hi for s in l['stops'])]
            self.assertEqual(len(got), 1, 'one link for car %s (landings in front of its door): %s' % (want['car'], want['why']))
            self.assertEqual(stop_levels(got[0]), sorted(want['stops']), 'car %s stops: %s' % (want['car'], want['why']))
        # A car with one door: LINK_UNRESOLVED and no link.
        one = copy.deepcopy(source)
        for row in one['enclosureGeometry']:
            row['fixtures'] = [f for f in row['fixtures'] if f['id'] != 'ld-e2-lv-3']
        out1 = snapshot(one, meta)
        unresolved = [d for d in out1['diagnostics'] if d.get('code') == 'LINK_UNRESOLVED']
        self.assertTrue(any('e2' in (d.get('objectIds') or []) for d in unresolved), E['one_door_case'])
        self.assertFalse([l for l in out1['plan']['vertical_links'] if l['type'] == 'elevator' and all(208 < s['point'][1] < 210 for s in l['stops'])], 'no link for the one-door car')
        # A conflicting native id: GROUND_IDENTITY_CONFLICT.
        bad = copy.deepcopy(source)
        next(d for d in bad['doors'] if d['id'] == 'd-3-u302')['id'] = 'd-2-u205'
        try:
            outc = snapshot(bad, meta)
            self.assertIn('GROUND_IDENTITY_CONFLICT', codes(outc), E['conflict_case'])
        except BridgeError as error:
            self.assertEqual(error.code, 'GROUND_IDENTITY_CONFLICT', E['conflict_case'])
        # Two calls: byte-identical canonical output.
        self.assertEqual(canonical(snapshot(copy.deepcopy(source), meta)), canonical(snapshot(copy.deepcopy(source), meta)), 'two calls, byte-identical canonical output')

    def test_building_fixtures_and_counters_from_native_only(self):
        """building.fixtures_and_counters_from_native_only"""
        source, meta = load()
        E = meta['expected']
        out = snapshot(copy.deepcopy(source), meta)
        plan = out['plan']
        fixtures = [t for t in plan['targets'] if 'fixture' in t]
        self.assertEqual(sorted(t['id'] for t in fixtures), sorted(w['id'] for w in E['fixtures']), 'one target per mapped native fixture, id revit-fixture-<native id>')
        for want in E['fixtures']:
            got = next(t for t in fixtures if t['id'] == want['id'])
            self.assertEqual([got['fixture'], got['type'], got['assignment'], got['level']], [want['fixture'], 'equipment', 'shared', E['fixture_level']], want['why'])
            self.assertAlmostEqual(got['point'][0], want['point'][0], delta=TOL, msg=want['id'] + ' x: ' + want['why'])
            self.assertAlmostEqual(got['point'][1], want['point'][1], delta=TOL, msg=want['id'] + ' y: ' + want['why'])
            if 'room' in got:
                self.assertEqual(got['room'], E['fixture_rooms'][want['fixture']], want['id'] + ' room')
        for nid in E['not_imported']:
            self.assertFalse([t for t in plan['targets'] if nid in t['id']], nid + ': an unknown family is not imported')
            self.assertTrue(any(nid in (d.get('objectIds') or []) for d in out['diagnostics']), nid + ': an unknown family is listed in the review')
        rooms_with = {E['fixture_rooms'][t['fixture']] for t in fixtures}
        self.assertEqual(rooms_with, {'b-wc', 'b-cafe'}, 'only the rooms holding native fixtures get fixtures')
        self.assertEqual(plan['service_points'], [], 'no service_points[] is written')
        wc = [r for r in plan['rooms'] if r['id'] == E['wc_room']]
        self.assertEqual(len(wc), 1)
        self.assertEqual(wc[0].get('tag'), 'wc')
        self.assertNotIn('wc_use', wc[0], 'wc_use is not written; wcUse reads the label ("all" for Washroom: sim-core test)')
        self.assertNotRegex(wc[0].get('label', ''), r'(?i)\b(wo)?men\b', 'the label gives wcUse "all"')


if __name__ == '__main__':
    unittest.main()
