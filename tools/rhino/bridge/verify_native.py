"""Optional live read-only verification. Call verify(document) on Rhino's UI thread.

This module does not make a test model. Use a separate prepared fixture document.
It intentionally fails if even non-exported source objects or attributes change.
"""
import hashlib

from .model import build_snapshot, build_status, canonical
from .native import capture_document, _user_text


def _source_objects(document, Rhino, expected_object_count=None):
    settings = Rhino.DocObjects.ObjectEnumeratorSettings()
    settings.NormalObjects = True
    settings.LockedObjects = True
    settings.HiddenObjects = True
    settings.ActiveObjects = True
    # IdefObjects is a filter, not an "also include" flag. With ActiveObjects
    # it can yield zero objects. Enumerate model objects and block definitions
    # separately, then union stable GUIDs so nested/reused objects count once.
    settings.IdefObjects = False
    settings.ReferenceObjects = True
    settings.DeletedObjects = False
    active=list(document.Objects.GetObjectList(settings))
    by_id={str(obj.Id):obj for obj in active}
    definition_ids=set()
    for definition in document.InstanceDefinitions:
        if definition.IsDeleted: continue
        for obj in definition.GetObjects():
            by_id[str(obj.Id)]=obj
            definition_ids.add(str(obj.Id))
    assert by_id, "Source-preservation verification cannot pass with zero source objects."
    if expected_object_count is not None:
        assert len(by_id)==expected_object_count, "Source coverage mismatch: expected %d objects, fingerprinted %d."%(expected_object_count,len(by_id))
    return by_id,{"activeObjects":len(active),"definitionObjects":len(definition_ids),"uniqueObjects":len(by_id)}


def fingerprint(document, expected_object_count=None):
    import Rhino
    by_id,coverage=_source_objects(document,Rhino,expected_object_count)
    options = Rhino.FileIO.SerializationOptions()
    options.RhinoVersion = 8
    options.WriteUserData = True
    objects = []
    for obj in by_id.values():
        attributes = obj.Attributes
        serialized = attributes.ToJSON(options)
        assert serialized == attributes.ToJSON(options), "Source attribute serialization is not stable for %s." % obj.Id
        attributes_hash = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
        exported_attributes = canonical({"name": attributes.Name, "layer": attributes.LayerIndex, "userText": _user_text(attributes)})
        objects.append((str(obj.Id), int(obj.Geometry.DataCRC(0)), attributes_hash, exported_attributes, int(obj.IsSelected(False))))
    objects.sort()
    layers = sorted((str(layer.Id), int(layer.DataCRC(0))) for layer in document.Layers if not layer.IsDeleted)
    return {"serial": int(document.RuntimeSerialNumber), "modified": bool(document.Modified),
            "objects": objects, "layers": layers,"coverage":coverage}


def verify(document, level_id=None, branch=None, expected_object_count=None, profile=None):
    before = fingerprint(document,expected_object_count)
    first = capture_document(document, solid_branch=branch, profile=profile)
    status = build_status(first)
    if not status["ready"]:
        raise AssertionError("The fixture needs a mapped floor with room outlines.")
    level_id = level_id or status["floors"][0]["id"]
    snapshot = build_snapshot(first, status["document"]["id"], level_id)
    repeated = build_snapshot(capture_document(document, solid_branch=branch, profile=profile), status["document"]["id"], level_id)
    after = fingerprint(document,expected_object_count)
    assert before == after, "Native source object IDs, geometry, attributes, layers or dirty state changed."
    assert snapshot == repeated, "Repeated native snapshots were not deterministic."
    return {"passed": True, "sourceObjectCount": len(before["objects"]), "coverage":before["coverage"], "revision": snapshot["revision"],
            "rooms": len(snapshot["plan"]["rooms"]), "furniture": len(snapshot["plan"]["obstacles"]),
            "diagnostics": snapshot["diagnostics"]}

