import copy
import unittest
from shapely.geometry import Polygon, LineString
from tools.rhino.bridge.model import BridgeError
from .convert import build_status, build_snapshot


def source():
    return {
        'document': {'id': 'doc', 'name': 'Office.rvt', 'unitSystem': 'Metres'}, 'applicationVersion': '2026.5',
        'levels': [{'id': 'level', 'name': 'L3', 'elevationM': 8}], 'phases': [{'id': 'phase', 'name': 'New Construction'}],
        'rooms': [
            {'id': 'a', 'number': '301', 'name': 'Office', 'phaseId': 'phase', 'levelId': 'level', 'areaM2': 40,
             'loops': [{'points': [[0,0],[4,0],[4,10],[0,10]]}]},
            {'id': 'b', 'number': '302', 'name': 'Corridor', 'phaseId': 'phase', 'levelId': 'level', 'areaM2': 18,
             'loops': [{'points': [[4.2,0],[6,0],[6,10],[4.2,10]]}]},
        ],
        'doors': [{'id': 'door', 'point': [4.1,5], 'widthM': 1, 'hostWidthM': .2, 'hostCurveType':'Line', 'tangent': [0,1],
                   'cutout': [[4.1,4.45,8],[4.1,5.55,8],[4.1,5.55,10.1],[4.1,4.45,10.1]],
                   'relations': [{'phaseId': 'phase', 'from': 'a', 'to': 'b'}]}], 'furnishings': [],
    }


