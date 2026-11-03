"""Geometry contracts for explicitly selected native architectural floors."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest

test_deps=Path(__file__).resolve().parents[3]/'.playwright-mcp/native-connection/python-deps'
if test_deps.exists(): sys.path.insert(0,str(test_deps))

from .model import BridgeError, canonical, materialize_floor
from .test_solid_plan import fixture, snapshot, ring


def rectangle(x0,y0,x1,y1): return ring([[x0,y0],[x1,y0],[x1,y1],[x0,y1]])


def explicit_floor():
    objects=[
        {'id':'slab','role':'floor','segments':rectangle(0,0,10,8)},
        {'id':'wall-bottom','role':'wall','segments':rectangle(4.9,0,5.1,3)},
        {'id':'wall-top','role':'wall','segments':rectangle(4.9,5,5.1,8)},
        {'id':'frame','role':'door-frame','segments':rectangle(4.95,3,5.05,3.04)+rectangle(4.95,4.96,5.05,5)},
        {'id':'leaf-closed','role':'door-leaf','segments':rectangle(4.965,4,5.035,4.96)},
        {'id':'leaf-open','role':'door-leaf','segments':rectangle(4.005,3.04,4.965,3.11)},
    ]
    return {'id':'level','name':'Selected floor','elevation':8,'userText':{'kind':'typical'},
            'sectionData':{'toleranceM':.000001,'objects':objects,
            'doorAssemblies':[{'id':'assembly','frameIds':['frame'],'leafIds':['leaf-closed','leaf-open']}]}}


class ProfilePlanTests(unittest.TestCase):
    def test_actual_level3_preserves_material_voids_and_single_native_double_door(self):
        from shapely.geometry import Polygon,LineString
        from shapely.ops import unary_union
        from .solid_plan import section_shape
        source=json.loads((Path(__file__).parent/'fixtures/final_model_level3_sections.json').read_text(encoding='utf-8'))
        before=copy.deepcopy(source);result=snapshot(source);self.assertEqual(source,before)
        self.assertEqual(len(result['plan']['rooms']),5);self.assertEqual(len(result['plan']['doors']),1)
        self.assertEqual(result['plan']['vertical_links'],[]);self.assertEqual(result['plan']['entrances'],[])
        floor=source['floors'][0];materialized=materialize_floor(floor,source['scaleToMetres'])
        self.assertEqual(materialized['sectionMetrics']['openSurfaceCount'],41)
        self.assertEqual(materialized['sectionMetrics']['guideCount'],82)
        rooms=[Polygon(r['polygon']) for r in result['plan']['rooms']];union=unary_union(rooms)
        self.assertTrue(all(p.is_valid and not p.interiors for p in rooms))
        self.assertAlmostEqual(union.area,438.0831509967966,delta=.000001)
        solids=[{**o,'shape':section_shape(o['segments'],o['id'])} for o in floor['sectionData']['objects'] if o['isSolid']]
        slab=unary_union([o['shape'] for o in solids if o['role']=='floor'])
        blocked=unary_union([o['shape'] for o in solids if o['role'] in ('wall','window','door-frame')])
        self.assertLess(union.difference(slab.buffer(.000001)).area,1e-9)
        self.assertLess(union.intersection(blocked.buffer(-.000001)).area,1e-9)
        self.assertAlmostEqual(LineString(result['plan']['doors'][0]['segment']).length,1.92,places=6)
        self.assertEqual(result['plan']['doors'][0]['id'],'363ae2ad-149c-440f-9c18-ed8be290c3ee')
        self.assertEqual(sum(d['code']=='UNCONNECTED_NATIVE_SPACE' for d in result['diagnostics']),3)

    def test_open_double_leaf_yields_one_frame_threshold_and_no_leaf_obstacle(self):
        from shapely.geometry import Polygon,LineString
        from shapely.ops import unary_union
        floor=explicit_floor();before=copy.deepcopy(floor)
        result=materialize_floor(floor,1)
        self.assertEqual(floor,before)
        self.assertEqual(len(result['layers']['Rooms']),2)
        self.assertEqual(len(result['layers']['Doors']),1)
        door=result['layers']['Doors'][0]
        self.assertEqual(door['id'],'assembly')
        self.assertAlmostEqual(LineString([p[:2] for p in door['line']]).length,1.92,places=6)
        rooms=[Polygon([p[:2] for p in room['polygon']]) for room in result['layers']['Rooms']]
        self.assertTrue(all(not p.interiors for p in rooms))
        self.assertAlmostEqual(unary_union(rooms).area,78.792,places=6)
        self.assertTrue(all(p.boundary.intersection(LineString([p[:2] for p in door['line']])).length>1.919 for p in rooms))

    def test_open_sheet_outside_or_covered_is_reported_but_new_barrier_blocks(self):
        floor=explicit_floor()
        floor['sectionData']['objects'].extend([
            {'id':'covered-sheet','role':'window','isSolid':False,'segments':[[[5,0],[5,2]]]},
            {'id':'outside-sheet','role':'window','isSolid':False,'segments':[[[12,0],[12,8]]]},
        ])
        result=materialize_floor(floor,1)
        notices=[d for d in result['diagnostics'] if d['code']=='OPEN_SURFACE_ACCOUNTED_FOR']
        self.assertEqual(len(notices),1)
        self.assertEqual(notices[0]['objectIds'],['covered-sheet','outside-sheet'])
        floor['sectionData']['objects'].append({'id':'new-barrier','role':'window','isSolid':False,'segments':[[[2,0],[2,8]]]})
        with self.assertRaises(BridgeError) as caught:materialize_floor(floor,1)
        self.assertEqual(caught.exception.code,'OPEN_SURFACE_BARRIER_UNSUPPORTED')
        self.assertIn('new-barrier',caught.exception.details)

    def test_leaf_rotation_does_not_rotate_the_threshold_or_change_room_area(self):
        floor=explicit_floor();opened=materialize_floor(floor,1)
        next(o for o in floor['sectionData']['objects'] if o['id']=='leaf-open')['segments']=rectangle(4.965,3.04,5.035,4)
        closed=materialize_floor(floor,1)
        self.assertEqual(opened['layers'],closed['layers'])
        self.assertEqual(opened['sectionMetrics'],closed['sectionMetrics'])

    def test_native_guide_points_and_lines_require_outside_or_solid_coverage(self):
        floor=explicit_floor();floor['sectionData']['guides']=[
            {'id':'window-guide','points':[[5,1],[12,0]],'segments':[[[5,0],[5,2]]]},
        ]
        result=materialize_floor(floor,1)
        self.assertTrue(any(d['code']=='NATIVE_GUIDE_ACCOUNTED_FOR' and d['objectIds']==['window-guide'] for d in result['diagnostics']))
        for crossing in ({'points':[[2,3]],'segments':[]},{'points':[],'segments':[[[2,0],[2,8]]]}):
            with self.subTest(crossing=crossing):
                floor['sectionData']['guides']=[{'id':'uncovered-guide',**crossing}]
                with self.assertRaises(BridgeError) as caught:materialize_floor(floor,1)
                self.assertEqual(caught.exception.code,'NATIVE_GUIDE_BARRIER_UNSUPPORTED')

    def test_translation_preserves_explicit_door_and_derived_room_identities(self):
        floor=explicit_floor();before=materialize_floor(floor,1)
        for obj in floor['sectionData']['objects']:
            for segment in obj['segments']:
                for point in segment:point[0]+=.2
        after=materialize_floor(floor,1)
        for key in ('Rooms','Doors'):
            self.assertEqual([o['id'] for o in before['layers'][key]],[o['id'] for o in after['layers'][key]])
            self.assertNotEqual(before['layers'][key],after['layers'][key])

    def test_frame_not_bracketed_by_real_wall_cannot_become_a_door(self):
        floor=explicit_floor()
        floor['sectionData']['objects']=[o for o in floor['sectionData']['objects'] if o['id']!='wall-top']
        with self.assertRaises(BridgeError) as caught:materialize_floor(floor,1)
        self.assertEqual(caught.exception.code,'DOOR_APERTURE_UNVERIFIED')

    def test_unassigned_crossing_leaf_blocks_instead_of_disappearing(self):
        floor=explicit_floor()
        floor['sectionData']['objects'].append({'id':'extra-leaf','role':'door-leaf','segments':rectangle(1,1,2,1.05)})
        with self.assertRaises(BridgeError) as caught:materialize_floor(floor,1)
        self.assertEqual(caught.exception.code,'DOOR_ASSEMBLY_INCOMPLETE')

    def test_original_branch_snapshot_bytes_unchanged(self):
        self.assertEqual(hashlib.sha256(canonical(snapshot(fixture())).encode()).hexdigest(),
                         'ce7df0c8e34cf2986219d07b9bbe2b9628a62d594099e21a590ea1d75e408a15')


if __name__=='__main__':unittest.main()
