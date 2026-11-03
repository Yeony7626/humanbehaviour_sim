import unittest
from .convert import build_snapshot
from .test_convert import source


class NativeSurfaceTests(unittest.TestCase):
    def test_structural_slab_below_raised_finish_is_not_a_flat_walk_surface(self):
        s=source();s['levels'][0]['grade']=True;s['rooms'][0]['point']=[2,5]
        s['groundGeometry']=[{'id':name,'category':'OST_Floors','phaseId':'phase','surfaces':[{'triangles':[[[0,0,z],[4,0,z],[4,10,z]],[[0,0,z],[4,10,z],[0,10,z]]]}]} for name,z in [('slab',8),('raised-finish',8.2)]]
        p=build_snapshot(s,'doc','level:phase')['plan'];audit=p['native_source']['walkingSurfaceAudit'][0]
        self.assertEqual(audit['status'],'unverified');self.assertEqual(audit['topElevations_m'],[8,8.2])
        self.assertEqual(p['levels'][0]['elevation_m'],8)
        raised=p['native_source']['raisedSurfaceProvenance'];self.assertEqual(len(raised),1)
        obstacles=[o for o in p['obstacles'] if o['id'] in raised[0]['obstacleIds']]
        self.assertTrue(obstacles);self.assertAlmostEqual(obstacles[0]['height_m'],.2)
        self.assertEqual(raised[0]['nativeId'],'raised-finish')

    def test_room_native_level_does_not_move_to_the_lower_actual_finish(self):
        s=source();s['levels'][0]['grade']=True;s['rooms'][0]['point']=[2,5]
        s['groundGeometry']=[{'id':'lower-finish','category':'OST_Floors','phaseId':'phase','surfaces':[{'triangles':[[[0,0,7],[4,0,7],[4,10,7]],[[0,0,7],[4,10,7],[0,10,7]]]}]}]
        out=build_snapshot(s,'doc','level:phase');p=out['plan']
        self.assertEqual(p['native_source']['walkingSurfaceAudit'][0]['status'],'unverified')
        self.assertEqual(p['levels'][0]['elevation_m'],8);self.assertEqual(p['rooms'][0]['level'],'level:phase')
        self.assertTrue(any(d['code']=='NATIVE_FLOOR_DATUM_MISMATCH' for d in out['diagnostics']))


if __name__=='__main__':unittest.main()
