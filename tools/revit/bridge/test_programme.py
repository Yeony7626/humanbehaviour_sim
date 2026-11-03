import unittest
from .programme import programme_from_room


class ProgrammeTests(unittest.TestCase):
    def test_native_names_prefill_clear_uses(self):
        for name,number,tag in [('Stair S1','S1','stair'),('Corridor 302','302','corridor'),('Residential Lobby 106','106','lobby'),('Café Kitchen 102','102','cafe-kitchen')]:
            mapped=programme_from_room({'name':name,'number':number})
            self.assertEqual(mapped['tag'],tag)
            self.assertIn(name,mapped['sourceUse']['evidence'])

    def test_generic_office_is_identified_without_inventing_layout(self):
        mapped=programme_from_room({'name':'Office Unit 301','number':'301'})
        self.assertEqual(mapped['sourceUse']['kind'],'office')
        self.assertNotIn('tag',mapped)

    def test_residential_use_is_known_even_when_bedroom_count_is_missing(self):
        studio=programme_from_room({'name':'Two Story Studio Unit 204','number':'204'})
        self.assertEqual(studio['tag'],'unit'); self.assertEqual(studio['unit']['bedrooms'],0)
        livework=programme_from_room({'name':'Live/Work Unit 303','number':'303'})
        self.assertEqual(livework['tag'],'unit'); self.assertEqual(livework['unit'],{'bedrooms':0})
        self.assertNotIn('needsBedrooms',livework['sourceUse'])

    def test_source_bedroom_count_overrides_open_plan_default(self):
        self.assertEqual(programme_from_room({'name':'2 Bedroom Unit','number':'303'})['unit']['bedrooms'],2)
        self.assertEqual(programme_from_room({'name':'Live/Work Unit 308','number':'308','detectedBedroomCount':1})['unit']['bedrooms'],1)

    def test_elevator_is_not_silently_classified_as_lobby(self):
        mapped=programme_from_room({'name':'Elevator E1','number':'E1'})
        self.assertEqual(mapped['sourceUse']['kind'],'elevator')
        self.assertNotIn('tag',mapped)

    def test_unknown_names_do_not_create_a_use(self):
        self.assertEqual(programme_from_room({'name':'Project 301','number':'301'}),{})

if __name__ == '__main__': unittest.main()
