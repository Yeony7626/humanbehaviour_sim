import copy
import json
from pathlib import Path
import sys
import unittest

# Explicit project-local test dependencies; production never loads this folder.
test_deps=Path(__file__).resolve().parents[3]/'.playwright-mcp/native-connection/python-deps'
if test_deps.exists(): sys.path.insert(0,str(test_deps))

from .model import BridgeError,build_snapshot,materialize_floor
from .solid_plan import section_shape


def fixture():
    return json.loads((Path(__file__).parent/'fixtures/solid_floor_sections.json').read_text(encoding='utf-8'))


def snapshot(source):
    return build_snapshot(source,source['document']['id'],source['floors'][0]['id'])


def ring(points): return [[a,b] for a,b in zip(points,points[1:]+points[:1])]


class SolidPlanTests(unittest.TestCase):
    def test_actual_sections_produce_five_spaces_and_four_native_doors(self):
        source=fixture(); before=copy.deepcopy(source); result=snapshot(source)
        self.assertEqual(source,before)
        self.assertEqual(len(result['plan']['rooms']),5)
        self.assertEqual(len(result['plan']['doors']),4)
        self.assertEqual(result['plan']['levels'][0]['elevation_m'],7)
        self.assertEqual(result['plan']['levels'][0]['kind'],'typical')
        self.assertEqual(result['plan']['vertical_links'],[])
        self.assertEqual(result['plan']['targets'],[])
        self.assertTrue(all('tag' not in room and 'capacity' not in room for room in result['plan']['rooms']))
        leaves={o['id'] for o in source['floors'][0]['sectionData']['objects'] if o['role']=='door-leaf'}
        self.assertEqual({door['id'] for door in result['plan']['doors']},leaves)

    def test_shared_thresholds_preserve_native_wall_exclusion_and_area(self):
        from shapely.geometry import Polygon,LineString
        from shapely.ops import unary_union
        source=fixture(); result=snapshot(source); plan=result['plan']
        rooms=[Polygon(r['polygon']) for r in plan['rooms']]
        self.assertTrue(all(p.is_valid and not p.interiors for p in rooms))
        self.assertTrue(all(a.intersection(b).area<1e-8 for i,a in enumerate(rooms) for b in rooms[i+1:]))
        walls=unary_union([section_shape(o['segments'],o['id']) for o in source['floors'][0]['sectionData']['objects'] if o['role']=='wall'])
        # All tiny residuals are rounding at source boundaries, never material
        # wall interior. Independent source comparison uses its 10 um tolerance.
        self.assertLess(unary_union(rooms).intersection(walls.buffer(-.00001)).area,1e-9)
        widths=[]
        for door in plan['doors']:
            line=LineString(door['segment']); widths.append(line.length)
            adjacent=[p for p in rooms if p.boundary.intersection(line.buffer(.000001)).length>=line.length-.0001]
            self.assertEqual(len(adjacent),2)
        for actual,expected in zip(sorted(widths),[.8017276,.8017276,1.5562897,1.5562897]): self.assertAlmostEqual(actual,expected,delta=.00003)
        self.assertAlmostEqual(unary_union(rooms).area,477.0404295,delta=.0001)

    def test_same_content_stable_and_translation_preserves_source_identities(self):
        source=fixture(); before=snapshot(source); self.assertEqual(before,snapshot(source))
        for obj in source['floors'][0]['sectionData']['objects']:
            for segment in obj['segments']:
                for point in segment: point[0]+=.2
        after=snapshot(source)
        self.assertNotEqual(before['revision'],after['revision'])
        for key in ('rooms','doors'): self.assertEqual([r['id'] for r in before['plan'][key]],[r['id'] for r in after['plan'][key]])

    def test_metres_and_millimetres_export_same_plan(self):
        source=fixture(); before=snapshot(source)['plan']
        source['document']['unitSystem']='Meters';source['scaleToMetres']=1;source['floors'][0]['elevation']/=1000
        self.assertEqual(before,snapshot(source)['plan'])

    def test_nested_section_rings_preserve_voids(self):
        outer=ring([[0,0],[10,0],[10,10],[0,10]])
        inner=ring([[3,3],[7,3],[7,7],[3,7]])
        shape=section_shape(outer+inner,'ring-solid')
        self.assertEqual(shape.area,84); self.assertEqual(len(shape.interiors),1)
        floor={'id':'floor','name':'Test','elevation':0,'sectionData':{'objects':[{'id':'slab','role':'floor','segments':outer+inner}]}}
        with self.assertRaises(BridgeError) as error:materialize_floor(floor,1)
        self.assertEqual(error.exception.code,'ROOM_HOLES_UNSUPPORTED')

    def test_unpaired_or_moved_door_is_withheld(self):
        for missing in (True,False):
            source=fixture(); objects=source['floors'][0]['sectionData']['objects']
            if missing:
                objects[:]=[o for o in objects if o['role']!='door-frame']
            else:
                door=next(o for o in objects if o['role']=='door-leaf')
                for segment in door['segments']:
                    for p in segment:p[0]+=2
            with self.assertRaises(BridgeError):snapshot(source)


if __name__=='__main__':unittest.main()
