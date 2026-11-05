"""Fixed read-only HTTP endpoints. Never exposes Python execution or file access."""
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets
import socket
import threading
import time
from urllib.parse import quote, urlsplit

from .model import BridgeError, canonical

MAX_BODY = 8192
# AI read at import (spec §11.9, AI1): an optional provider endpoint; the request is the bounded one-per-import message
# (AI4: <= 200 k input tokens), forwarded by the provider with a key the browser never sees.
AI_PATH = "/v1/ai-read"
MAX_AI_BODY = 1_200_000
MAX_RESPONSE = 16 * 1024 * 1024


def validate_origin(value):
    parsed = urlsplit(value)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        raise ValueError("Allowed origins must be exact http(s) origins, without paths or credentials.")
    if parsed.scheme == "http" and parsed.hostname not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("Non-local app origins must use HTTPS.")
    if value == "null": raise ValueError("Opaque origins are not supported.")
    return value


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    block_on_close = False
    request_queue_size = 8

    def process_request(self, request, client_address):
        # Bound socket/header readers too, before ThreadingMixIn creates a
        # thread. Authentication and the stricter data-request cap follow.
        if not self.connection_slots.acquire(blocking=False):
            try:
                request.settimeout(1)
                request.sendall(b"HTTP/1.0 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            except OSError: pass
            self.shutdown_request(request)
            return
        try: super().process_request(request, client_address)
        except Exception:
            self.connection_slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try: super().process_request_thread(request, client_address)
        finally: self.connection_slots.release()


class BridgeService:
    def __init__(self, provider, *, allowed_origins, port=18799, max_requests=4, max_response=MAX_RESPONSE):
        self.provider = provider
        self.origins = frozenset(validate_origin(value) for value in allowed_origins)
        if not self.origins: raise ValueError("At least one explicit app origin is required.")
        self.token = secrets.token_urlsafe(32)
        self._slots = threading.BoundedSemaphore(max_requests)
        self.max_response = max_response
        self._server = _Server(("127.0.0.1", port), self._handler())
        self._server.connection_slots = threading.BoundedSemaphore(max_requests + 4)
        self.port = self._server.server_address[1]
        self.endpoint = "http://127.0.0.1:%d" % self.port
        self._thread = None
        self._stopped = False

    def ai_read_enabled(self):
        """The AI read route exists only for a provider that implements it (spec §11.9, AI1)."""
        return callable(getattr(self.provider, "ai_read", None))

    def _handler(self):
        service = self

        class Handler(BaseHTTPRequestHandler):
            server_version = "BehaviorSimBridge/1"
            sys_version = ""
            protocol_version = "HTTP/1.0"

            def setup(self):
                super().setup()
                self.connection.settimeout(3)

            def log_message(self, *_):
                pass  # no token, model, path or per-request logs

            def reply(self, status, payload=None, preflight=False):
                try:
                    data = b"" if payload is None else canonical(payload).encode("utf-8")
                    if len(data) > service.max_response:
                        status = 413
                        data = canonical(BridgeError("RESPONSE_TOO_LARGE", "Select a smaller floor; the snapshot exceeds the transfer limit.", 413).payload()).encode("utf-8")
                    self.send_response(status)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.send_header("Vary", "Origin")
                    origin = self.headers.get("Origin")
                    if origin in service.origins and self.valid_host():
                        self.send_header("Access-Control-Allow-Origin", origin)
                        if preflight:
                            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
                            self.send_header("Access-Control-Max-Age", "600")
                            if self.headers.get("Access-Control-Request-Private-Network") == "true":
                                self.send_header("Access-Control-Allow-Private-Network", "true")
                    self.end_headers()
                    if data: self.wfile.write(data)
                except (BrokenPipeError, ConnectionResetError, socket.timeout):
                    pass

            def valid_host(self):
                return self.headers.get("Host") in ("127.0.0.1:%d" % service.port, "localhost:%d" % service.port)

            def authorize(self, token=True):
                if self.client_address[0] != "127.0.0.1" or not self.valid_host():
                    raise BridgeError("HOST_DENIED", "This connector accepts local connections only.", 403)
                if self.headers.get("Origin") not in service.origins:
                    raise BridgeError("ORIGIN_DENIED", "This web app is not paired with the Rhino connector.", 403)
                if token and not hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + service.token):
                    raise BridgeError("PAIRING_REQUIRED", "Reconnect using the current link from Rhino.", 401)
                if self.path not in ("/v1/status", "/v1/snapshot") and not (self.path == AI_PATH and service.ai_read_enabled()):
                    raise BridgeError("NOT_FOUND", "This connector endpoint does not exist.", 404)

            def do_OPTIONS(self):
                try:
                    self.authorize(token=False)
                    method = self.headers.get("Access-Control-Request-Method", "")
                    expected = "GET" if self.path == "/v1/status" else "POST"
                    requested = {header.strip().lower() for header in self.headers.get("Access-Control-Request-Headers", "").split(",") if header.strip()}
                    if method != expected or not requested.issubset({"authorization", "content-type"}):
                        raise BridgeError("PREFLIGHT_DENIED", "The requested connection method is not supported.", 403)
                    self.reply(204, preflight=True)
                except BridgeError as error: self.reply(error.status, error.payload())

            def body(self, ai=False):
                limit = MAX_AI_BODY if ai else MAX_BODY
                if self.headers.get("Transfer-Encoding") or len(self.headers.get_all("Content-Length", [])) != 1:
                    raise BridgeError("BAD_REQUEST", "Use a bounded JSON request body.", 400)
                if self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower() != "application/json":
                    raise BridgeError("BAD_CONTENT_TYPE", "The snapshot request must use JSON.", 415)
                try: length = int(self.headers["Content-Length"])
                except (ValueError, TypeError): raise BridgeError("BAD_REQUEST", "Invalid request length.", 400)
                if length < 1: raise BridgeError("BAD_REQUEST", "The snapshot request is empty.", 400)
                if length > limit: raise BridgeError("REQUEST_TOO_LARGE", "The snapshot request exceeds its size limit.", 413)
                try:
                    self._body_read = True
                    raw = self.read_bounded(length,10 if ai else 3)
                    if len(raw) != length: raise ValueError("Incomplete body")
                    data = json.loads(raw.decode("utf-8"))
                except socket.timeout: raise BridgeError("REQUEST_TIMEOUT", "The snapshot request timed out.", 408)
                except (ValueError, UnicodeDecodeError): raise BridgeError("BAD_JSON", "The snapshot request is not valid JSON.", 400)
                if ai:
                    if not isinstance(data, dict): raise BridgeError("BAD_REQUEST", "Provide the AI read request.", 400)
                    return data
                if not isinstance(data, dict) or set(data) != {"documentId", "levelId"} or not all(isinstance(data[key], str) and 0 < len(data[key]) <= 200 for key in data):
                    raise BridgeError("BAD_REQUEST", "Provide documentId and levelId only.", 400)
                return data

            def read_bounded(self,length,seconds):
                deadline=time.monotonic()+seconds; chunks=[]; remaining=length
                try:
                    while remaining:
                        timeout=deadline-time.monotonic()
                        if timeout<=0: raise socket.timeout("Body deadline exceeded")
                        self.connection.settimeout(timeout)
                        chunk=self.rfile.read1(min(remaining,4096))
                        if not chunk: break
                        chunks.append(chunk); remaining-=len(chunk)
                    return b"".join(chunks)
                finally: self.connection.settimeout(3)

            def discard_rejected_body(self):
                # Closing a Windows socket with an unread, in-flight POST body
                # can reset the connection before the client receives the error.
                # Consume only a small declared body, with a separate short cap;
                # never parse, execute or wait indefinitely for rejected input.
                if getattr(self,"_body_read",False) or self.headers.get("Transfer-Encoding"): return
                if len(self.headers.get_all("Content-Length",[]))!=1: return
                try: length=int(self.headers["Content-Length"])
                except (ValueError,TypeError): return
                if not 0<length<=MAX_BODY*2: return
                try:
                    self.read_bounded(length,.25)
                except (OSError,ValueError): pass

            def handle_data(self, method):
                acquired = False
                try:
                    self.authorize()
                    if (method, self.path) not in (("GET", "/v1/status"), ("POST", "/v1/snapshot"), ("POST", AI_PATH)):
                        raise BridgeError("METHOD_NOT_ALLOWED", "This method is not supported.", 405)
                    acquired = service._slots.acquire(blocking=False)
                    if not acquired: raise BridgeError("CONNECTOR_BUSY", "The connector is busy. Try syncing again.", 503)
                    if method == "GET": result = service.provider.status()
                    elif self.path == AI_PATH: result = service.provider.ai_read(self.body(ai=True))
                    else:
                        request = self.body()
                        result = service.provider.snapshot(request["documentId"], request["levelId"])
                    self.reply(200, result)
                except BridgeError as error:
                    self.discard_rejected_body()
                    self.reply(error.status, error.payload())
                except Exception:
                    self.reply(500, BridgeError("CONNECTOR_ERROR", "The native snapshot could not be read. Check the model and try again.", 500).payload())
                finally:
                    if acquired: service._slots.release()

            def do_GET(self): self.handle_data("GET")
            def do_POST(self): self.handle_data("POST")
            def do_DELETE(self):
                self.discard_rejected_body()
                self.reply(405, BridgeError("METHOD_NOT_ALLOWED", "The connector is read-only.", 405).payload())
            do_PUT = do_DELETE
            do_PATCH = do_DELETE
            do_HEAD = do_DELETE

        return Handler

    def start(self):
        if self._stopped: raise RuntimeError("A stopped connector cannot be restarted; create a new session.")
        if self._thread is None:
            self._thread = threading.Thread(target=self._server.serve_forever, kwargs={"poll_interval":.1}, name="BehaviorSimRhinoBridge", daemon=True)
            self._thread.start()
        return self

    def stop(self):
        if self._stopped: return
        self._stopped = True
        if self._thread:
            self._server.shutdown()
            self._thread.join(timeout=2)
        self._server.server_close()

    def connection_link(self, app_origin):
        if app_origin not in self.origins: raise ValueError("The app origin must be in this session's allowlist.")
        fragment = quote(canonical({"endpoint": self.endpoint, "token": self.token}), safe="")
        return app_origin + "/?panel=connect#rhino=" + fragment
