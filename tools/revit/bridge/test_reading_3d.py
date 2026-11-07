"""P6 gate, "Whole-building Snowdon" -> "3D reading" (owner 2026-11-06, `51138a4`, "it should look at 3d if it is available to
understand the relationship between floors and rooms"; spec OK 2026-11-06, owner, "Spec OK, defaults"; clarifications 8ef4a13
(WB52 "Yes, room floor"), fa3d820 (non-primary design options "Use them as is"); spec section 13 P6, section 11.8 W14, section 12
"3D reading" row: exact; <= 1e-6 m (m2 for areas); byte-identical). Lines here (python parts):
reading3d.rooms_on_their_floors, reading3d.voids_from_slabs, reading3d.connections_by_contact, reading3d.report_every_element,
reading3d.fallback_when_absent, reading3d.untouched. Their ui parts are packages/ui/test/p6-reading-report.test.ts.
Gate-author file (test agent, 2026-11-06): the coding agent builds against it and may not edit it or fixtures/whole-building/*.

Run as the existing bridge tests: py -3 -B -m unittest discover -s tools/revit/bridge -t . -p "test_*.py" (repository root).
Stdlib + the bridge's existing deps only. No test reads the RVT or .playwright-mcp/. Fixtures fixtures/whole-building/
native-3d.json (captureVersion 8 + hand `meta`) and native-3d-v7.json (the same capture at v7 + pre-amendment pins).

API assumed (spec names; readings A, recorded in the gate-author report):
  - build_snapshot(source, document id, 'building:ph') reads a v8 capture in 3D (WB44); the output is the as-built shape
    {protocol, document, levelId, revision, plan, diagnostics}; room / door / link ids as built (base piece = native id, other
    pieces <id>@<native level id>, doors = native id; the bridge chooses link ids, links are matched by their stops).
  - "ownFloorM" / "floorOffsetM" may sit on the room record (any depth) or on a native_source row naming the room (id / roomId /
    nativeId / room); every value found must equal the hand value.
  - "level M is labelled 'mezzanine' in the level provenance": a native_source row naming lv-m / lv-m:ph (id / levelId / level)
    whose text contains "mezzanine".
  - "every piece's evidence names its slab id or 'floor from room base'": the piece's room record or a readingReport row whose
    nativeId / objectIds name the piece holds the room's own-floor slab id (W14.2 rule 1) or that text (rule 2).
  - readingReport rows {nativeId, kind, name, level, used?, dropped?, reason, objectIds}: "used xor dropped" = exactly one of
    `used` / `dropped` is truthy; a reason code is matched in `dropped` or `reason`. One row per captured element = one row whose
    nativeId is the element id, among rows whose kind is not a room piece (kind containing "piece"); a stair landing written both
    in stairs[].landings and floorGeometry (same native id) is one element.
  - DOOR kind "steps" is the plan door's `kind` (as built, convert.py).
"""
import collections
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


def sha(out):
    return hashlib.sha256(canonical(out).encode()).hexdigest()


def snap(source, selection='building:ph'):
    return build_snapshot(copy.deepcopy(source), source['document']['id'], selection)


def walk(value):
    """Every dict nested in value (lists and dicts), depth first."""
    if isinstance(value, dict):
        yield value
        for v in value.values():
            yield from walk(v)
    elif isinstance(value, list):
        for v in value:
            yield from walk(v)


def names(row, ids):
    return any(isinstance(row.get(k), str) and row.get(k) in ids for k in ('id', 'roomId', 'nativeId', 'room', 'levelId', 'level'))


def values_of(plan, room_id, key):
    room = next((r for r in plan['rooms'] if r['id'] == room_id), None)
    rows = list(walk(room)) if room else []
    rows += [r for r in walk(plan.get('native_source') or {}) if names(r, {room_id})]
    return [r[key] for r in rows if key in r]


def report_of(plan):
    return (plan.get('native_source') or {}).get('readingReport') or {}


def rows_naming(plan, ident):
    return [r for r in report_of(plan).get('rows', []) if r.get('nativeId') == ident or ident in (r.get('objectIds') or [])]


def is_piece_row(row):
    return 'piece' in str(row.get('kind', '')).lower()


def stop_key(link):
    return sorted([s['level'], s['room']] for s in link['stops'])


