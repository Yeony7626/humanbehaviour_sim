import unittest
from shapely.geometry import Polygon
from .enclosures import detect_enclosures,cutout_closure


def rectangle(x0,y0,x1,y1):
    p=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]
    return [[a,b] for a,b in zip(p,p[1:]+p[:1])]


def fixture():
    wall_rects=[('west',(0,0,.2,8)),('east',(9.8,0,10,8)),('south',(.2,0,9.8,.2)),('north',(.2,7.8,9.8,8)),('partition-low',(4.8,.2,5,2)),('partition-high',(4.8,3,5,7.8))]
    materials=[{'id':name,'category':'OST_Walls','solidSections':[rectangle(*bounds)]} for name,bounds in wall_rects]
    # One native host consists of two section components around the opening.
    pieces=[m for m in materials if m['id'].startswith('partition')]
    materials=[m for m in materials if m not in pieces]+[{'id':'host','category':'OST_Walls','solidSections':[p['solidSections'][0] for p in pieces]}]
    materials.append({'id':'floor','category':'OST_Floors','solidSections':[rectangle(0,0,10,8)]})
    door={'id':'door','hostId':'host','hostWidthM':.2,'hostCurveType':'Line','widthM':.9,'levelId':'level','point':[4.9,2.5], 'tangent':[0,1],
          'cutout':[[4.8,2,0],[4.8,3,0],[4.8,3,2.1],[4.8,2,2.1]],'cutDirection':[1,0,0], 'relations':[{'phaseId':'phase','from':'office','to':None}]}
    enc={'levelId':'level','phaseId':'phase','sectionElevationM':1.2,'materials':materials,'cutouts':[],
         'fixtures':[{'id':'toilet','family':'Water Closet ADA','name':'Accessible Toilet','point':[8,3]}], 'annotations':[]}
    return {'doors':[door],'enclosureGeometry':[enc]}, {'office':Polygon([[.2,.2],[4.8,.2],[4.8,7.8],[.2,7.8]])}


