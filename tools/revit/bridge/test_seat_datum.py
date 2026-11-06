"""P6 gate, "Whole-building Snowdon" -> "Snowdon follow-ups (a)-(f)" (owner 2026-11-06, "Yes, all five"; spec OK 2026-11-06,
proxy for Yeony; spec section 13 P6, section 11.8 W8 "Seats on the room's own floor", amendment (e)). Line here:
building.seats_on_room_floor (python part; its ui part is packages/ui/test/p6-native-building.test.ts).
Gate-author file (test agent, 2026-11-06): the coding agent builds against it and may not edit it or fixtures/whole-building/*.

Run as the existing bridge tests: py -3 -B -m unittest discover -s tools/revit/bridge -t . -p "test_*.py" (repository root).
Fixture fixtures/whole-building/native-raised-dining.json (capture + hand `meta`).

Readings (A), recorded in the gate-author report:
  - "the six chairs give revit-approach-* seat targets in the dining room at the meta points <= 1e-6 m": exactly the six ids
    of meta.expected.dining_seats, each with room g-dining, type seat and its point within 1e-6 m (x and y); no other target in
    the dining room (the table-with-chairs family gives none).
  - "The cafe's targets equal those of the as-built level test": the cafe's targets deep-equal meta.expected.cafe_targets
    (hand values, also recorded from the pre-amendment bridge).
  - v1 / v2 are built from the base capture by the edits in meta.expected.v1 / v2.
  - "Two calls give byte-identical output": canonical(build_snapshot(...)) of two calls on the base capture.
"""
import copy
import json
import pathlib
import unittest

from tools.rhino.bridge.model import canonical
from .convert import build_snapshot

FIXTURE = pathlib.Path(__file__).resolve().parents[3] / 'fixtures' / 'whole-building' / 'native-raised-dining.json'
TOL = 1e-6


def load():
    raw = json.loads(FIXTURE.read_text(encoding='utf-8'))
    meta = raw.pop('meta')
    return raw, meta


def variant_v1(source, spec):
    s = copy.deepcopy(source)
    s['groundGeometry'] = [g for g in s['groundGeometry'] if g['id'] != spec['replace_ground']] + [copy.deepcopy(spec['with'])]
    return s


def variant_v2(source, spec):
    s = copy.deepcopy(source)
    s['furnishings'] = [f for f in s['furnishings'] if f.get('family') != spec['remove_family']]
    return s


class SeatDatumGate(unittest.TestCase):
    maxDiff = None

    def test_building_seats_on_room_floor(self):
        """building.seats_on_room_floor (python part)"""
        source, meta = load()
        E = meta['expected']
        sel = meta['selection']
        out = build_snapshot(copy.deepcopy(source), source['document']['id'], sel)
        targets = out['plan']['targets']
        dining = sorted((t for t in targets if t.get('room') == 'g-dining'), key=lambda t: t['id'])
        want = sorted(E['dining_seats'], key=lambda t: t['id'])
        self.assertEqual([t['id'] for t in dining], [t['id'] for t in want], 'the six chairs give revit-approach-* targets in the dining room, the table none (' + E['seats_why'] + ')')
        for got, w in zip(dining, want):
            self.assertEqual([got.get('type'), got.get('room')], ['seat', 'g-dining'], got['id'] + ': a seat in the dining room')
            self.assertTrue(abs(got['point'][0] - w['point'][0]) <= TOL and abs(got['point'][1] - w['point'][1]) <= TOL,
                            '%s: point %s, expected %s (<= 1e-6 m)' % (got['id'], got['point'], w['point']))
        self.assertFalse([t['id'] for t in targets if 'table' in t['id']], 'the table-with-chairs family gives no target')
        cafe = [t for t in targets if t.get('room') == 'g-cafe']
        self.assertEqual(cafe, E['cafe_targets'], "the cafe's targets equal those of the as-built level test (" + E['cafe_why'] + ')')
        # v1: the dining floor as a flat raised slab -> no dining seat target (raised-surface clearance). v2: no chairs -> none.
        for name, src in (('v1', variant_v1(source, E['v1'])), ('v2', variant_v2(source, E['v2']))):
            o = build_snapshot(src, source['document']['id'], sel)
            self.assertEqual([t['id'] for t in o['plan']['targets'] if t.get('room') == 'g-dining'], [], name + ': no dining seat target (' + E[name]['why'] + ')')
        # Two calls give byte-identical output.
        again = build_snapshot(copy.deepcopy(source), source['document']['id'], sel)
        self.assertEqual(canonical(again), canonical(out), 'two calls: byte-identical canonical output')


if __name__ == '__main__':
    unittest.main()
