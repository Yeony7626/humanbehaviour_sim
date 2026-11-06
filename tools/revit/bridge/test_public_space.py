"""P6 gate, "Whole-building Snowdon" -> "Public space" (owner 2026-11-05; spec OK 2026-11-05, "Spec OK, defaults"; spec
section 13 P6, section 11.8 W8). Line here: building.public_space_recognised. Gate-author file (test agent): the coding agent
builds against it and may not edit it or fixtures/whole-building/native-public-space.json.

Fixture `names`: each row {name, number, outdoorUse, today}. outdoorUse "dining" / "open-space" = the W8 outdoor record
(tag other, access public, capacity 0, sourceUse.kind outdoor) plus sourceUse.outdoorUse; null = not matched ({}).
`today` = programme_from_room on the pre-amendment bridge, copied literally: where it is not {} (a name matched before the
amendment) the new output equals it apart from the added sourceUse.outdoorUse.
"""
import copy
import json
import pathlib
import unittest

from .programme import programme_from_room

FIXTURE = pathlib.Path(__file__).resolve().parents[3] / 'fixtures' / 'whole-building' / 'native-public-space.json'
NAMES = json.loads(FIXTURE.read_text(encoding='utf-8'))['names']


def call(row):
    return programme_from_room({'name': row['name'], 'number': row['number']})


class PublicSpaceRecognisedTests(unittest.TestCase):
    def test_building_public_space_recognised(self):
        self.assertEqual(len(NAMES), 13)
        for row in NAMES:
            with self.subTest(name=row['name']):
                out = call(row)
                if row['outdoorUse'] is None:
                    self.assertEqual(out, {}, 'not matched (A): ' + row['name'])
                    continue
                self.assertEqual(out.get('tag'), 'other')
                self.assertEqual(out.get('access'), 'public')
                self.assertEqual(out.get('capacity'), 0)
                self.assertEqual(out.get('sourceUse', {}).get('kind'), 'outdoor')
                self.assertEqual(out['sourceUse'].get('outdoorUse'), row['outdoorUse'])
                if row['today']:
                    rest = copy.deepcopy(out)
                    del rest['sourceUse']['outdoorUse']
                    self.assertEqual(rest, row['today'], 'a name matched before the amendment keeps every other field')
                # Two calls give byte-identical output.
                self.assertEqual(json.dumps(call(row), sort_keys=False), json.dumps(out, sort_keys=False))


if __name__ == '__main__':
    unittest.main()
