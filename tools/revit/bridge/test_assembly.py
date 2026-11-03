import copy
import unittest
from tools.rhino.bridge.model import BridgeError
from .convert import build_snapshot, build_status
from .test_convert import source


def ground_source():
    s=source();s['levels'][0]['grade']=True
    s['levels'].append({'id':'upper','name':'Block43','elevationM':9,'grade':True})
    room=copy.deepcopy(s['rooms'][0]);room.update(id='upper-room',levelId='upper')
    s['rooms'].append(room)
    return s


class AssemblyTests(unittest.TestCase):
    def test_one_primary_ground_datum_preserves_all_native_grade_identities(self):
        s=ground_source();p=build_snapshot(s,'doc','ground:phase')['plan']
        self.assertEqual([l['kind'] for l in p['levels']],['ground','typical'])
        self.assertTrue(all(l.get('grade') is True for l in p['levels']))
        self.assertEqual([(l['id'],l['elevation_m']) for l in p['levels']],[('level:phase',8),('upper:phase',9)])
        self.assertEqual([l['kind'] for l in p['native_source']['sourceLevelKinds']],['ground','ground'])
        self.assertEqual(build_snapshot(s,'doc','upper:phase')['plan']['levels'][0]['kind'],'ground')

    def test_native_separator_needs_actual_support_and_clear_material(self):
        s=source();s['levels'][0]['grade']=True;s['doors']=[]
        s['rooms'][1]['loops'][0]['points']=[[4,0],[6,0],[6,10],[4,10]]
        for room in s['rooms']:
            room['loops'][0]['segments']=[{'nativeId':'separator','category':'OST_RoomSeparationLines','points':[[4,0],[4,10]]}]
        p=build_snapshot(s,'doc','level:phase')['plan'];self.assertFalse(p['doors'])
        s['groundGeometry']=[{'id':'floor','phaseId':'phase','surfaces':[{'triangles':[[[0,0,8],[6,0,8],[6,10,8]],[[0,0,8],[6,10,8],[0,10,8]]]}]}]
        s['enclosureGeometry']=[{'levelId':'level','phaseId':'phase','floorElevationM':8,'sectionElevationM':9.2,'materials':[],'cutouts':[],'fixtures':[],'annotations':[]}]
        p=build_snapshot(s,'doc','level:phase')['plan'];self.assertEqual(len(p['doors']),1)
        self.assertEqual(p['doors'][0]['kind'],'opening');self.assertEqual(p['doors'][0]['rooms'],['a','b'])
        s['sectionMode']='walking-height'
        for room in s['rooms']:room['sections']=[{'levelId':'level','loops':[{'points':room['loops'][0]['points']}]}]
        for room in s['rooms']:
            room['sections'][0]['loops'][0]['points']=[[x+.000002 if x==4 else x,y] for x,y in room['loops'][0]['points']]
        self.assertEqual(len(build_snapshot(s,'doc','level:phase')['plan']['doors']),1)
        s.pop('sectionMode')
        s['rooms'][1]['loops'][0]['points'][0][0]+=1e-12
        s['rooms'][1]['loops'][0]['points'][3][0]+=1e-12
        self.assertEqual(len(build_snapshot(s,'doc','level:phase')['plan']['doors']),1)
        s['groundGeometry'][0]['phaseId']='other-phase'
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['doors'])
        s['groundGeometry'][0]['phaseId']='phase'
        s['enclosureGeometry'][0]['materials']=[{'category':'OST_CurtainWallPanels','solidSections':[[[[3.9,0],[4.1,0]],[[4.1,0],[4.1,10]],[[4.1,10],[3.9,10]],[[3.9,10],[3.9,0]]]]}]
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['doors'])
        s['enclosureGeometry'][0]['materials']=[]
        s['diagnostics']=[{'code':'GROUND_GEOMETRY_UNSUPPORTED','objectIds':['floor','phase'],'bounds':[[3,0,7],[5,10,9]]}]
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['doors'])

    def test_combined_selection_keeps_individual_floors(self):
        self.assertEqual({r['id'] for r in build_status(ground_source())['floors']},{'level:phase','upper:phase','ground:phase'})

    def test_native_elevations_and_overlapping_xy_remain_distinct(self):
        s=ground_source();out=build_snapshot(s,'doc','ground:phase');p=out['plan']
        self.assertEqual(out['levelId'],'ground:phase')
        self.assertEqual([(l['id'],l['elevation_m']) for l in p['levels']],[('level:phase',8),('upper:phase',9)])
        self.assertEqual({r['id'] for r in p['rooms']},{'a','b','upper-room'})
        self.assertEqual(p['native_source']['groundAssembly'],{'id':'ground:phase','levelIds':['level','upper'],'phaseId':'phase'})
        self.assertFalse(p['vertical_links'])
        self.assertTrue(any(d['code']=='GROUND_CONNECTION_UNRESOLVED' for d in out['diagnostics']))
        self.assertEqual(out,build_snapshot(s,'doc','ground:phase'))

    def test_document_and_phase_guards(self):
        for document,selection in [('other','ground:phase'),('doc','ground:missing')]:
            with self.assertRaises(BridgeError):build_snapshot(ground_source(),document,selection)

    def test_non_grade_level_is_not_silently_added(self):
        s=ground_source();s['levels'][1]['grade']=False
        self.assertNotIn('ground:phase',{r['id'] for r in build_status(s)['floors']})
        with self.assertRaises(BridgeError):build_snapshot(s,'doc','ground:phase')

    def test_known_cross_level_room_is_never_outside_arrival(self):
        s=ground_source();d=s['doors'][0];d.update(levelId='level',hostFunction='Exterior')
        d['relations'][0]['to']='upper-room'
        p=build_snapshot(s,'doc','ground:phase')['plan']
        self.assertFalse(p['entrances']);self.assertFalse(p['doors'])

    def test_global_arrival_shares_are_normalized(self):
        s=ground_source();s['rooms']=[s['rooms'][0],s['rooms'][-1]]
        d=s['doors'][0];d.update(levelId='level',hostFunction='Exterior');d['relations'][0]['to']=None
        other=copy.deepcopy(d);other.update(id='upper-door',levelId='upper');other['relations'][0]['from']='upper-room'
        for point in other['cutout']:point[2]+=1
        s['doors'].append(other)
        p=build_snapshot(s,'doc','ground:phase')['plan']
        self.assertEqual(len(p['entrances']),2);self.assertEqual(sum(e['arrival_share'] for e in p['entrances']),1)
        self.assertTrue(all(e['arrival_share']==.5 for e in p['entrances']))


if __name__=='__main__':unittest.main()
