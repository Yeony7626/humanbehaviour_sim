import http.client
import json
import threading
import time
import concurrent.futures
import unittest

from .model import BridgeError, build_snapshot, build_status
from .service import BridgeService
from .test_model import fixture


ORIGIN = "http://127.0.0.1:5175"


class Provider:
    def __init__(self): self.source = fixture(); self.failure = None
    def status(self):
        if self.failure: raise self.failure
        return build_status(self.source)
    def snapshot(self, document_id, level_id): return build_snapshot(self.source, document_id, level_id)


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.provider = Provider()
        self.service = BridgeService(self.provider, allowed_origins=[ORIGIN], port=0).start()
        self.port = self.service.port
        self.headers = {"Origin":ORIGIN, "Authorization":"Bearer " + self.service.token}
    def tearDown(self): self.service.stop()
    def request(self, method="GET", path="/v1/status", body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.request(method, path, body, self.headers if headers is None else headers)
            response = connection.getresponse(); data = response.read()
            return response.status, dict(response.getheaders()), json.loads(data) if data else None
        finally: connection.close()

    def test_pairing_and_snapshot_use_exact_contract(self):
        status, headers, data = self.request()
        self.assertEqual(status, 200); self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertEqual(data["document"]["id"], "rhino-document-42")
        body = json.dumps({"documentId":data["document"]["id"], "levelId":data["floors"][0]["id"]})
        status, _, snapshot = self.request("POST", "/v1/snapshot", body, {**self.headers, "Content-Type":"application/json"})
        self.assertEqual(status, 200); self.assertEqual(len(snapshot["plan"]["rooms"]), 2)
        self.assertNotIn(self.service.token, json.dumps(snapshot))

    def test_missing_or_wrong_token_and_origin_rejected(self):
        for headers, expected in [({"Origin":ORIGIN},401),({"Origin":ORIGIN,"Authorization":"Bearer wrong"},401),
                                  ({**self.headers,"Origin":"http://evil.example"},403),({"Authorization":self.headers["Authorization"]},403)]:
            status, response_headers, body = self.request(headers=headers)
            self.assertEqual(status, expected); self.assertNotIn("document", body)
            if expected == 403: self.assertNotIn("Access-Control-Allow-Origin", response_headers)

    def test_dns_rebinding_and_write_endpoints_rejected(self):
        status, _, _ = self.request(headers={**self.headers, "Host":"evil.example:%d" % self.port})
        self.assertEqual(status, 403)
        self.assertEqual(self.request("POST", "/execute", "{}", {**self.headers,"Content-Type":"application/json"})[0], 404)
        self.assertEqual(self.request("DELETE", "/v1/status")[0], 405)

    def test_rejected_post_delivers_error_when_body_follows_headers(self):
        connection=http.client.HTTPConnection("127.0.0.1",self.port,timeout=3)
        try:
            connection.putrequest("POST","/execute")
            for name,value in {**self.headers,"Content-Type":"application/json","Content-Length":"2"}.items():
                connection.putheader(name,value)
            connection.endheaders()
            time.sleep(.1)  # distinct header/body packets, as a real network may deliver
            connection.send(b"{}")
            response=connection.getresponse()
            self.assertEqual(response.status,404)
            self.assertEqual(json.loads(response.read())["error"]["code"],"NOT_FOUND")
        finally:connection.close()

    def test_rejected_body_drain_has_total_deadline_even_with_trickle(self):
        connection=http.client.HTTPConnection("127.0.0.1",self.port,timeout=3)
        stop=threading.Event(); sender=None
        try:
            connection.putrequest("POST","/execute")
            for name,value in {**self.headers,"Content-Type":"application/json","Content-Length":"20"}.items():connection.putheader(name,value)
            connection.endheaders()
            def trickle():
                for _ in range(20):
                    if stop.wait(.1):break
                    try:connection.send(b"x")
                    except OSError:break
            started=time.monotonic();sender=threading.Thread(target=trickle);sender.start()
            response=connection.getresponse()
            self.assertEqual(response.status,404);response.read()
            self.assertLess(time.monotonic()-started,.7)
        finally:
            stop.set()
            if sender:sender.join(timeout=1)
            connection.close()

    def test_preflight_only_grants_known_origin_and_headers(self):
        headers = {"Origin":ORIGIN,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type", "Access-Control-Request-Private-Network":"true"}
        status, response_headers, _ = self.request("OPTIONS", "/v1/snapshot", headers=headers)
        self.assertEqual(status, 204); self.assertEqual(response_headers["Access-Control-Allow-Private-Network"], "true")
        self.assertEqual(self.request("OPTIONS", "/v1/snapshot", headers={**headers,"Origin":"null"})[0], 403)
        self.assertEqual(self.request("OPTIONS", "/v1/snapshot", headers={**headers,"Access-Control-Request-Headers":"x-arbitrary"})[0], 403)

    def test_body_limit_invalid_json_and_unknown_fields(self):
        headers = {**self.headers,"Content-Type":"application/json"}
        self.assertEqual(self.request("POST", "/v1/snapshot", "x" * 9000, headers)[0], 413)
        self.assertEqual(self.request("POST", "/v1/snapshot", "{", headers)[0], 400)
        self.assertEqual(self.request("POST", "/v1/snapshot", json.dumps({"documentId":"x","levelId":"y","script":"no"}), headers)[0], 400)

    def test_response_limit_is_explicit(self):
        self.service.max_response = 256
        status, _, payload = self.request()
        self.assertEqual(status, 413)
        self.assertEqual(payload["error"]["code"], "RESPONSE_TOO_LARGE")

    def test_concurrent_data_requests_are_bounded(self):
        entered = threading.Barrier(5); release = threading.Event()
        original = self.provider.status
        def slow_status():
            entered.wait(timeout=2); release.wait(timeout=2)
            return original()
        self.provider.status = slow_status
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            futures = [pool.submit(self.request) for _ in range(4)]
            try:
                entered.wait(timeout=2)
                status, _, payload = self.request()
                self.assertEqual(status, 503)
                self.assertEqual(payload["error"]["code"], "CONNECTOR_BUSY")
            finally: release.set()
            self.assertTrue(all(future.result()[0] == 200 for future in futures))

    def test_changed_document_and_busy_native_thread_are_explicit(self):
        body = json.dumps({"documentId":"different", "levelId":"x"})
        status, _, data = self.request("POST", "/v1/snapshot", body, {**self.headers,"Content-Type":"application/json"})
        self.assertEqual(status, 409); self.assertEqual(data["error"]["code"], "DOCUMENT_CHANGED")
        self.provider.failure = BridgeError("RHINO_BUSY", "Rhino is busy. Try again.", 503)
        self.assertEqual(self.request()[0], 503)

    def test_stop_releases_port_and_rotates_token(self):
        token = self.service.token; self.service.stop()
        replacement = BridgeService(self.provider, allowed_origins=[ORIGIN], port=self.port).start()
        try: self.assertNotEqual(token, replacement.token)
        finally: replacement.stop()


if __name__ == "__main__": unittest.main()
