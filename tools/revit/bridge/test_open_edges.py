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


if __name__ == '__main__':
    unittest.main()
