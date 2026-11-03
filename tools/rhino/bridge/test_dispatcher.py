import threading
import time
import unittest

from .model import BridgeError
from .native import UiDispatcher


class DispatcherTests(unittest.TestCase):
    def test_reads_only_inside_the_scheduled_callback(self):
        caller = threading.get_ident()
        dispatcher = UiDispatcher(lambda callback: callback())
        result = dispatcher.call(lambda: {"thread": threading.get_ident(), "geometry": [1,2,3]})
        self.assertNotEqual(result["thread"], caller)
        self.assertEqual(result["geometry"], [1,2,3])

    def test_timeout_cancels_late_document_read_and_bounds_pending_work(self):
        callbacks, reads = [], []
        dispatcher = UiDispatcher(lambda callback: callbacks.append(callback), timeout=.02)
        with self.assertRaises(BridgeError) as first: dispatcher.call(lambda: reads.append("read"))
        self.assertEqual(first.exception.code, "RHINO_BUSY")
        with self.assertRaises(BridgeError): dispatcher.call(lambda: reads.append("second"))
        self.assertEqual(len(callbacks), 1)
        callbacks[0]()
        self.assertEqual(reads, [])
        dispatcher.invoke = lambda callback: callback()
        self.assertEqual(dispatcher.call(lambda: "ready"), "ready")

    def test_native_error_preserved_and_next_request_can_run(self):
        dispatcher = UiDispatcher(lambda callback: callback())
        def missing(): raise BridgeError("DOCUMENT_CLOSED", "Closed", 409)
        with self.assertRaises(BridgeError) as caught: dispatcher.call(missing)
        self.assertEqual(caught.exception.status, 409)
        self.assertEqual(dispatcher.call(lambda: 2), 2)


if __name__ == "__main__": unittest.main()
