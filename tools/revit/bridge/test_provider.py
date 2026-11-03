import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from tools.rhino.bridge.model import BridgeError
from .test_convert import source
from .provider import RevitProvider, select_source


class ProviderTests(unittest.TestCase):
    def test_explicit_native_selection_never_falls_back_to_other_rooms(self):
        data=select_source(source(),level_id='level',phase_id='phase',room_ids=['a'])
        self.assertEqual([r['id'] for r in data['rooms']],['a'])
        with self.assertRaises(BridgeError): select_source(source(),level_id='level',phase_id='phase',room_ids=['missing'])

    def test_document_guard_uses_source_file_identity_not_transient_api_wrappers(self):
        s=source(); s['persistentProjectId']='project'; s['sourcePath']='C:/Models/Office.rvt'
        a=select_source(s)['document']['id']
        s['document']['id']='different-api-wrapper'
        self.assertEqual(a,select_source(s)['document']['id'])
        s['sourcePath']='C:/Models/Copy.rvt'
        self.assertNotEqual(a,select_source(s)['document']['id'])
    def test_requires_fresh_ui_thread_response_and_preserves_document_guard(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            stale = source(); stale['requestId'] = 'old'
            (root/'capture.json').write_text(json.dumps(stale))
            provider = RevitProvider(root, timeout=.3)
            with self.assertRaisesRegex(BridgeError, 'Revit did not respond'): provider.status()
            def host():
                while not (root/'request.json').exists(): time.sleep(.005)
                request = json.loads((root/'request.json').read_text())
                data = source(); data['requestId'] = request['id']
                (root/'fresh.tmp').write_text(json.dumps(data)); (root/'fresh.tmp').replace(root/'capture.json')
            (root/'request.json').unlink(missing_ok=True)
            thread = threading.Thread(target=host); thread.start()
            self.assertEqual(provider.status()['application'], 'Revit'); thread.join()

    def test_rejects_unknown_session_without_creating_files(self):
        with tempfile.TemporaryDirectory() as directory:
            missing = Path(directory)/'missing'
            with self.assertRaises(ValueError): RevitProvider(missing)
            self.assertFalse(missing.exists())

    def test_correlated_host_error_is_reported_without_waiting_for_timeout(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'capture.json').write_text(json.dumps({'requestId':'previous','error':'Old failure'}))
            def host():
                while not (root/'request.json').exists(): time.sleep(.005)
                request = json.loads((root/'request.json').read_text())
                (root/'fresh.tmp').write_text(json.dumps({'requestId':request['id'],'error':'Current native failure'}))
                (root/'fresh.tmp').replace(root/'capture.json')
            thread = threading.Thread(target=host); thread.start()
            with self.assertRaisesRegex(BridgeError,'Current native failure'): RevitProvider(root,timeout=1).status()
            thread.join()

if __name__ == '__main__': unittest.main()
