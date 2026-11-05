"""Bounded local file rendezvous with the read-only UI-thread add-in.

Only a random request ID crosses this channel; no script or filename is accepted.
The session path is configured locally at launch, never by an HTTP caller.
"""
import json
import hashlib
import ntpath
from pathlib import Path
import threading
import time
import uuid
from tools.rhino.bridge.model import BridgeError
from .convert import build_status, build_snapshot


def select_source(source, *, level_id=None, phase_id=None, room_ids=(), label=None, hints=None,ground_only=False):
    selected = dict(source)
    if ground_only:
        selected['referenceLevels']=source.get('referenceLevels',source['levels'])
        selected['levels']=[level for level in source['levels'] if level.get('grade') is True]
        if not selected['levels']:raise BridgeError('SOURCE_SELECTION_MISSING','No explicitly configured ground levels are available. Load the ground-floor reader.')
    # Revit can hand out different managed Document wrappers for the same native
    # file. Qualify persistent project identity by its exact local source path;
    # SaveAs/copies therefore cannot satisfy a paired document guard.
    if source.get('persistentProjectId') and source.get('sourcePath'):
        file_identity=ntpath.normcase(ntpath.normpath(source['sourcePath']))
        selected['document']={**source['document'],'id':source['persistentProjectId']+':'+hashlib.sha256(file_identity.encode()).hexdigest()[:24]}
    if level_id:
        selected['referenceLevels']=source.get('referenceLevels',source['levels'])
        selected['levels']=[level for level in source['levels'] if level['id']==level_id]
        if not selected['levels']: raise BridgeError('SOURCE_SELECTION_MISSING','The explicitly selected Revit level is missing.')
    if phase_id:
        selected['phases']=[phase for phase in source['phases'] if phase['id']==phase_id]
        if not selected['phases']: raise BridgeError('SOURCE_SELECTION_MISSING','The explicitly selected Revit phase is missing.')
    if room_ids:
        selected['rooms']=[room for room in source['rooms'] if room['id'] in room_ids]
        if {r['id'] for r in selected['rooms']} != set(room_ids): raise BridgeError('SOURCE_SELECTION_MISSING','An explicitly selected Revit room is missing. Review the source selection.')
        selected['selectionLabel']=label or 'Selected rooms'
        selected['selectionRoomIds']=sorted(room_ids)
    if label: selected['selectionLabel']=label
    if hints: selected['enclosureHints']=hints
    return selected


class RevitProvider:
    def __init__(self, session_root, *, timeout=540, level_id=None, phase_id=None, room_ids=(), label=None, hints=None,ground_only=False):
        self.root = Path(session_root).resolve()
        if not self.root.is_dir(): raise ValueError('The configured Revit session folder does not exist.')
        self.timeout = timeout
        self.lock = threading.Lock()
        self.selection=dict(level_id=level_id,phase_id=phase_id,room_ids=room_ids,label=label,hints=hints,ground_only=ground_only)

    def _capture(self):
        if not self.lock.acquire(blocking=False): raise BridgeError('BUSY', 'A Revit sync is already in progress.', 503)
        try:
            request_id = uuid.uuid4().hex
            capture=self.root/'capture.json'
            try: last_stamp=capture.stat().st_mtime_ns
            except FileNotFoundError: last_stamp=None
            request = self.root/'request.json'
            temp = self.root/'request.tmp'
            temp.write_text(json.dumps({'id':request_id}), encoding='utf-8')
            temp.replace(request)
            deadline = time.monotonic() + self.timeout
            while time.monotonic() < deadline:
                try:
                    path = capture
                    stamp=path.stat().st_mtime_ns
                    if stamp == last_stamp:
                        time.sleep(.025)
                        continue
                    last_stamp=stamp
                    if path.stat().st_size > 16*1024*1024: raise BridgeError('RESPONSE_TOO_LARGE', 'Select a smaller Revit model.', 413)
                    source = json.loads(path.read_text(encoding='utf-8-sig'))
                    if source.get('requestId') == request_id:
                        if source.get('error'): raise BridgeError('CAPTURE_FAILED', source['error'])
                        if source.get('modifiedBefore') != source.get('modifiedAfter'): raise BridgeError('SOURCE_CHANGED', 'The native capture changed document state; review stopped.')
                        return select_source(source,**self.selection)
                except (FileNotFoundError, json.JSONDecodeError, PermissionError): pass
                time.sleep(.025)
            raise BridgeError('REVIT_UNAVAILABLE', 'Revit did not respond. Finish its current command or dialog, then sync again.', 503)
        finally: self.lock.release()

    def status(self): return build_status(self._capture())
    def ai_read(self, request):
        """AI read at import (spec §11.9 AI1): forwarded with the bridge's own key; no capture is read."""
        from .ai_read import forward
        return forward(request)
    def snapshot(self, document_id, level_id): return build_snapshot(self._capture(), document_id, level_id)
