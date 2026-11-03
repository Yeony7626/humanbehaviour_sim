import copy
import unittest
from .convert import build_snapshot
from .test_convert import source


def furnished_source():
    s=source();s['levels'][0]['grade']=True
    s['groundGeometry']=[{'id':'floor','phaseId':'phase','surfaces':[{'triangles':[[[0,0,8],[6,0,8],[6,10,8]],[[0,0,8],[6,10,8],[0,10,8]]]}]}]
    s['enclosureGeometry']=[{'levelId':'level','phaseId':'phase','floorElevationM':8,'sectionElevationM':9.2,'materials':[],'cutouts':[],'fixtures':[],'annotations':[]}]
    s['furnishings']=[{'id':'chair','category':'OST_Furniture','family':'Chair-Breuer','name':'Chair-Breuer','levelId':'level','phaseId':'phase','point':[1.5,1.5],'zM':8,'facing':[1,0],
        'solidTriangles':[[[1,1,8.1],[2,1,8.1],[2,2,8.8]],[[1,1,8.1],[2,2,8.8],[1,2,8.8]]]}]
    return s


class FurnishingsTests(unittest.TestCase):
    def test_shared_native_mesh_uses_each_instance_transform(self):
        s=furnished_source();f=s['furnishings'][0];triangles=f.pop('solidTriangles')
        s['furnitureMeshes']=[{'id':'mesh','triangles':[[[x-1,y-1,z-8] for x,y,z in t] for t in triangles]}]
        f.update(solidMeshId='mesh',solidTransform=[[1,0,0,1],[0,1,0,1],[0,0,1,8]])
        p=build_snapshot(s,'doc','level:phase')['plan'];o=next(o for o in p['obstacles'] if o['id']=='chair')
        self.assertEqual({tuple(pt) for pt in o['polygon']},{(1,1),(2,1),(2,2),(1,2)})
        self.assertEqual(p['targets'][0]['id'],'revit-approach-chair')

    def test_actual_projected_hole_is_preserved_without_filling(self):
        from shapely.geometry import Polygon,Point
        from shapely.ops import unary_union
        s=furnished_source();f=s['furnishings'][0]
        f['solidTriangles']=[]
        for a,b,c,d in [([1,1],[2,1],[2,1.2],[1,1.2]),([1,1.8],[2,1.8],[2,2],[1,2]),([1,1.2],[1.2,1.2],[1.2,1.8],[1,1.8]),([1.8,1.2],[2,1.2],[2,1.8],[1.8,1.8])]:
            f['solidTriangles'] += [[[x,y,8.8] for x,y in [a,b,c]],[[x,y,8.8] for x,y in [a,c,d]]]
        p=build_snapshot(s,'doc','level:phase')['plan'];shapes=[Polygon(o['polygon']) for o in p['obstacles'] if o['id'].startswith('chair')]
        self.assertTrue(shapes);self.assertFalse(unary_union(shapes).covers(Point(1.5,1.5)))
        self.assertAlmostEqual(unary_union(shapes).area,.64)
        self.assertEqual(len(p['targets']),1)

    def test_native_silhouette_blocks_and_seat_approach_preserves_source_anchor(self):
        p=build_snapshot(furnished_source(),'doc','level:phase')['plan']
        obstacle=next(o for o in p['obstacles'] if o['id']=='chair')
        self.assertEqual(obstacle['walk'],'blocks');self.assertAlmostEqual(obstacle['height_m'],.8)
        self.assertEqual({tuple(pt) for pt in obstacle['polygon']},{(1,1),(2,1),(2,2),(1,2)})
        target=next(t for t in p['targets'] if t['id']=='revit-approach-chair')
        self.assertEqual(target['type'],'seat');self.assertGreater(target['point'][0],2)
        proof=p['native_source']['furnishingProvenance'][0]
        self.assertEqual(proof['sourceAnchor'],[1.5,1.5]);self.assertTrue(proof['requiresReview'])
        self.assertEqual(proof['targetId'],target['id']);self.assertEqual(proof['geometrySource'],'Native instance solid triangles')

    def test_missing_solids_never_use_point_or_bounding_box_as_footprint(self):
        s=furnished_source();f=s['furnishings'][0];del f['solidTriangles'];f['bounds']=[[1,1,8],[2,2,9]]
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertFalse(p['targets']);self.assertFalse(any(o['id']=='chair' for o in p['obstacles']))

    def test_unknown_family_does_not_create_seat_from_instance_name(self):
        s=furnished_source();s['furnishings'][0].update(family='Unclassified equipment',name='Chair')
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertFalse(p['targets']);self.assertTrue(any(o['id']=='chair' for o in p['obstacles']))

    def test_duplicate_native_rows_are_deduplicated_and_other_phase_ignored(self):
        s=furnished_source();s['furnishings'].append(copy.deepcopy(s['furnishings'][0]))
        foreign=copy.deepcopy(s['furnishings'][0]);foreign.update(id='foreign',phaseId='old');s['furnishings'].append(foreign)
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertEqual([o['id'] for o in p['obstacles'] if o['id']=='chair'],['chair'])
        self.assertEqual(len(p['native_source']['furnishingProvenance']),1)

    def test_native_floor_support_is_required_for_inferred_approach(self):
        s=furnished_source();s['groundGeometry']=[]
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertFalse(p['targets']);self.assertTrue(any(o['id']=='chair' for o in p['obstacles']))

    def test_unknown_structural_clearance_withholds_approach_but_keeps_actual_shape(self):
        s=furnished_source();s['enclosureGeometry']=[]
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertFalse(p['targets']);self.assertTrue(any(o['id']=='chair' for o in p['obstacles']))

    def test_conflicting_duplicate_native_identity_stops_conversion(self):
        from tools.rhino.bridge.model import BridgeError
        s=furnished_source();other=copy.deepcopy(s['furnishings'][0]);other['point']=[3,3];s['furnishings'].append(other)
        with self.assertRaises(BridgeError):build_snapshot(s,'doc','level:phase')


if __name__=='__main__':unittest.main()
