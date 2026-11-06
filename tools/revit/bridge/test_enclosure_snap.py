import unittest
from .enclosures import detect_enclosures
from .test_enclosures import fixture,rectangle


def misaligned(offset):
    """The door host ends `offset` short of the cutout jamb (Snowdon S11B: 1e-6)."""
    source,known=fixture()
    host=next(m for m in source['enclosureGeometry'][0]['materials'] if m['id']=='host')
    host['solidSections']=[rectangle(4.8,.2,5,2-offset),rectangle(4.8,3+offset,5,7.8)]
    return source,known


class ClosureSnapTests(unittest.TestCase):
    def test_flush_jambs_recover_the_unroomed_space(self):
        source,known=misaligned(0)
        result=detect_enclosures(source,'level','phase',known)
        self.assertEqual(len(result['rooms']),1)
        self.assertEqual(result['doorRooms'],{'door':['office',result['rooms'][0]['id']]})

    def test_one_micrometre_jamb_mismatch_does_not_leak_through_the_doorway(self):
        source,known=misaligned(.000001)
        result=detect_enclosures(source,'level','phase',known)
        self.assertEqual(len(result['rooms']),1)
        self.assertEqual(result['rooms'][0]['doorIds'],['door'])
        self.assertEqual(result['doorRooms'],{'door':['office',result['rooms'][0]['id']]})
        self.assertAlmostEqual(result['rooms'][0]['polygon'].area,4.8*7.6,places=3)

    def test_a_real_gap_beside_the_door_still_joins_the_spaces(self):
        source,known=misaligned(.01)
        self.assertFalse(detect_enclosures(source,'level','phase',known)['rooms'])


if __name__=='__main__':
    unittest.main()
