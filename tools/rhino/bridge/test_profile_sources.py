"""Real saved geometry checks for explicit material-layer floor selection."""
import copy
import hashlib
import inspect
import math
from pathlib import Path
import sys
import tempfile
import unittest

deps = Path(__file__).resolve().parents[3] / '.playwright-mcp/native-connection/python-deps'
if deps.exists(): sys.path.insert(0, str(deps))
import rhino3dm as r
from .model import BridgeError
from .saved_file import read_source
from .profiles import validate_profile


class ProfileSourcesTests(unittest.TestCase):
    def setUp(self):
        self.model = r.File3dm()
        self.model.Settings.ModelUnitSystem = r.UnitSystem.Meters
        self.model.Settings.ModelAbsoluteTolerance = .000001
        self.layers = {}
        for name in ('slabs', 'material', 'windows', 'doors', 'unrelated'):
            layer = r.Layer(); layer.Name = name
            self.layers[name] = self.model.Layers.Add(layer)
        self.slab = self.box('slabs', (0, 0, 7.7), (10, 8, 8))
        self.wall = self.box('material', (4.8, 0, 8), (5.2, 8, 11))
        self.profile = {'id': self.slab, 'name': 'Level 3', 'slabIds': [self.slab],
                        'layerRoles': {'material': 'wall', 'windows': 'window', 'doors': 'door-candidate'},
                        'objectRoles': {}, 'doorAssemblies': []}

    def box(self, layer, low, high):
        attrs = r.ObjectAttributes(); attrs.LayerIndex = self.layers[layer]
        box = r.BoundingBox(r.Point3d(*low), r.Point3d(*high))
        return str(self.model.Objects.AddBrep(r.Brep.CreateFromBoundingBox(box), attrs))

    def read(self, profile=None):
        self.assertIn('profile', inspect.signature(read_source).parameters)
        folder = Path(__file__).parent
        with tempfile.NamedTemporaryFile(dir=folder, suffix='.3dm', delete=False) as file:
            filename = Path(file.name)
        try:
            self.assertTrue(self.model.Write(str(filename), 8))
            before = hashlib.sha256(filename.read_bytes()).hexdigest()
            result = read_source(filename, profile=profile or self.profile)
            self.assertEqual(before, hashlib.sha256(filename.read_bytes()).hexdigest())
            return result
        finally:
            self.assertEqual(filename.resolve().parent, folder.resolve())
            filename.unlink(missing_ok=True)

    def test_selects_only_requested_slab_and_actual_material_sections(self):
        self.box('slabs', (0, 0, 10.7), (10, 8, 11))
        self.box('unrelated', (1, 1, 8), (9, 7, 10))
        source, provenance = self.read()
        floor = source['floors'][0]; data = floor['sectionData']
        self.assertEqual(floor['id'], self.slab)
        self.assertEqual(data['elevationM'], 8)
        self.assertAlmostEqual(data['toleranceM'], .000001)
        self.assertEqual({o['id'] for o in data['objects']}, {self.slab, self.wall})
        self.assertTrue(all(o['isSolid'] for o in data['objects']))
        self.assertEqual(provenance['profile']['slabIds'], [self.slab])

    def test_unknown_required_object_and_unclassified_crossing_door_fail(self):
        missing = copy.deepcopy(self.profile); missing['objectRoles']['missing-guid'] = 'wall'
        with self.assertRaises(BridgeError) as error: self.read(missing)
        self.assertEqual(error.exception.code, 'PROFILE_OBJECT_MISSING')
        door = self.box('doors', (2, 2, 8), (2.1, 3, 10))
        with self.assertRaises(BridgeError) as error: self.read()
        self.assertEqual(error.exception.code, 'UNCLASSIFIED_DOOR_COMPONENT')
        self.assertIn(door, error.exception.details)

    def test_open_native_surface_segments_are_retained_for_kernel_audit(self):
        attrs = r.ObjectAttributes(); attrs.LayerIndex = self.layers['windows']
        box = r.Brep.CreateFromBoundingBox(r.BoundingBox(r.Point3d(1, 1, 8), r.Point3d(2, 2, 10)))
        source_id = str(self.model.Objects.AddBrep(box.Faces[0].DuplicateFace(False), attrs))
        source, _ = self.read()
        item = next(o for o in source['floors'][0]['sectionData']['objects'] if o['id'] == source_id)
        self.assertFalse(item['isSolid'])
        self.assertTrue(item['segments'])

    def test_crossing_polyline_retains_exact_plane_points_for_kernel_audit(self):
        attrs = r.ObjectAttributes(); attrs.LayerIndex = self.layers['windows']
        curve = r.PolylineCurve([r.Point3d(1, 2, 8), r.Point3d(3, 2, 10)])
        source_id = str(self.model.Objects.AddCurve(curve, attrs))
        source, _ = self.read()
        guides = source['floors'][0]['sectionData']['guides']
        self.assertEqual(len(guides), 1)
        self.assertEqual(guides[0]['id'], source_id)
        self.assertEqual(guides[0]['segments'], [])
        self.assertAlmostEqual(guides[0]['points'][0][0], 2.2)
        self.assertAlmostEqual(guides[0]['points'][0][1], 2)

    def test_two_placed_blocks_keep_distinct_paths_and_transformed_sections(self):
        geometry = r.Brep.CreateFromBoundingBox(r.BoundingBox(r.Point3d(0, 0, 0), r.Point3d(.2, 1, 2)))
        attrs = r.ObjectAttributes(); attrs.LayerIndex = self.layers['windows']
        index = self.model.InstanceDefinitions.Add('window', '', '', '', r.Point3d(0, 0, 0), (geometry,), (attrs,))
        definition = list(self.model.InstanceDefinitions)[index]
        roots = []
        for x in (1, 7):
            instance = r.InstanceReference(definition.Id, r.Transform.Translation(x, 1, 8))
            roots.append(str(self.model.Objects.AddInstanceObject(instance, attrs)))
        source, _ = self.read()
        windows = [o for o in source['floors'][0]['sectionData']['objects'] if o['role'] == 'window']
        self.assertEqual(len(windows), 2)
        self.assertEqual({o['id'].split('/')[0] for o in windows}, set(roots))
        self.assertEqual(len({o['id'] for o in windows}), 2)
        self.assertEqual(sorted(round(min(p[0] for seg in o['segments'] for p in seg), 5) for o in windows), [1, 7])

    def test_nested_rotated_instance_uses_composed_transform_without_source_edits(self):
        geometry = r.Brep.CreateFromBoundingBox(r.BoundingBox(r.Point3d(0, 0, 0), r.Point3d(.2, 1, 2)))
        attrs = r.ObjectAttributes(); attrs.LayerIndex = self.layers['windows']
        index = self.model.InstanceDefinitions.Add('base', '', '', '', r.Point3d(0, 0, 0), (geometry,), (attrs,))
        base = list(self.model.InstanceDefinitions)[index]
        rotation = r.Transform.Rotation(math.pi / 2, r.Vector3d(0, 0, 1), r.Point3d(0, 0, 0))
        child = r.InstanceReference(base.Id, rotation)
        nested_index = self.model.InstanceDefinitions.Add('nested', '', '', '', r.Point3d(0, 0, 0), (child,), (attrs,))
        nested = list(self.model.InstanceDefinitions)[nested_index]
        placed = r.InstanceReference(nested.Id, r.Transform.Translation(3, 2, 8))
        root = str(self.model.Objects.AddInstanceObject(placed, attrs))
        source, _ = self.read()
        windows = [o for o in source['floors'][0]['sectionData']['objects'] if o['role'] == 'window']
        self.assertEqual(len(windows), 1)
        self.assertEqual(windows[0]['id'].split('/')[0], root)
        self.assertEqual(len(windows[0]['id'].split('/')), 3)
        points = [p for segment in windows[0]['segments'] for p in segment]
        self.assertAlmostEqual(min(p[0] for p in points), 2)
        self.assertAlmostEqual(max(p[0] for p in points), 3)
        self.assertAlmostEqual(min(p[1] for p in points), 2)
        self.assertAlmostEqual(max(p[1] for p in points), 2.2)

    def test_malformed_profile_values_return_profile_errors(self):
        for update in ({'slabIds': [{}]}, {'layerRoles': {'material': {}}}, {'objectRoles': {'source': []}}):
            with self.subTest(update=update):
                with self.assertRaises(BridgeError) as error:
                    validate_profile({**self.profile, **update})
                self.assertEqual(error.exception.code, 'INVALID_PROFILE')

    def test_tolerance_above_one_millimetre_is_rejected_before_reconstruction(self):
        self.model.Settings.ModelAbsoluteTolerance = .005
        with self.assertRaises(BridgeError) as error: self.read()
        self.assertEqual(error.exception.code, 'INVALID_MODEL_TOLERANCE')


if __name__ == '__main__': unittest.main()
