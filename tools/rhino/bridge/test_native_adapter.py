"""Contract-level Rhino doubles; these do not substitute for a live Rhino check."""
import copy
from types import SimpleNamespace as NS
import unittest

from .native import capture_document
from .model import build_snapshot
from .test_model import fixture


def point(value): return NS(X=value[0], Y=value[1], Z=value[2])


class Curve:
    def __init__(self, points, closed): self.points = points; self.IsClosed = closed
    def TryGetPlane(self, tolerance): return True, NS(Normal=NS(Z=1))
    def TryGetPolyline(self): return True, [point(p) for p in self.points + [self.points[0]]]
    def IsLinear(self, tolerance): return len(self.points) == 2
    @property
    def PointAtStart(self): return point(self.points[0])
    @property
    def PointAtEnd(self): return point(self.points[-1])


class Point:
    def __init__(self, xyz): self.Location = point(xyz)


class TextEntity:
    def __init__(self, xyz, text): self.Plane = NS(Origin=point(xyz)); self.PlainText = text


class Extrusion:
    ProfileCount = 1
    IsMiteredAtStart = False
    IsMiteredAtEnd = False
    PathTangent = NS(X=0, Y=0, Z=1)
    PathStart = NS(Z=1200)
    PathEnd = NS(Z=1800)
    def Profile3d(self, index, parameter):
        return Curve([[7000,1000,1200],[9000,1000,1200],[9000,2000,1200],[7000,2000,1200]], True)


class Attributes:
    def __init__(self, index=0, name="", user_text=None):
        self.LayerIndex, self.Name, self.user_text = index, name, user_text or {}
    def GetUserStrings(self):
        class Strings(dict):
            @property
            def AllKeys(self): return list(self)
        return Strings(self.user_text)


class Object:
    def __init__(self, object_id, geometry, attrs): self.Id, self.Geometry, self.Attributes = object_id, geometry, attrs
    def DuplicateGeometry(self): return copy.deepcopy(self.Geometry)


class ObjectTable:
    def __init__(self, objects): self.objects = objects; self.settings = None
    def GetObjectList(self, settings): self.settings = settings; return list(self.objects)


def model():
    source = fixture(); floor = source["floors"][0]
    root = Attributes(name="L00", user_text={"kind":"ground"})
    root.Id, root.FullPath, root.IsDeleted = floor["id"], "L00", False
    layers = [root]; objects = []
    for role, entries in floor["layers"].items():
        layer = Attributes(name=role); layer.Id, layer.FullPath, layer.IsDeleted = "layer-"+role, "L00::"+role, False
        layers.append(layer)
        for entry in entries:
            geometry = Curve(entry["polygon"], True) if "polygon" in entry else Curve(entry["line"], False) if "line" in entry else Point(entry["point"])
            objects.append(Object(entry["id"], geometry, Attributes(len(layers)-1, entry.get("name", ""), entry.get("userText", {}))))
    doc = NS(ModelUnitSystem="Millimeters", RuntimeSerialNumber=42, Name="Bridge test.3dm", Layers=layers, Objects=ObjectTable(objects))
    Rhino = NS(RhinoMath=NS(UnitScale=lambda _from, _to:.001), UnitSystem=NS(Meters="Meters"), RhinoApp=NS(Version="8.test"),
               DocObjects=NS(ObjectEnumeratorSettings=NS, ActiveSpace=NS(ModelSpace=1), InstanceObject=type("InstanceObject", (), {})),
               Geometry=NS(Curve=Curve, Point=Point, TextEntity=TextEntity, Extrusion=Extrusion))
    return doc, Rhino


class NativeAdapterTests(unittest.TestCase):
    def test_explicit_document_native_ids_units_and_no_mutation(self):
        doc, Rhino = model(); before = copy.deepcopy(doc.Objects.objects)
        detached = capture_document(doc, Rhino)
        snapshot = build_snapshot(detached, "rhino-document-42", detached["floors"][0]["id"])
        self.assertEqual(snapshot["plan"]["obstacles"][0]["polygon"], [[7,1],[9,1],[9,2],[7,2]])
        self.assertEqual([obj.Id for obj in before], [obj.Id for obj in doc.Objects.objects])
        self.assertEqual(before[0].Geometry.points, doc.Objects.objects[0].Geometry.points)
        self.assertTrue(doc.Objects.settings.HiddenObjects)
        self.assertFalse(doc.Objects.settings.IdefObjects)
        self.assertEqual(doc.Objects.settings.SpaceFilter, 1)

    def test_general_solids_are_diagnosed_not_boxed(self):
        doc, Rhino = model()
        furniture = next(obj for obj in doc.Objects.objects if obj.Attributes.Name == "Desk north")
        furniture.Geometry = object()
        detached = capture_document(doc, Rhino)
        self.assertEqual(len(detached["floors"][0]["layers"]["Furniture"]), 1)
        issue = detached["floors"][0]["diagnostics"][0]
        self.assertEqual(issue["objectIds"], [furniture.Id]); self.assertEqual(issue["severity"], "warning")
        self.assertIn("not reduced", issue["message"])

    def test_open_room_outlines_block_snapshot(self):
        doc, Rhino = model(); doc.Objects.objects[0].Geometry.IsClosed = False
        detached = capture_document(doc, Rhino)
        self.assertEqual(detached["floors"][0]["diagnostics"][0]["severity"], "error")
        from .model import BridgeError
        with self.assertRaises(BridgeError): build_snapshot(detached, "rhino-document-42", detached["floors"][0]["id"])

    def test_single_profile_vertical_extrusion_uses_measured_heights(self):
        doc, Rhino = model()
        furniture = next(obj for obj in doc.Objects.objects if obj.Attributes.Name == "Desk north")
        furniture.Geometry = Extrusion(); furniture.Attributes.user_text.pop("height_m")
        detached = capture_document(doc, Rhino)
        snapshot = build_snapshot(detached, "rhino-document-42", detached["floors"][0]["id"])
        item = next(item for item in snapshot["plan"]["obstacles"] if item["id"] == furniture.Id)
        self.assertEqual((item["height_m"], item["bottom_m"]), (1.8, 1.2))
        furniture.Geometry.ProfileCount = 2
        detached = capture_document(doc, Rhino)
        self.assertTrue(any(furniture.Id in issue.get("objectIds", []) for issue in detached["floors"][0]["diagnostics"]))

    def test_non_polyline_curve_is_explicitly_approximated_on_copy(self):
        class CurvedOutline(Curve):
            def TryGetPolyline(self): return False, None
            def ToPolyline(self, tolerance, angle, minimum, maximum):
                self.converted = True
                return Curve(self.points, True)
        doc, Rhino = model(); obj = doc.Objects.objects[0]
        obj.Geometry = CurvedOutline(obj.Geometry.points, True)
        detached = capture_document(doc, Rhino)
        self.assertTrue(any(issue["code"] == "CURVE_APPROXIMATED" for issue in detached["floors"][0]["diagnostics"]))
        self.assertFalse(hasattr(obj.Geometry, "converted"))


if __name__ == "__main__": unittest.main()
