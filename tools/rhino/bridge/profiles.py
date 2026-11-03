"""Explicit, read-only source selection; no generated geometry or file hashes."""
import copy
from .model import BridgeError

ROLES = {'wall', 'window', 'door-leaf', 'door-frame', 'door-candidate'}


def validate_profile(value):
    if not isinstance(value, dict): raise BridgeError('INVALID_PROFILE', 'A floor selection must be an object.')
    result = copy.deepcopy(value)
    if not all(isinstance(result.get(key), str) and result[key] for key in ('id', 'name')):
        raise BridgeError('INVALID_PROFILE', 'A floor selection needs a stable ID and name.')
    slabs = result.get('slabIds')
    if not isinstance(slabs, list) or not slabs or not all(isinstance(v, str) and v for v in slabs) or len(set(slabs)) != len(slabs):
        raise BridgeError('INVALID_PROFILE', 'Select one or more distinct native slab IDs.')
    for key in ('layerRoles', 'objectRoles'):
        mapping = result.setdefault(key, {})
        if not isinstance(mapping, dict) or any(not isinstance(k, str) or not k or not isinstance(v, str) or v not in ROLES for k, v in mapping.items()):
            raise BridgeError('INVALID_PROFILE', 'Source roles must be explicit supported material roles.')
    if set(slabs) & set(result['objectRoles']):
        raise BridgeError('INVALID_PROFILE', 'A selected slab cannot also be an architectural barrier.')
    assemblies = result.setdefault('doorAssemblies', [])
    if not isinstance(assemblies, list): raise BridgeError('INVALID_PROFILE', 'Door assemblies must be a list.')
    seen = set(); component_ids = set()
    for assembly in assemblies:
        if not isinstance(assembly, dict) or not isinstance(assembly.get('id'), str) or not assembly['id'] or assembly['id'] in seen:
            raise BridgeError('INVALID_PROFILE', 'Door assemblies need distinct stable IDs.')
        seen.add(assembly['id'])
        for key, role in (('leafIds', 'door-leaf'), ('frameIds', 'door-frame')):
            ids = assembly.get(key)
            if not isinstance(ids, list) or not ids or any(not isinstance(v, str) or not v for v in ids):
                raise BridgeError('INVALID_PROFILE', 'Every door assembly needs native leaf and frame IDs.')
            for source_id in ids:
                if source_id in component_ids or result['objectRoles'].get(source_id) != role:
                    raise BridgeError('INVALID_PROFILE', 'Door components need unique, matching explicit source roles.')
                component_ids.add(source_id)
    result.setdefault('kind', 'typical')
    if result['kind'] not in ('ground', 'typical', 'parkade', 'roof'):
        raise BridgeError('INVALID_PROFILE', 'The floor kind is unsupported.')
    return result


# Reviewed source identities from the owner's 0403 model; elevation is always
# measured from the selected slab. A renamed file or unsaved edit is supported.
FINAL_MODEL_LEVEL3 = {
    'id': '3e1f7b2b-cfed-4865-95ae-425b6f2442dd',
    'name': 'Level 3 · structural floor',
    'slabIds': ['3e1f7b2b-cfed-4865-95ae-425b6f2442dd'],
    'kind': 'typical',
    'layerRoles': {
        '3d model::interiorwall': 'wall', '3d model::stud': 'wall',
        '3d model::plywood': 'wall', '3d model::limeplaster': 'wall',
        '3d model::windowshell': 'window', '3d model::windowframe': 'window',
        '3d model::glaz': 'window', '3d model::Layer 01': 'window',
        '3d model::office door': 'door-candidate',
        'facade::Glazing': 'window', 'facade::Glazing::Plaster': 'window',
        'facade::STAIRS::windows': 'window', 'facade::STAIRS::Mullions': 'window',
    },
    'objectRoles': {
        '363ae2ad-149c-440f-9c18-ed8be290c3ee': 'door-frame',
        'e5e06068-41e1-4ed3-b3cd-eb07dd1aeda3': 'door-leaf',
        'bbdd4f32-a9bd-4652-8687-966b3ef7022f': 'door-leaf',
    },
    'doorAssemblies': [{
        'id': '363ae2ad-149c-440f-9c18-ed8be290c3ee',
        'leafIds': ['e5e06068-41e1-4ed3-b3cd-eb07dd1aeda3', 'bbdd4f32-a9bd-4652-8687-966b3ef7022f'],
        'frameIds': ['363ae2ad-149c-440f-9c18-ed8be290c3ee'],
    }],
}