class ConvertTests(unittest.TestCase):
    def test_raised_source_door_requires_scoped_owner_correction(self):
        s=source()
        for point in s['doors'][0]['cutout']: point[2]+=.254
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['doors'])
        s['enclosureHints']={'doorCorrections':{'door':{'condition':'level-door','evidence':'Owner confirms source offset error; ordinary door.'}}}
        out=build_snapshot(s,'doc','level:phase')
        self.assertEqual(len(out['plan']['doors']),1)
        evidence=out['plan']['native_source']['doorProvenance'][0]
        self.assertAlmostEqual(evidence['sourceSillOffsetM'],.254)
        self.assertIn('Owner',evidence['correctionEvidence'])

    def test_owner_correction_is_idempotent_when_fresh_model_door_is_already_at_floor(self):
        s=source();s['enclosureHints']={'doorCorrections':{'door':{'condition':'level-door','evidence':'Owner confirms ordinary door.'}}}
        door=build_snapshot(s,'doc','level:phase')['plan']['doors'][0]
        self.assertIn('already at floor level',door['reviewNote'])
        self.assertNotIn('+0 mm',door['reviewNote'])

    def test_upper_section_of_lower_level_unit_does_not_generate_another_household(self):
        s=source();room=s['rooms'][1];room.update({'name':'Two Story Studio Unit 204','number':'204','levelId':'lower','sections':[{'levelId':'level','loops':room['loops']}]})
        s['referenceLevels']=[*s['levels'],{'id':'lower','name':'L2','elevationM':5}]
        out=build_snapshot(s,'doc','level:phase');unit=next(r for r in out['plan']['rooms'] if r['id']=='b')
        self.assertEqual(unit['tag'],'other');self.assertEqual(unit['capacity'],0)
        self.assertEqual(unit['reviewRole'],'upper-unit-volume')
        self.assertIn('L2',unit['sourceUse']['label'])

    def test_explicit_grade_and_exterior_host_prefill_street_entry(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        s['doors'][0]['hostFunction']='Exterior';s['doors'][0]['relations'][0].update({'from':'a','to':None})
        snapshot=build_snapshot(s,'doc','level:phase');p=snapshot['plan']
        self.assertEqual(p['levels'][0]['kind'],'ground')
        self.assertEqual(p['doors'][0]['rooms'],['a','outside'])
        self.assertEqual(p['entrances'][0]['kind'],'street')
        self.assertEqual(p['vertical_links'],[])

    def test_null_room_door_does_not_become_outside_without_exterior_evidence(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        s['doors'][0]['relations'][0].update({'from':'a','to':None})
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertFalse(p['entrances']);self.assertFalse(p['doors'])

    def test_known_room_door_patch_cannot_cross_unreadable_structural_bounds(self):
        s=source(); s['diagnostics']=[{'code':'ENCLOSURE_MATERIAL_UNSUPPORTED','bounds':[[4.01,4.6,8],[4.19,5.4,11]]}]
        snapshot=build_snapshot(s,'doc','level:phase')
        self.assertFalse(snapshot['plan']['doors'])
        self.assertTrue(any(d['code']=='UNVERIFIED_DOOR_APERTURE' for d in snapshot['diagnostics']))

    def test_phase_and_level_selection_retains_actual_names_and_no_programme(self):
        s = source()
        status = build_status(s)
        self.assertEqual(status['application'], 'Revit')
        self.assertEqual(len(status['floors']), 1)
        plan = build_snapshot(s, 'doc', status['floors'][0]['id'])['plan']
        self.assertEqual(plan['rooms'][0]['label'], '301 · Office')
        self.assertNotIn('tag', plan['rooms'][0])
        self.assertEqual(plan['entrances'], [])
        self.assertNotIn('source', plan)

    def test_only_actual_aperture_bridges_finish_face_wall_gap(self):
        s = source(); before = copy.deepcopy(s)
        snap = build_snapshot(s, 'doc', 'level:phase')
        rooms = [Polygon(r['polygon']) for r in snap['plan']['rooms']]
        door = snap['plan']['doors'][0]
        self.assertEqual(door['id'], 'door')
        self.assertEqual(set(door['rooms']), {'a','b'})
        self.assertAlmostEqual(LineString(door['segment']).length, 1)
        self.assertAlmostEqual(rooms[0].intersection(rooms[1]).area, 0)
        self.assertAlmostEqual(rooms[0].boundary.intersection(rooms[1].boundary).length, 1)
        self.assertAlmostEqual(sum(p.area for p in rooms), 58.2)
        self.assertEqual(s, before)
        self.assertTrue(any(d['code'] == 'NOMINAL_DOOR_WIDTH' for d in snap['diagnostics']))

    def test_missing_cutout_withholds_connection_and_reports_it(self):
        s = source(); s['doors'][0]['cutout'] = None
        snap = build_snapshot(s, 'doc', 'level:phase')
        self.assertEqual(snap['plan']['doors'], [])
        self.assertTrue(any(d['code'] == 'UNVERIFIED_DOOR_APERTURE' for d in snap['diagnostics']))

    def test_null_room_is_not_invented_as_arrival(self):
        s = source(); s['doors'][0]['relations'][0]['to'] = None
        snap = build_snapshot(s, 'doc', 'level:phase')
        self.assertFalse(snap['plan']['doors'])
        self.assertFalse(snap['plan']['entrances'])

    def test_room_void_retains_blocking_geometry(self):
        s = source(); s['rooms'][0]['loops'].append({'points': [[1,1],[2,1],[2,2],[1,2]]})
        snap = build_snapshot(s, 'doc', 'level:phase')
        self.assertEqual(len(snap['plan']['obstacles']), 1)
        self.assertAlmostEqual(Polygon(snap['plan']['obstacles'][0]['polygon']).area, 1)

    def test_wrong_document_and_unknown_phase_fail(self):
        for doc, floor in [('other','level:phase'), ('doc','level:other')]:
            with self.assertRaises(BridgeError): build_snapshot(source(), doc, floor)

    def test_native_revision_changes_only_with_content(self):
        s = source(); a = build_snapshot(s, 'doc', 'level:phase')
        s['capturedAt'] = 'later'; s['requestId'] = 'other'
        self.assertEqual(a['revision'], build_snapshot(s, 'doc', 'level:phase')['revision'])
        s['rooms'][0]['name'] = 'Changed'
        self.assertNotEqual(a['revision'], build_snapshot(s, 'doc', 'level:phase')['revision'])

    def test_multistorey_room_uses_native_section_at_selected_level(self):
        s = source(); room = s['rooms'][1]
        room['levelId'] = 'lower'
        room['sections'] = [{'levelId':'level', 'loops':room['loops']}]
        snapshot = build_snapshot(s, 'doc', 'level:phase')
        self.assertEqual(len(snapshot['plan']['rooms']), 2)
        self.assertEqual(len(snapshot['plan']['doors']), 1)

    def test_curved_or_slanted_cutout_is_withheld(self):
        for curved in (True,False):
            s = source()
            if curved: s['doors'][0]['hostCurveType'] = 'Arc'
            else: s['doors'][0]['cutout'][2][0] += .2
            self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['doors'])

    def test_nested_room_is_not_blocked_by_an_outer_room_void(self):
        s = source(); s['rooms'][0]['loops'].append({'points':[[1,1],[2,1],[2,2],[1,2]]})
        s['rooms'].append({**s['rooms'][1], 'id':'c', 'name':'Store','loops':[{'points':[[1.1,1.1],[1.9,1.1],[1.9,1.9],[1.1,1.9]]}]})
        snap = build_snapshot(s,'doc','level:phase')
        self.assertNotIn('a',[r['id'] for r in snap['plan']['rooms']])
        self.assertIn('c',[r['id'] for r in snap['plan']['rooms']])
        self.assertTrue(any(d['code']=='NESTED_ROOM_UNSUPPORTED' for d in snap['diagnostics']))

    def test_production_capture_never_substitutes_base_outline_for_missing_section(self):
        s = source(); s['sectionMode'] = 'walking-height'
        self.assertFalse(build_status(s)['ready'])
        for room in s['rooms']: room['sections'] = [{'levelId':'level','loops':room['loops']}]
        self.assertEqual(len(build_snapshot(s,'doc','level:phase')['plan']['rooms']),2)

    def test_dangling_section_linework_is_withheld_with_a_diagnostic(self):
        s = source(); s['sectionMode']='walking-height'
        for room in s['rooms']:
            points=room['loops'][0]['points']
            room['sections']=[{'levelId':'level','segments':[[a,b] for a,b in zip(points,points[1:]+points[:1])]}]
        s['rooms'][0]['sections'][0]['segments'].append([[1,1],[2,1]])
        snap=build_snapshot(s,'doc','level:phase')
        self.assertNotIn('a',[r['id'] for r in snap['plan']['rooms']])
        self.assertTrue(any(d['code']=='UNSUPPORTED_ROOM' for d in snap['diagnostics']))

    def test_runtime_document_identity_guards_sync_without_changing_plan_hash(self):
        s=source(); s['persistentProjectId']='project'; s['document']['id']='project:open-1'
        a=build_snapshot(s,'project:open-1','level:phase')
        s['document']['id']='project:open-2'
        with self.assertRaises(BridgeError): build_snapshot(s,'project:open-1','level:phase')
        b=build_snapshot(s,'project:open-2','level:phase')
        self.assertEqual(a['revision'],b['revision'])

if __name__ == '__main__': unittest.main()
