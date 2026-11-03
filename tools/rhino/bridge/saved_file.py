"""Explicit, read-only saved-file provider for offline integration verification.

The filename is configured by the caller; no HTTP endpoint accepts a path.
This cannot see unsaved Rhino edits and never claims to be a live Rhino session.
"""
import hashlib
import os
from pathlib import Path
import threading

from .model import BridgeError, build_snapshot, build_status, diagnostic
from .solid_sections import DEFAULT_BRANCH, collect_floor, planar_brep_section, role_for_path

UNIT_SCALES={"Millimeters":.001,"Centimeters":.01,"Decimeters":.1,"Meters":1,"Kilometers":1000,
             "Inches":.0254,"Feet":.3048,"Yards":.9144,"Miles":1609.344,"Microns":.000001}


def read_source(filename, branch=DEFAULT_BRANCH, profile=None):
    try: import rhino3dm as rhino
    except ImportError: raise BridgeError("SAVED_FILE_DEPENDENCY","Saved-file mode requires rhino3dm 8.35.0.")
    path=Path(filename).resolve()
    try:
        before=path.stat()
        if before.st_size>1024*1024*1024: raise BridgeError("MODEL_TOO_LARGE","The selected saved model exceeds the 1 GiB read limit.",413)
        data=path.read_bytes(); after=path.stat()
    except OSError: raise BridgeError("SAVED_FILE_UNAVAILABLE","The configured saved Rhino model is unavailable.",503)
    if (before.st_size,before.st_mtime_ns)!=(after.st_size,after.st_mtime_ns): raise BridgeError("SOURCE_CHANGED_DURING_READ","The saved model changed during extraction. Sync again after saving finishes.",409)
    model=rhino.File3dm.FromByteArray(data)
    if model is None: raise BridgeError("INVALID_SAVED_MODEL","The configured file is not a readable Rhino model.")
    units=str(model.Settings.ModelUnitSystem).split(".")[-1]; scale=UNIT_SCALES.get(units)
    if scale is None: raise BridgeError("UNKNOWN_UNITS","Set standard supported document units before connecting this saved model.")
    layers={str(layer.Id):layer for layer in model.Layers}
    def full_path(layer):
        parent=layers.get(str(layer.ParentLayerId)); return (full_path(parent)+"::" if parent else "")+layer.Name
    paths={layer.Index:full_path(layer) for layer in model.Layers}
    if profile is not None:
        from .profile_sources import saved_profile_floor
        floor=saved_profile_floor(model,rhino,paths,profile,scale,planar_brep_section)
    else:
        root=next((layer for layer in model.Layers if full_path(layer)==branch),None)
        if root is None: raise BridgeError("UNKNOWN_LEVEL","The configured architectural branch is not present in this model.",404)
        objects=[]
        for obj in model.Objects:
            layer_path=paths.get(obj.Attributes.LayerIndex,"")
            if not role_for_path(layer_path,branch): continue
            if getattr(obj.Attributes,"IsInstanceDefinitionObject",False): continue
            if not str(getattr(obj.Attributes,"Space","ModelSpace")).endswith("ModelSpace"): continue
            geometry=obj.Geometry
            if isinstance(geometry,rhino.Extrusion): geometry=geometry.ToBrep(True)
            if not isinstance(geometry,rhino.Brep): geometry=None
            objects.append((str(obj.Attributes.Id),layer_path,geometry))
        floor=collect_floor(branch,str(root.Id),objects,scale,planar_brep_section)
    document_id="saved-file-"+hashlib.sha256(os.path.normcase(str(path)).encode("utf-8")).hexdigest()[:24]
    source={"applicationVersion":"Saved file · rhino3dm "+rhino.__version__,"document":{"id":document_id,"name":path.name,"unitSystem":units},
            "scaleToMetres":scale,"floors":[floor],"diagnostics":[diagnostic("SAVED_FILE_MODE","Reading the saved .3dm file. Unsaved Rhino edits are not included; this is not live model synchronization.")]}
    provenance={"sha256":hashlib.sha256(data).hexdigest(),"sizeBytes":len(data),"mtimeNs":after.st_mtime_ns,"branch":branch}
    if profile is not None:
        from .profiles import validate_profile
        provenance['profile']=validate_profile(profile)
        provenance['branch']=None
    return source,provenance


class SavedFileProvider:
    def __init__(self, filename, branch=DEFAULT_BRANCH, profile=None):
        from .profiles import validate_profile
        self.filename=Path(filename).resolve(); self.branch=branch
        self.profile=validate_profile(profile) if profile is not None else None
        self._lock=threading.Lock(); self._stamp=None; self._source=None; self.provenance=None

    def _read(self):
        if not self._lock.acquire(blocking=False): raise BridgeError("CONNECTOR_BUSY","A saved-model read is already running. Try again shortly.",503)
        try:
            try: stat=self.filename.stat()
            except OSError: raise BridgeError("SAVED_FILE_UNAVAILABLE","The configured saved model is unavailable.",503)
            stamp=(stat.st_size,stat.st_mtime_ns)
            if self._source is None or stamp!=self._stamp:
                source,provenance=read_source(self.filename,self.branch,self.profile)
                self._source,self.provenance,self._stamp=source,provenance,(provenance["sizeBytes"],provenance["mtimeNs"])
            return self._source
        finally: self._lock.release()

    def status(self): return build_status(self._read())
    def snapshot(self, document_id, level_id): return build_snapshot(self._read(),document_id,level_id)
