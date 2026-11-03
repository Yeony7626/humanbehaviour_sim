import copy
import json
from pathlib import Path
import random
import unittest

from .model import BridgeError, build_snapshot, build_status


def fixture():
    return json.loads((Path(__file__).parent / "fixtures/native_floor.json").read_text(encoding="utf-8"))


class ModelTests(unittest.TestCase):
    def test_native_units_ids_and_references(self):
        source = fixture()
        floor = source["floors"][0]
        result = build_snapshot(source, source["document"]["id"], floor["id"])
        plan = result["plan"]
        self.assertEqual(plan["rooms"][1]["polygon"], [[4,0],[10,0],[10,6],[4,6]])
        self.assertEqual(plan["rooms"][1]["capacity"], 2)
        self.assertEqual(plan["obstacles"][0]["id"], floor["layers"]["Furniture"][0]["id"])
        self.assertEqual(plan["obstacles"][0]["height_m"], .75)
        self.assertEqual(plan["targets"][0]["point"], [6.5,1.5])
        self.assertEqual(plan["entrances"][0]["door"], floor["layers"]["Entrances"][0]["id"])
        self.assertEqual(plan["source"], {"kind":"rhino", "file":"Bridge test.3dm"})
        self.assertNotIn("exported_at", plan["source"])

    def test_read_only_deterministic_and_order_independent(self):
        source = fixture()
        before = copy.deepcopy(source)
        one = build_snapshot(source, source["document"]["id"], source["floors"][0]["id"])
        self.assertEqual(source, before)
        randomizer = random.Random(11)
        for items in source["floors"][0]["layers"].values():
            randomizer.shuffle(items)
        two = build_snapshot(source, source["document"]["id"], source["floors"][0]["id"])
        self.assertEqual(one, two)
        source["floors"][0]["layers"]["Furniture"][0]["polygon"][0][0] += 10
        self.assertNotEqual(one["revision"], build_snapshot(source, source["document"]["id"], source["floors"][0]["id"])["revision"])

    def test_document_and_floor_mismatch_are_not_silently_accepted(self):
        source = fixture()
        for document, floor, code in [("wrong",source["floors"][0]["id"],"DOCUMENT_CHANGED"),(source["document"]["id"],"wrong","UNKNOWN_LEVEL")]:
            with self.assertRaises(BridgeError) as caught:
                build_snapshot(source, document, floor)
            self.assertEqual(caught.exception.code, code)

    def test_nonfinite_or_nonhorizontal_rooms_block_snapshot(self):
        for invalid in [float("nan"), 100]:
            source = fixture()
            source["floors"][0]["layers"]["Rooms"][0]["polygon"][0][2] = invalid
            with self.assertRaises(BridgeError) as caught:
                build_snapshot(source, source["document"]["id"], source["floors"][0]["id"])
            self.assertEqual(caught.exception.code, "INVALID_MODEL")

    def test_missing_room_mapping_explained(self):
        source = fixture(); source["floors"] = []
        status = build_status(source)
        self.assertFalse(status["ready"])
        self.assertTrue(any(d["code"] == "NO_MAPPED_FLOORS" for d in status["diagnostics"]))

    def test_concave_furniture_preserved_not_bounding_box(self):
        source = fixture()
        polygon = [[7000,1000,0],[9000,1000,0],[9000,1500,0],[7500,1500,0],[7500,2000,0],[7000,2000,0]]
        source["floors"][0]["layers"]["Furniture"][0]["polygon"] = polygon
        result = build_snapshot(source, source["document"]["id"], source["floors"][0]["id"])
        self.assertEqual(len(result["plan"]["obstacles"][0]["polygon"]), 6)

    def test_raised_native_furniture_keeps_top_and_underside(self):
        source = fixture(); obj = source["floors"][0]["layers"]["Furniture"][0]
        obj["userText"].pop("height_m"); obj.update(height=1800, bottom=1200)
        result = build_snapshot(source, source["document"]["id"], source["floors"][0]["id"])
        self.assertEqual(result["plan"]["obstacles"][0]["height_m"], 1.8)
        self.assertEqual(result["plan"]["obstacles"][0]["bottom_m"], 1.2)

    def test_wrong_floor_targets_and_entrances_are_rejected(self):
        for role, field in [("Targets", "point"), ("Entrances", "line")]:
            source = fixture(); obj = source["floors"][0]["layers"][role][0]
            point = obj[field] if field == "point" else obj[field][0]
            point[2] = 3600
            with self.assertRaises(BridgeError):
                build_snapshot(source, source["document"]["id"], source["floors"][0]["id"])

    def test_inferred_gaps_have_geometry_ids_not_iteration_numbers(self):
        source = fixture(); floor = source["floors"][0]; floor["layers"]["Walls"] = []
        result = build_snapshot(source, source["document"]["id"], floor["id"])
        gaps = [d for d in result["plan"]["doors"] if d.get("kind") == "opening"]
        self.assertEqual(len(gaps), 2)
        self.assertTrue(all(d["id"].startswith("gap-") for d in gaps))
        floor["layers"]["Rooms"].reverse()
        self.assertEqual(result, build_snapshot(source, source["document"]["id"], floor["id"]))

    def test_labels_and_typical_floor_access(self):
        source = fixture(); floor = source["floors"][0]
        floor["name"] = "L01"; floor["userText"] = {"kind":"typical"}; floor["elevation"] = 3600
        for objects in floor["layers"].values():
            for obj in objects:
                for point in obj.get("polygon", obj.get("line", [obj.get("point", [0,0,0])])): point[2] = 3600
        floor["layers"].pop("Entrances")
        floor["layers"]["Stairs"] = [{"id":"stair-id","point":[2000,3000,3600],"userText":{"width_m":"1.2","rise_m":"3.6"}}]
        floor["layers"]["Rooms"][0]["name"] = ""
        floor["layers"]["Labels"] = [{"id":"label-id","point":[2000,3000,3600],"text":"Hallway","userText":{}}]
        result = build_snapshot(source, source["document"]["id"], floor["id"])
        self.assertEqual(result["plan"]["rooms"][0]["label"], "Hallway")
        self.assertEqual(result["plan"]["levels"][0]["elevation_m"], 3.6)
        self.assertEqual(result["plan"]["vertical_links"][0]["stair"], {"width_m":1.2,"rise_m":3.6})


if __name__ == "__main__": unittest.main()
