from types import SimpleNamespace as NS
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from .verify_native import _source_objects


class NativeVerificationTests(unittest.TestCase):
    def test_active_and_definition_objects_have_complete_unique_coverage(self):
        objects=[NS(Id='one'),NS(Id='two'),NS(Id='three')]
        def enumerate_objects(settings):
            # Actual Rhino semantics: IdefObjects=True is a filter and can
            # return no active objects; it does not add definition geometry.
            return [] if settings.IdefObjects else objects[:2]
        doc=NS(Objects=NS(GetObjectList=enumerate_objects),InstanceDefinitions=[NS(IsDeleted=False,GetObjects=lambda:objects[1:])])
        rhino=NS(DocObjects=NS(ObjectEnumeratorSettings=NS))
        by_id,coverage=_source_objects(doc,rhino,3)
        self.assertEqual(set(by_id),{'one','two','three'})
        self.assertEqual(coverage,{'activeObjects':2,'definitionObjects':2,'uniqueObjects':3})
        with self.assertRaises(AssertionError):_source_objects(doc,rhino,4)

    def test_zero_object_audit_cannot_pass_vacuously(self):
        doc=NS(Objects=NS(GetObjectList=lambda settings:[]),InstanceDefinitions=[])
        rhino=NS(DocObjects=NS(ObjectEnumeratorSettings=NS))
        with self.assertRaises(AssertionError):_source_objects(doc,rhino,0)

    def test_selected_profile_is_used_for_both_source_preservation_captures(self):
        from .verify_native import verify
        source=json.loads((Path(__file__).parent/'fixtures/native_floor.json').read_text())
        selection={'id':'chosen-floor'};document=object()
        def capture(doc,solid_branch=None,profile=None):
            self.assertIs(doc,document)
            self.assertEqual(profile,selection)
            return source
        fingerprint={'objects':['native-source-object'],'coverage':{'uniqueObjects':1}}
        with patch('tools.rhino.bridge.verify_native.capture_document',side_effect=capture) as reader, patch('tools.rhino.bridge.verify_native.fingerprint',return_value=fingerprint):
            result=verify(document,profile=selection,expected_object_count=1)
        self.assertTrue(result['passed']);self.assertEqual(reader.call_count,2)


if __name__=='__main__':unittest.main()
