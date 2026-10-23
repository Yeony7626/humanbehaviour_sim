"""P6 step-1 gate: analyzer.open_lines_become_openings (spec §13 P6 "Thresholds, grade levels, exits, counting lines,
import", owner 2026-10-22, D1-D10, step 1; contract §11.3 "Rhino analyzer"; §15.8 0.3 m minimum inferred opening, A).

Run from the repository root:  python -m unittest tools/rhino/test_thresholds.py   (Python 3, standard library only;
on Windows `py -3 -m unittest tools/rhino/test_thresholds.py`).
Gate-author file (test agent): the coding agent builds tools/rhino/thresholds.py against it and may not edit it or
fixtures/rhino/*.

API assumed (recorded in the gate-author report; input format in fixtures/rhino/threshold-lines.json meta.format):
  thresholds.analyze(doc) -> {"levels": [{id, elevation_m, kind, grade?}], "doors": [entry, ...], "count_lines": [...]}
  - a Doors-layer line -> a door entry with NO "kind" (as today); Openings / Glazed / HalfWalls / Steps / Ramps lines ->
    kind opening / glazed / half / steps / ramp, with their user-text fields as numbers (height_m; rise_m, length_m);
    an entry from a layer line keeps the line's id;
  - with a Walls layer on the level: every maximal stretch of boundary shared by two room curves that lies within
    epsilon of no wall line and no threshold line, longer than 0.3 m, -> an entry with kind "opening" (any unused id);
    with no Walls layer nothing is inferred;
  - a level whose user text has grade=true -> "grade": true; the GROUND set keeps giving kind "ground".
"""
import json
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
FIXTURE = os.path.join(HERE, "..", "..", "fixtures", "rhino", "threshold-lines.json")

_before = set(sys.modules)
import thresholds  # noqa: E402  (the module under test; must import without Rhino)
_loaded = set(sys.modules) - _before


def _close(a, b, tol):
    return math.hypot(a[0] - b[0], a[1] - b[1]) <= tol


def _same_segment(a, b, tol):
    """Unordered ends within tol."""
    return (_close(a[0], b[0], tol) and _close(a[1], b[1], tol)) or (_close(a[0], b[1], tol) and _close(a[1], b[0], tol))


class AnalyzerThresholds(unittest.TestCase):
    def setUp(self):
        with open(FIXTURE, encoding="utf-8") as f:
            self.doc = json.load(f)
        self.meta = self.doc["meta"]
        self.out = thresholds.analyze(json.loads(json.dumps(self.doc)))

    def test_open_lines_become_openings(self):
        """analyzer.open_lines_become_openings"""
        # Standard library only, testable outside Rhino.
        top = {m.split(".")[0] for m in _loaded}
        self.assertNotIn("rhinoscriptsyntax", top)
        stdlib = getattr(sys, "stdlib_module_names", None)
        if stdlib is not None:
            foreign = sorted(m for m in top if m not in stdlib and m != "thresholds" and not m.startswith("_"))
            self.assertEqual(foreign, [], "thresholds.py imports only the standard library")

        doors = self.out["doors"]
        expected = self.meta["doors"]
        tol = self.meta["endpoint_tolerance_m"]
        self.assertEqual(len(doors), len(expected), "exactly meta.doors: %r" % (doors,))
        ids = [d.get("id") for d in doors]
        self.assertTrue(all(isinstance(i, str) and i for i in ids), "every entry has an id")
        self.assertEqual(len(set(ids)), len(ids), "ids are unique")

        # Layer lines: by id, exactly as drawn; Doors-layer lines carry no kind.
        layer = [e for e in expected if not e.get("inferred")]
        for e in layer:
            got = [d for d in doors if d.get("id") == e["id"]]
            self.assertEqual(len(got), 1, "entry %s emitted once" % e["id"])
            g = got[0]
            self.assertEqual(g.get("level"), e["level"], e["id"])
            self.assertTrue(_same_segment(g["segment"], e["segment"], 1e-9), "%s segment %r" % (e["id"], g["segment"]))
            want = {k: v for k, v in e.items() if k not in ("id", "level", "segment")}
            have = {k: v for k, v in g.items() if k not in ("id", "level", "segment")}
            self.assertEqual(sorted(have), sorted(want), "%s fields %r" % (e["id"], have))
            if "kind" not in e:
                self.assertNotIn("kind", g, "Doors-layer line %s has no kind" % e["id"])
            for k, v in want.items():
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    self.assertIsInstance(have[k], (int, float), "%s.%s is a number" % (e["id"], k))
                    self.assertAlmostEqual(have[k], v, places=9, msg="%s.%s" % (e["id"], k))
                else:
                    self.assertEqual(have[k], v, "%s.%s" % (e["id"], k))

        # Inferred openings: exactly the hand stretches (> 0.3 m, unwalled, shared), ends within eps; nothing else.
        layer_ids = {e["id"] for e in layer}
        inferred = [d for d in doors if d.get("id") not in layer_ids]
        want_inf = [e for e in expected if e.get("inferred")]
        self.assertEqual(len(inferred), len(want_inf), "inferred openings: %r" % (inferred,))
        unmatched = list(inferred)
        for e in want_inf:
            m = [d for d in unmatched if d.get("level") == e["level"] and _same_segment(d["segment"], e["segment"], tol + 1e-9)]
            self.assertEqual(len(m), 1, "inferred opening %r on %s: %r" % (e["segment"], e["level"], inferred))
            d = m[0]
            unmatched.remove(d)
            self.assertEqual(d.get("kind"), "opening")
            self.assertEqual(sorted(k for k in d if k not in ("id", "level", "segment")), ["kind"], "inferred entry fields %r" % (d,))
        # Without a Walls layer, no inferred opening (L01's uncovered 6 m shared stretch stays a wall).
        self.assertEqual([d for d in inferred if d.get("level") == "L01"], [])

        # Levels: grade=true -> grade: true; the GROUND set -> kind ground; no grade written otherwise.
        lv = {l["id"]: l for l in self.out["levels"]}
        self.assertEqual(sorted(lv), [l["id"] for l in self.meta["levels"]])
        for e in self.meta["levels"]:
            g = lv[e["id"]]
            self.assertEqual(g.get("kind"), e["kind"], e["id"])
            self.assertAlmostEqual(g.get("elevation_m"), e["elevation_m"], places=9)
            if "grade" in e:
                self.assertIs(g.get("grade"), e["grade"], e["id"])
            else:
                self.assertNotIn("grade", g, "%s: grade only from the layer's user text" % e["id"])


if __name__ == "__main__":
    unittest.main()