class EnclosureTests(unittest.TestCase):
    def test_failed_native_material_in_door_gap_withholds_proposal(self):
        source,known=fixture(); source['diagnostics']=[{'code':'ENCLOSURE_MATERIAL_UNSUPPORTED','bounds':[[4.81,2.1,0],[4.99,2.9,3]]}]
        result=detect_enclosures(source,'level','phase',known)
        self.assertFalse(result['rooms']); self.assertFalse(result['doorRooms'])

    def test_failed_native_material_outside_candidate_does_not_hide_unaffected_room(self):
        source,known=fixture(); source['diagnostics']=[{'code':'ENCLOSURE_MATERIAL_UNSUPPORTED','bounds':[[20,20,0],[21,21,3]]}]
        self.assertEqual(len(detect_enclosures(source,'level','phase',known)['rooms']),1)

    def test_failed_native_material_over_candidate_withholds_it(self):
        source,known=fixture(); source['diagnostics']=[{'code':'ENCLOSURE_MATERIAL_UNSUPPORTED','bounds':[[6,3,0],[7,4,3]]}]
        self.assertFalse(detect_enclosures(source,'level','phase',known)['rooms'])

    def test_annotation_without_verified_phase_cannot_classify_or_create_service(self):
        source,known=fixture(); data=source['enclosureGeometry'][0]; data['fixtures']=[]
        data['annotations']=[{'id':'old','point':[7,4],'text':'Vestibule and trash chute','phaseId':'old-phase'}]
        result=detect_enclosures(source,'level','phase',known)
        self.assertEqual(result['rooms'][0]['name'],'Unassigned enclosure'); self.assertFalse(result['services'])

    def test_door_absent_from_selected_phase_cannot_close_an_enclosure(self):
        source,known=fixture(); source['doors'][0]['relations'][0]['phaseId']='future-phase'
        result=detect_enclosures(source,'level','phase',known)
        self.assertFalse(result['rooms']); self.assertFalse(result['doorRooms'])

    def test_unknown_failed_material_withholds_unassigned_rooms(self):
        source,known=fixture(); source['diagnostics']=[{'code':'ENCLOSURE_MATERIAL_UNSUPPORTED','objectIds':['missing']}]
        self.assertFalse(detect_enclosures(source,'level','phase',known)['rooms'])

    def test_fixture_on_lower_storey_is_not_selected_at_floor_touch(self):
        source,known=fixture(); enc=source['enclosureGeometry'][0]; enc['floorElevationM']=0
        enc['fixtures'] += [{'id':'a-lower','family':'Trash Chute','name':'Chute','point':[7,4],'bounds':[[6,3,-3],[8,5,0]]},
                            {'id':'b-current','family':'Trash Chute','name':'Chute','point':[7,4],'bounds':[[6,3,0],[8,5,3]]}]
        self.assertEqual(detect_enclosures(source,'level','phase',known)['services'][0]['id'],'b-current')

    def test_owner_labels_change_use_without_changing_native_geometry(self):
        source,known=fixture(); before=detect_enclosures(source,'level','phase',known)['rooms'][0]
        source['doors'][0]['mark']='301B'
        source['enclosureHints']={'doorMarks':{'301B':{'name':'Vestibule (proposed)','tag':'corridor','evidence':'Owner annotated plan'}}}
        after=detect_enclosures(source,'level','phase',known)['rooms'][0]
        self.assertEqual(after['name'],'Vestibule (proposed)')
        self.assertEqual(after['programme']['tag'],'corridor')
        self.assertEqual(before['id'],after['id'])
        self.assertTrue(before['polygon'].equals_exact(after['polygon'],0))

    def test_missing_room_comes_from_physical_walls_and_fixture_evidence(self):
        source,known=fixture(); result=detect_enclosures(source,'level','phase',known)
        self.assertEqual(len(result['rooms']),1)
        room=result['rooms'][0]
        self.assertAlmostEqual(room['polygon'].area,36.48)
        self.assertEqual(room['programme']['tag'],'wc')
        self.assertIn('Accessible',room['name'])
        self.assertEqual(result['doorRooms']['door'],['office',room['id']])
        self.assertAlmostEqual(room['polygon'].intersection(known['office']).area,0)

    def test_no_floor_support_never_becomes_walkable_room(self):
        source,known=fixture(); source['enclosureGeometry'][0]['materials']=[m for m in source['enclosureGeometry'][0]['materials'] if m['category']!='OST_Floors']
        result=detect_enclosures(source,'level','phase',known)
        self.assertFalse(result['rooms'])
        self.assertTrue(any(d['code']=='ENCLOSURE_FLOOR_UNAVAILABLE' for d in result['diagnostics']))

    def test_furniture_lines_are_not_enclosure_boundaries(self):
        source,known=fixture(); source['enclosureGeometry'][0]['materials'].append({'id':'table','category':'OST_Furniture','solidSections':[rectangle(6,2,7,3)]})
        result=detect_enclosures(source,'level','phase',known)
        self.assertEqual(len(result['rooms']),1); self.assertAlmostEqual(result['rooms'][0]['polygon'].area,36.48)

    def test_unverified_jamb_does_not_create_a_door_connection(self):
        source,known=fixture(); source['doors'][0]['cutout']=[[4.8,1,0],[4.8,4,0],[4.8,4,2.1],[4.8,1,2.1]]
        result=detect_enclosures(source,'level','phase',known)
        self.assertFalse(result['doorRooms'])

    def test_native_element_ids_make_derived_identity_repeatable(self):
        source,known=fixture()
        a=detect_enclosures(source,'level','phase',known)['rooms'][0]['id']
        source['enclosureGeometry'][0]['materials'].reverse()
        b=detect_enclosures(source,'level','phase',known)['rooms'][0]['id']
        self.assertEqual(a,b)

    def test_chute_equipment_is_visible_without_inventing_a_walkable_room(self):
        source,known=fixture(); enc=source['enclosureGeometry'][0]
        enc['fixtures'].append({'id':'chute','family':'Trash Chute','name':'Trash Chute','point':[7,4]})
        enc['materials']=[m for m in enc['materials'] if m['category']!='OST_Floors']
        result=detect_enclosures(source,'level','phase',known)
        self.assertFalse(result['rooms'])
        self.assertEqual(result['services'][0]['name'],'Trash chute')
        self.assertEqual(result['services'][0]['point'],[7,4])

    def test_submicrometre_coordinate_noise_cannot_join_two_rooms(self):
        source,known=fixture()
        for p in source['doors'][0]['cutout']: p[1]+=1e-12
        self.assertEqual(len(detect_enclosures(source,'level','phase',known)['rooms']),1)

    def test_composite_host_uses_actual_material_depth_not_parent_width(self):
        source,known=fixture()
        from .enclosures import section_material
        from shapely.ops import unary_union
        host=unary_union([section_material(s) for r in source['enclosureGeometry'][0]['materials'] if r['id']=='host' for s in r['solidSections']])
        points=[[4.7,2,0],[4.7,3,0],[4.7,3,2.1],[4.7,2,2.1]]
        closure=cutout_closure(points,[1,0,0],.3,1.2,host,center=[4.85,2.5],allow_composite=True)
        self.assertAlmostEqual(closure.area,.2,places=5)

    def test_wall_hosted_fixture_origin_can_be_outside_its_room(self):
        source,known=fixture(); source['enclosureGeometry'][0]['fixtures']=[{'id':'wc','family':'Toilet ADA','name':'Toilet','point':[4.9,4], 'bounds':[[4.9,3.8,0],[5.8,4.4,1]]}]
        self.assertEqual(detect_enclosures(source,'level','phase',known)['rooms'][0]['programme']['tag'],'wc')

if __name__=='__main__': unittest.main()
