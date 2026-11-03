"""Optional original-model read checks. Set RHINO_TEST_MODEL explicitly."""
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import unittest

test_deps=Path(__file__).resolve().parents[3]/'.playwright-mcp/native-connection/python-deps'
if test_deps.exists():sys.path.insert(0,str(test_deps))

from .model import BridgeError
from .saved_file import SavedFileProvider


class SavedFileContractTests(unittest.TestCase):
    def test_real_rhino3dm_extrusions_are_converted_with_split_faces(self):
        import rhino3dm as rhino
        model=rhino.File3dm();model.Settings.ModelUnitSystem=rhino.UnitSystem.Meters
        root=rhino.Layer();root.Name='Fixture floor';root_index=model.Layers.Add(root)
        parent_id=list(model.Layers)[root_index].Id
        def add_extrusion(layer_name,points,height):
            layer=rhino.Layer();layer.Name=layer_name;layer.ParentLayerId=parent_id
            index=model.Layers.Add(layer)
            curve=rhino.PolylineCurve([rhino.Point3d(x,y,z) for x,y,z in points])
            extrusion=rhino.Extrusion.Create(curve,height,True)
            attributes=rhino.ObjectAttributes();attributes.LayerIndex=index
            model.Objects.AddExtrusion(extrusion,attributes)
        add_extrusion('Floor',[(0,0,0),(10,0,0),(10,8,0),(0,8,0),(0,0,0)],.3)
        add_extrusion('Ext Walls',[(-.1,0,0),(0,0,0),(0,8,0),(-.1,8,0),(-.1,0,0)],3)
        folder=Path(__file__).resolve().parent
        with tempfile.NamedTemporaryFile(dir=folder,prefix='extrusion-test-',suffix='.3dm',delete=False) as temporary:
            filename=Path(temporary.name)
        try:
            self.assertTrue(model.Write(str(filename),8))
            provider=SavedFileProvider(filename,branch='Fixture floor');status=provider.status()
            self.assertTrue(status['ready']);self.assertEqual(status['floors'][0]['roomCount'],1)
            result=provider.snapshot(status['document']['id'],status['floors'][0]['id'])
            self.assertEqual(result['plan']['levels'][0]['elevation_m'],.3)
            self.assertEqual(len(result['plan']['rooms'][0]['polygon']),4)
        finally:
            assert filename.resolve().parent==folder
            filename.unlink(missing_ok=True)

    def test_missing_configured_file_reports_disconnect(self):
        provider=SavedFileProvider(Path(__file__).parent/'not-a-model.3dm')
        with self.assertRaises(BridgeError) as error:provider.status()
        self.assertEqual(error.exception.code,'SAVED_FILE_UNAVAILABLE')

    def test_concurrent_read_is_rejected_without_accessing_file(self):
        provider=SavedFileProvider(Path(__file__).parent/'not-a-model.3dm')
        provider._lock.acquire()
        try:
            with self.assertRaises(BridgeError) as error:provider.status()
            self.assertEqual(error.exception.code,'CONNECTOR_BUSY')
        finally:provider._lock.release()


@unittest.skipUnless(os.environ.get('RHINO_TEST_MODEL'),'Set RHINO_TEST_MODEL for read-only original-model verification')
class ActualSavedFileTests(unittest.TestCase):
    def test_actual_saved_model_source_unchanged_and_repeatable(self):
        path=Path(os.environ['RHINO_TEST_MODEL']); before_stat=path.stat(); before_hash=hashlib.sha256(path.read_bytes()).hexdigest()
        provider=SavedFileProvider(path); status=provider.status()
        self.assertTrue(status['ready']); self.assertEqual(status['floors'][0]['roomCount'],5)
        first=provider.snapshot(status['document']['id'],status['floors'][0]['id'])
        self.assertEqual(first,provider.snapshot(status['document']['id'],status['floors'][0]['id']))
        self.assertEqual(len(first['plan']['doors']),4)
        self.assertEqual(first['plan']['entrances'],[]); self.assertEqual(first['plan']['vertical_links'],[])
        self.assertTrue(any(d['code']=='SAVED_FILE_MODE' for d in first['diagnostics']))
        self.assertEqual(provider.provenance['sha256'],before_hash)
        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),before_hash)
        after_stat=path.stat()
        self.assertEqual((before_stat.st_size,before_stat.st_mtime_ns),(after_stat.st_size,after_stat.st_mtime_ns))


if __name__=='__main__':unittest.main()
