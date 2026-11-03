"""Persistent session API for Rhino Python 3 and an explicitly supplied RhinoDoc."""
from .native import RhinoProvider
from .service import BridgeService

_service = None


def start(document, app_origin="http://127.0.0.1:5175", port=18799, branch=None, profile=None):
    """Return the private pairing link. Never opens, edits or saves a document."""
    global _service
    if document is None:
        raise ValueError("Pass the RhinoDoc you intend to connect.")
    if _service is not None:
        _service.stop()
        _service = None
    service = BridgeService(RhinoProvider(document,branch=branch,profile=profile), allowed_origins=[app_origin], port=port)
    service.start()
    _service = service
    return service.connection_link(app_origin)


def stop():
    """Revoke the pairing token by closing this connector's listener."""
    global _service
    if _service is not None:
        _service.stop()
        _service = None