class Reading3DGate(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.source, cls.meta = load('native-3d.json')
        cls.E = cls.meta['expected']
        cls.out = snap(cls.source, cls.E['selection'])
        cls.plan = cls.out['plan']

    def test_reading3d_rooms_on_their_floors(self):
        """reading3d.rooms_on_their_floors"""
        E, plan = self.E, self.plan
        # Plan levels = G2, G, M, L2, L3 (parapet in excludedLevels, "no rooms").
        got = sorted([[l['id'], l['elevation_m']] for l in plan['levels']], key=lambda x: x[1])
        self.assertEqual([g[0] for g in got], [w[0] for w in E['plan_levels']], 'plan levels (%s)' % E['plan_levels_why'])
        for (gid, ge), (wid, we) in zip(got, E['plan_levels']):
            self.assertAlmostEqual(ge, we, delta=TOL, msg=gid + ' elevation')
        excluded = {(x.get('id') or '').split(':')[0]: x.get('reason') for x in (plan.get('native_source') or {}).get('excludedLevels', [])}
        for x in E['excluded_levels']:
            self.assertEqual(excluded.get(x['id']), x['reason'], x['id'] + ' in excludedLevels, "no rooms"')
        self.assertNotIn('lv-m', excluded, 'M is a plan level, not excluded')
        # "Mezzanine Dining" on M with ownFloorM 2.0; level M labelled "mezzanine" in the level provenance.
        M = E['mezzanine']
        room = {r['id']: r for r in plan['rooms']}
        self.assertEqual(room.get(M['room'], {}).get('level'), M['level'], 'Mezzanine Dining on M (%s)' % E['mezzanine_why'])
        own = values_of(plan, M['room'], 'ownFloorM')
        self.assertTrue(own, 'Mezzanine Dining carries ownFloorM')
        for v in own:
            self.assertAlmostEqual(v, M['ownFloorM'], delta=TOL, msg='Mezzanine Dining ownFloorM')
        ns = plan.get('native_source') or {}
        labelled = [r for r in walk(ns) if names(r, set(M['level_native_ids'])) and M['level_label'] in json.dumps(r, ensure_ascii=False).lower()]
        self.assertTrue(labelled, 'level M is labelled "mezzanine" in the level provenance')
        # "Outdoor Dining" on G with floorOffsetM 0.60 (<= 1e-6 m).
        R = E['raised']
        self.assertEqual(room.get(R['room'], {}).get('level'), R['level'], 'Outdoor Dining on G (%s)' % E['raised_why'])
        off = values_of(plan, R['room'], 'floorOffsetM')
        self.assertTrue(off, 'Outdoor Dining carries floorOffsetM')
        for v in off:
            self.assertAlmostEqual(v, R['floorOffsetM'], delta=TOL, msg='Outdoor Dining floorOffsetM')
        # Each room's pieces and ids are as meta; every piece's evidence names its slab id or "floor from room base".
        want = {pid: lvl for pieces in E['pieces'].values() for pid, lvl in pieces.items()}
        self.assertEqual(sorted(room), sorted(want), 'room pieces and ids (%s)' % E['pieces_why'])
        for pid, lvl in want.items():
            self.assertEqual(room.get(pid, {}).get('level'), lvl, pid + ' plan level')
        for base, pieces in E['pieces'].items():
            evidence = E['own_floor_evidence'][base]
            for pid in pieces:
                text = json.dumps([room.get(pid)] + rows_naming(plan, pid), ensure_ascii=False)
                self.assertIn(evidence, text, '%s: evidence names %r (%s)' % (pid, evidence, E['own_floor_evidence_why']))
        # Two calls give byte-identical canonical output.
        self.assertEqual(canonical(snap(self.source)), canonical(self.out), 'two calls: byte-identical canonical output')

    def test_reading3d_voids_from_slabs(self):
        """reading3d.voids_from_slabs (python part)"""
        room = {r['id']: r for r in self.plan['rooms']}
        for pid, want in self.E['voids'].items():
            with self.subTest(pid):
                r = room.get(pid, {})
                use = r.get('sourceUse') or {}
                self.assertEqual(r.get('reviewRole'), want['reviewRole'], pid + ' keeps reviewRole upper-unit-volume')
                self.assertIs(use.get('openToBelow'), want['openToBelow'], '%s openToBelow (%s)' % (pid, self.E['voids_why']))
                ev = use.get('slabEvidence') or {}
                for k in ('voidAreaM2', 'pieceAreaM2'):
                    self.assertIsInstance(ev.get(k), (int, float), pid + ' slabEvidence.' + k)
                    self.assertAlmostEqual(ev.get(k, -1), want[k], delta=TOL, msg=pid + ' slabEvidence.' + k)
                self.assertEqual(sorted(ev.get('slabIds', [])), sorted(want['slabIds']), pid + ' slabEvidence.slabIds')

    def test_reading3d_connections_by_contact(self):
        """reading3d.connections_by_contact"""
        E, plan = self.E, self.plan
        doors = {d['id']: d for d in plan['doors']}
        # Doors join the volumes whose floors lie under their probes below the opening head (WB52 as amended).
        for did, want in E['doors'].items():
            with self.subTest(did):
                d = doors.get(did)
                self.assertIsNotNone(d, '%s is a plan door (%s)' % (did, E['doors_why']))
                if d is None:
                    continue
                self.assertEqual(sorted(d['rooms']), sorted(want['rooms']), did + ' joins ' + ' and '.join(want['rooms']))
                self.assertEqual(d['level'], want['level'], did + ' on the plan level of its sill')
                if 'kind' in want:
                    self.assertEqual(d.get('kind'), want['kind'], did + ': Cafe <-> Outdoor Dining is steps')
                if 'revit_relation' in want:
                    text = json.dumps([r for r in walk(plan.get('native_source') or {}) if r.get('id') == did or r.get('nativeId') == did]
                                      + [d] + [x for x in self.out['diagnostics'] if did in (x.get('objectIds') or [])], ensure_ascii=False)
                    self.assertIn(want['revit_relation'], text, did + ': evidence lists the Revit relation "Unit 507 ↔ none"')
        # Links: st-cafe Cafe (G) <-> Mezzanine Dining (M), rise 2.0, length = the sum of its runs, exit false; S1 G-L2 and L2-L3
        # (L2 stop in S1@L2, no L2 door), no roof link; st-s2 G-M; the unit stair none (STAIR_NOT_LINKED); no link joins G and G2.
        stairs = [l for l in plan['vertical_links'] if l['type'] == 'stair']
        self.assertEqual(sorted(stop_key(l) for l in stairs), sorted(sorted(w['stops']) for w in E['stair_links']),
                         'stair links by their stops (%s)' % E['stair_links_why'])
        for w in E['stair_links']:
            link = next((l for l in stairs if stop_key(l) == sorted(w['stops'])), None)
            if link is None:
                continue
            for k in ('rise_m', 'length_m', 'width_m'):
                self.assertAlmostEqual(link['stair'][k], w[k], delta=TOL, msg='%s %s: %s' % (w['source'], w['stops'], k))
            if 'exit' in w:
                self.assertIs(link.get('exit'), w['exit'], 'st-cafe link: exit false (WB55)')
        levels = {l['id'] for l in plan['levels']}
        for l in plan['vertical_links']:
            self.assertTrue(all(s['level'] in levels for s in l['stops']), l['id'] + ': every stop on a plan level (no roof link)')
            self.assertFalse({'lv-g:ph', 'lv-g2:ph'} <= {s['level'] for s in l['stops']}, l['id'] + ' joins G and G2')
        self.assertFalse([l['id'] for l in plan['vertical_links'] if any(s['room'].split('@')[0] == 'l2-u202' for s in l['stops'])], 'the unit stair gives no link')
        self.assertTrue([d for d in self.out['diagnostics'] if d.get('code') == 'STAIR_NOT_LINKED' and E['unit_stair'] in (d.get('objectIds') or [])]
                        or [r for r in rows_naming(plan, E['unit_stair']) if 'STAIR_NOT_LINKED' in json.dumps(r)], 'st-u202: STAIR_NOT_LINKED')
        # Chairs: revit-approach-* seats in their rooms at the meta points; the table gives none.
        targets = {t['id']: t for t in plan['targets']}
        for tid, rid, lvl, point, heading in E['seats']:
            with self.subTest(tid):
                t = targets.get(tid)
                self.assertIsNotNone(t, '%s present (%s)' % (tid, E['seats_why']))
                if t is None:
                    continue
                self.assertEqual([t.get('type'), t.get('room'), t.get('level')], ['seat', rid, lvl], tid)
                self.assertTrue(abs(t['point'][0] - point[0]) <= TOL and abs(t['point'][1] - point[1]) <= TOL, '%s point %s, expected %s' % (tid, t['point'], point))
                self.assertAlmostEqual(t.get('heading_deg', -1), heading, delta=TOL, msg=tid + ' heading')
        self.assertFalse([t for t in targets if 'table-1' in t], 'the table gives no target')
        # v1: the flat slab is the room's own floor: the same six seats, no revit-raised-surface-* obstacle in Outdoor Dining.
        V = self.meta['variants']['v1']
        v1 = copy.deepcopy(self.source)
        v1['floorGeometry'] = [V['floorGeometry'] if r['id'] == V['replace'] else r for r in v1['floorGeometry']]
        v1['groundGeometry'] = [V['groundGeometry'] if r['id'] == V['replace'] else r for r in v1['groundGeometry']]
        p1 = snap(v1)['plan']
        t1 = {t['id']: t for t in p1['targets']}
        outdoor = [s for s in E['seats'] if s[1] == E['raised']['room']]
        self.assertEqual(sorted(t for t in t1 if t1[t].get('room') == E['raised']['room'] and t1[t].get('type') == 'seat'), sorted(s[0] for s in outdoor), 'v1: the same six seats (' + V['why'] + ')')
        for tid, rid, lvl, point, heading in outdoor:
            t = t1.get(tid)
            if t:
                self.assertTrue(abs(t['point'][0] - point[0]) <= TOL and abs(t['point'][1] - point[1]) <= TOL, 'v1 %s point %s' % (tid, t['point']))
        x0, y0, x1, y1 = V['outdoor_box']
        raised = [o['id'] for o in p1['obstacles'] if o['id'].startswith('revit-raised-surface-') and o.get('level') == E['raised']['level']
                  and x0 - TOL <= sum(p[0] for p in o['polygon']) / len(o['polygon']) <= x1 + TOL and y0 - TOL <= sum(p[1] for p in o['polygon']) / len(o['polygon']) <= y1 + TOL]
        self.assertEqual(raised, [], 'v1: no revit-raised-surface-* obstacle in Outdoor Dining')
        # The planter has a FURNITURE_UNPLACED row and no obstacle.
        rows = [r for r in report_of(plan).get('rows', []) if r.get('nativeId') == E['planter']]
        self.assertTrue(rows and all(r.get('dropped') and 'FURNITURE_UNPLACED' in json.dumps([r.get('dropped'), r.get('reason')]) for r in rows),
                        'planter: a FURNITURE_UNPLACED row (%s)' % E['planter_why'])
        self.assertFalse([o['id'] for o in plan['obstacles'] if o['id'].startswith(E['planter'])], 'planter: no obstacle')

    def test_reading3d_report_every_element(self):
        """reading3d.report_every_element (python part)"""
        E, src, plan = self.E, self.source, self.plan
        rep = report_of(plan)
        self.assertEqual(rep.get('mode'), '3d', 'native_source.readingReport.mode = "3d"')
        rows = rep.get('rows', [])
        ids = set()
        ids |= {r['id'] for r in src['rooms']} | {d['id'] for d in src['doors']} | {f['id'] for f in src['furnishings']}
        for s in src['stairs']:
            ids |= {s['id']} | {r['id'] for r in s['runs']} | {l['id'] for l in s.get('landings', [])}
        ids |= {f['id'] for f in src['floorGeometry']}
        ids |= {x['id'] for e in src['enclosureGeometry'] for x in e.get('fixtures', [])}
        ids |= {x['id'] for x in src['inventory']['skipped']}
        per = collections.Counter(r.get('nativeId') for r in rows if not is_piece_row(r))
        self.assertEqual(sorted(i for i in ids if per[i] != 1), [], 'every captured element has exactly one row (ids with 0 or > 1 rows)')
        self.assertEqual([r.get('nativeId') for r in rows if bool(r.get('used')) == bool(r.get('dropped'))], [], 'every row: used xor dropped')
        counts = rep.get('counts', {})
        kinds = collections.defaultdict(list)
        for r in rows:
            kinds[r.get('kind')].append(r)
        self.assertEqual(sorted(counts), sorted(kinds), 'one counts entry per row kind')
        for kind, rs in kinds.items():
            c = counts.get(kind, {})
            used = sum(1 for r in rs if r.get('used'))
            self.assertEqual([c.get('captured'), c.get('used'), c.get('dropped')], [len(rs), used, len(rs) - used], 'counts for %r equal the rows' % kind)
            self.assertEqual(sum((c.get('byReason') or {}).values()), len(rs) - used, 'counts for %r: byReason adds up to dropped' % kind)
        # The two skipped rows are dropped with their add-in reason text.
        for sid, reason in E['skipped_reasons'].items():
            rs = [r for r in rows if r.get('nativeId') == sid]
            self.assertTrue(rs and rs[0].get('dropped') and reason in json.dumps(rs[0], ensure_ascii=False), sid + ': dropped with "' + reason + '"')
        # counts for floor slabs has nonPrimaryDesignOption 1 and no row is marked non-primary.
        slab_kind = next((r.get('kind') for r in rows if r.get('nativeId') == E['floor_slab_id'] and not is_piece_row(r)), None)
        self.assertEqual((counts.get(slab_kind) or {}).get('nonPrimaryDesignOption'), E['non_primary_design_option'], 'floor slabs: nonPrimaryDesignOption 1')
        marked = [r.get('nativeId') for r in rows if any(m in json.dumps(r, ensure_ascii=False).lower() for m in ('nonprimary', 'non-primary', 'design option'))]
        self.assertEqual(marked, [], 'no row is marked non-primary (fa3d820, "Use them as is")')

    def test_reading3d_fallback_when_absent(self):
        """reading3d.fallback_when_absent (python part)"""
        v7, m7 = load('native-3d-v7.json')
        P = m7['pins']
        out = snap(v7, m7['selection'])
        self.assertEqual([out['revision'], sha(out)], [P['native_3d_v7_building']['revision'], P['native_3d_v7_building']['sha256']],
                         'native-3d-v7.json building:ph is byte-equal to the pre-amendment pin (' + P['why'] + ')')
        self.assertNotIn('readingReport', canonical(out), 'native-3d-v7.json: no readingReport key')
        _, oe_meta = load('native-open-edge.json')
        _, blk_meta = load('native-open-edge-blocked.json')
        F = blk_meta['followups_pins']
        cases = [('native-capture.json', 'building:ph', F['native_capture_building']),
                 ('native-capture.json', 'building:ph', oe_meta['pins']['native_capture_building']),
                 ('native-open-edge.json', 'building:ph', F['native_open_edge_building']),
                 ('native-open-edge-blocked.json', 'building:ph', P['native_open_edge_blocked_building']),
                 ('native-raised-dining.json', 'building:ph', P['native_raised_dining_building'])]
        for name, sel, pin in cases:
            with self.subTest(name):
                src, _ = load(name)
                self.assertEqual(src.get('captureVersion'), 7, name + ' is a v7 capture')
                o = snap(src, sel)
                self.assertEqual([o['revision'], sha(o)], [pin['revision'], pin['sha256']], name + ' building:ph is byte-equal to its pin')


class Reading3DUntouched(unittest.TestCase):
    """reading3d.untouched (python part): the bridge pins of building.open_edge_untouched and building.followups_bridge_untouched
    hold, and building.public_space_recognised passes unchanged; no pin is retired (the tests themselves are re-run here)."""

    def test_reading3d_untouched(self):
        """reading3d.untouched (python part)"""
        from . import test_open_edges, test_public_space
        suite = unittest.TestSuite([test_open_edges.OpenEdgeGate('test_building_open_edge_untouched'),
                                    test_open_edges.FollowUpsOpenEdgeGate('test_building_followups_bridge_untouched'),
                                    test_public_space.PublicSpaceRecognisedTests('test_building_public_space_recognised')])
        result = unittest.TestResult()
        suite.run(result)
        self.assertEqual([(str(t), e.splitlines()[-1]) for t, e in result.failures + result.errors], [], 'the named python pins hold')
        self.assertEqual(result.testsRun, 3)


if __name__ == '__main__':
    unittest.main()
