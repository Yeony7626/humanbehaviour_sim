import copy
import unittest
from .convert import build_snapshot
from .test_convert import source
from .programme import programme_from_room
from .provider import select_source


class GroundConnectionsTests(unittest.TestCase):
    def test_named_outdoor_areas_allow_public_walking_without_inventing_seating(self):
        for name,number in [('Pocket Park 104','104'),('Outdoor Covered Dining 103','103')]:
            p=programme_from_room({'name':name,'number':number})
            self.assertEqual(p['access'],'public');self.assertEqual(p['capacity'],0);self.assertEqual(p['sourceUse']['kind'],'outdoor')
    def test_small_modeled_sill_over_supported_floors_remains_a_step_not_a_level_door(self):
        s=source();s['levels'][0]['grade']=True;d=s['doors'][0]
        for point in d['cutout']:point[2]+=.0762
        d['floorContacts']=[{'point':[3.6,5],'topM':8},{'point':[4.6,5],'topM':8.0168}]
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertEqual(p['doors'][0]['kind'],'steps');self.assertAlmostEqual(p['doors'][0]['rise_m'],.0762)
        self.assertIn('threshold',p['doors'][0]['reviewNote'])
    def test_ground_connection_lists_only_explicitly_configured_grade_levels(self):
        s=source();s['levels'][0]['grade']=True;s['levels'].append({'id':'upper','name':'L3','elevationM':12})
        self.assertEqual([l['id'] for l in select_source(s,ground_only=True)['levels']],['level'])
    def test_door_on_another_ground_elevation_does_not_get_projected_up_into_shop(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        d=s['doors'][0];d['levelId']='lower-block';d['hostFunction']='Exterior';d['relations'][0]['to']=None
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['entrances'])
    def test_native_curtain_family_proposal_stays_distinct_from_measured_cutout(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        d=s['doors'][0];d.update({'hostFunction':'Exterior','point':None,'cutout':None,'nominalPanelOpening':{'panelId':'door','hostId':'host','points':[[4.1,4.4,8],[4.1,5.6,8],[4.1,5.6,10.2],[4.1,4.4,10.2]]},'hostId':'host'})
        d['relations'][0]['to']=None
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertEqual(len(p['entrances']),1);self.assertIn('proposal',p['doors'][0]['reviewNote'].lower())
        self.assertIn('family',p['native_source']['doorProvenance'][0]['apertureSource'])
    def test_native_floor_contacts_preserve_small_raised_door_as_steps(self):
        s=source();s['levels'][0]['grade']=True;d=s['doors'][0]
        for point in d['cutout']:point[2]+=.0762
        d['floorContacts']=[{'point':[3.6,5],'topM':8},{'point':[4.6,5],'topM':8.0762}]
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertEqual(p['doors'][0]['kind'],'steps');self.assertAlmostEqual(p['doors'][0]['rise_m'],.0762)
        self.assertIn('floorContacts',p['native_source']['doorProvenance'][0])

    def test_floor_contacts_cannot_excuse_a_model_offset_with_no_actual_step(self):
        s=source();s['levels'][0]['grade']=True;d=s['doors'][0]
        for point in d['cutout']:point[2]+=.254
        d['floorContacts']=[{'point':[3.6,5],'topM':8},{'point':[4.6,5],'topM':8}]
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['doors'])
    def test_public_cafe_name_is_distinct_from_staff_kitchen(self):
        cafe=programme_from_room({'name':'Café 101','number':'101'})
        self.assertEqual(cafe['sourceUse']['kind'],'public-cafe');self.assertEqual(cafe['access'],'public')
        self.assertEqual(programme_from_room({'name':'Café Kitchen 102','number':'102'})['sourceUse']['kind'],'cafe-kitchen')
    def test_micrometre_boundary_roundoff_does_not_hide_exterior_door(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        s['rooms'][0]['loops'][0]['points'][2][0]+=1e-9
        s['doors'][0]['hostFunction']='Exterior';s['doors'][0]['relations'][0]['to']=None
        self.assertEqual(len(build_snapshot(s,'doc','level:phase')['plan']['entrances']),1)

    def test_ground_room_volume_from_different_elevation_is_not_flattened(self):
        s=source();s['sectionMode']='walking-height';s['levels'][0]['grade']=True
        for room in s['rooms']: room['sections']=[{'levelId':'level','loops':room['loops']}]
        s['rooms'][1]['levelId']='other-ground'
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertEqual([r['id'] for r in p['rooms']],['a'])

    def test_curtain_cell_nominal_opening_recovers_native_door_without_locationpoint(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        d=s['doors'][0];d.update({'hostFunction':'Exterior','point':None,'cutout':None,'curtainCell':{'panelId':'door','hostId':'host','points':[[4.1,4.4,8],[4.1,5.6,8],[4.1,5.6,10.2],[4.1,4.4,10.2]]},'hostId':'host'})
        d['relations'][0]['to']=None
        p=build_snapshot(s,'doc','level:phase')['plan']
        self.assertEqual(len(p['entrances']),1)
        self.assertAlmostEqual(sum((p['doors'][0]['segment'][0][i]-p['doors'][0]['segment'][1][i])**2 for i in (0,1))**.5,1)
        self.assertIn('curtain',p['native_source']['doorProvenance'][0]['apertureSource'].lower())

    def test_mismatched_curtain_panel_identity_never_creates_entry(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        d=s['doors'][0];d.update({'hostFunction':'Exterior','point':None,'cutout':None,'curtainCell':{'panelId':'different','hostId':'host','points':[[4.1,4.4,8],[4.1,5.6,8],[4.1,5.6,10.2],[4.1,4.4,10.2]]},'hostId':'host'})
        d['relations'][0]['to']=None
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['entrances'])

    def test_raised_curtain_cell_is_not_silently_lowered(self):
        s=source();s['levels'][0]['grade']=True;s['rooms']=s['rooms'][:1]
        d=s['doors'][0];d.update({'hostFunction':'Exterior','point':None,'cutout':None,'curtainCell':{'panelId':'door','hostId':'host','points':[[4.1,4.4,8.3],[4.1,5.6,8.3],[4.1,5.6,10.2],[4.1,4.4,10.2]]},'hostId':'host'})
        d['relations'][0]['to']=None
        self.assertFalse(build_snapshot(s,'doc','level:phase')['plan']['entrances'])

if __name__=='__main__':unittest.main()
