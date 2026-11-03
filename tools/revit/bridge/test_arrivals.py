import copy
import unittest
from .arrivals import discover_arrivals
from .test_enclosures import rectangle


def fixture(kind='stair'):
    core={'id':'core','level':'floor','label':'Stair S1' if kind=='stair' else 'Elevator E1','polygon':[[0,0],[2,0],[2,4],[0,4]],'sourceUse':{'kind':kind,'label':kind,'evidence':'Native room name'}}
    if kind=='stair': core['tag']='stair'
    plan={'levels':[{'id':'floor','kind':'typical','elevation_m':6}], 'rooms':[core,{'id':'lobby','level':'floor','label':'Lobby','tag':'lobby','polygon':[[2,0],[8,0],[8,4],[2,4]]}],
          'doors':[{'id':'door','rooms':['core','lobby'],'segment':[[2,1],[2,3]]}] if kind=='stair' else [],'obstacles':[]}
    data={'levelId':'level','phaseId':'phase','floorElevationM':6,'sectionElevationM':7.2,
          'materials':[{'id':'floor','category':'OST_Floors','solidSections':[rectangle(0 if kind=='stair' else 2,0,8,4)]}], 'fixtures':[]}
    if kind=='elevator': data['fixtures']=[{'id':'lift-door','family':'Elevator Door-Center','name':'48 x 84','point':[2.05,2],'bounds':[[1.9,1.3,6],[2.2,2.7,8.1]]}]
    source={'levels':[{'id':'lower','elevationM':3},{'id':'level','elevationM':6}],'enclosureGeometry':[data],'diagnostics':[],'doors':[{'id':'door'}]}
    return source,{'id':'level','elevationM':6},{'id':'phase'},plan


class ArrivalTests(unittest.TestCase):
    def test_ground_lift_shaft_is_identified_without_inventing_an_extra_arrival(self):
        source,level,phase,plan=fixture('elevator');plan['levels'][0]['kind']='ground'
        result=discover_arrivals(source,level,phase,plan)
        self.assertEqual(result['shafts'],['core']);self.assertEqual(result['links'],[])

    def test_stair_arrival_is_on_supported_core_landing_to_preserve_door_crossing(self):
        source,level,phase,plan=fixture(); result=discover_arrivals(source,level,phase,plan)
        self.assertEqual(len(result['links']),1)
        link=result['links'][0]
        self.assertEqual(link['type'],'stair'); self.assertEqual(link['stops'][0]['room'],'core')
        self.assertLess(link['stops'][0]['point'][0],2)
        self.assertEqual(link['stair']['rise_m'],3)
        self.assertIn('door',result['provenance'][0]['sourceObjectIds'])
        self.assertTrue(result['provenance'][0]['assumptions'])

    def test_native_lift_door_and_floor_void_identify_shaft_and_lobby_arrival(self):
        source,level,phase,plan=fixture('elevator'); result=discover_arrivals(source,level,phase,plan)
        self.assertEqual(len(result['links']),1)
        self.assertEqual(result['links'][0]['type'],'elevator')
        self.assertEqual(result['links'][0]['stops'][0]['room'],'lobby')
        self.assertEqual(result['shafts'],['core'])
        self.assertIn('lift-door',result['provenance'][0]['sourceObjectIds'])

    def test_missing_floor_support_never_creates_arrival(self):
        source,level,phase,plan=fixture(); source['enclosureGeometry'][0]['materials']=[]
        self.assertFalse(discover_arrivals(source,level,phase,plan)['links'])

    def test_unknown_structure_at_landing_withholds_arrival(self):
        source,level,phase,plan=fixture()
        source['diagnostics']=[{'code':'ENCLOSURE_MATERIAL_UNSUPPORTED','bounds':[[0,0,6],[2,4,9]]}]
        self.assertFalse(discover_arrivals(source,level,phase,plan)['links'])

    def test_segment_obstacle_cannot_cross_automatic_landing(self):
        source,level,phase,plan=fixture()
        plan['obstacles']=[{'id':'barrier','segment':[[1.5,1],[1.5,3]],'walk':'blocks'}]
        self.assertFalse(discover_arrivals(source,level,phase,plan)['links'])

    def test_arrival_cannot_jump_over_material_between_door_and_landing(self):
        source,level,phase,plan=fixture()
        source['enclosureGeometry'][0]['materials'].append({'id':'intervening','category':'OST_Walls','solidSections':[rectangle(1.7,0,1.8,4)]})
        self.assertFalse(discover_arrivals(source,level,phase,plan)['links'])

    def test_furniture_name_or_unqualified_lift_room_cannot_invent_lift_arrival(self):
        source,level,phase,plan=fixture('elevator'); source['enclosureGeometry'][0]['fixtures'][0]['family']='Lift desk'
        self.assertFalse(discover_arrivals(source,level,phase,plan)['links'])

    def test_fixture_ending_at_floor_is_not_this_storeys_lift_door(self):
        source,level,phase,plan=fixture('elevator'); source['enclosureGeometry'][0]['fixtures'][0]['bounds']=[[1.9,1.3,3],[2.2,2.7,6]]
        self.assertFalse(discover_arrivals(source,level,phase,plan)['links'])

    def test_lift_room_with_floor_support_is_not_silently_turned_into_shaft(self):
        source,level,phase,plan=fixture('elevator'); source['enclosureGeometry'][0]['materials'][0]['solidSections']=[rectangle(0,0,8,4)]
        self.assertFalse(discover_arrivals(source,level,phase,plan)['shafts'])

    def test_source_order_does_not_change_arrival_ids_or_locations(self):
        source,level,phase,plan=fixture(); expected=discover_arrivals(source,level,phase,plan)
        other=copy.deepcopy(plan); other['rooms'].reverse()
        self.assertEqual(discover_arrivals(source,level,phase,other),expected)

    def test_two_distinct_stair_doors_require_review_instead_of_arbitrary_choice(self):
        source,level,phase,plan=fixture(); plan['doors'].append({'id':'second','rooms':['core','lobby'],'segment':[[2,.4],[2,.8]]})
        self.assertFalse(discover_arrivals(source,level,phase,plan)['links'])

    def test_grade_entry_requires_verified_exterior_door_not_null_room_guess(self):
        source,level,phase,plan=fixture(); plan['levels'][0]['kind']='ground'; plan['doors']=[{'id':'door','rooms':['outside','lobby'],'segment':[[8,1],[8,3]]}]
        self.assertFalse(discover_arrivals(source,level,phase,plan)['entrances'])
        source['doors'][0]['hostFunction']='Exterior'
        result=discover_arrivals(source,level,phase,plan)
        self.assertEqual(result['entrances'][0]['door'],'door'); self.assertEqual(result['entrances'][0]['kind'],'street')

if __name__=='__main__': unittest.main()
