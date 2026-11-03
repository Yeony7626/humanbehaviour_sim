import { NATIVE_PROTOCOL, type NativeSnapshot, type NativeStatus } from '../src/import/native/client';
export const nativeConnection = { endpoint: 'http://127.0.0.1:18799', token: 'test-only-local-token-12345678901234567890' };
export const nativeRawPlan = () => ({
  schema_version: '1.0', id: 'native-test', name: 'Test floor', source: { kind: 'rhino', file: 'Test.3dm' }, units: 'm', frame: 'rhino-world-xy-zup',
  levels: [{ id: 'floor-1', name: 'Ground', elevation_m: 0, kind: 'ground' }],
  rooms: [{ id: 'room-native-guid', level: 'floor-1', label: 'Office', tag: 'open-plan', capacity: 2, polygon: [[0,0],[10,0],[10,6],[0,6]] }],
  doors: [{ id: 'door-native-guid', level: 'floor-1', segment: [[0,2],[0,3]] }],
  entrances: [{ id: 'entry-native-guid', level: 'floor-1', door: 'door-native-guid', kind: 'street', arrival_share: 1 }],
  targets: [{ id: 'target-native-guid', level: 'floor-1', room: 'room-native-guid', type: 'desk', assignment: 'assigned', point: [3,3] }],
  obstacles: [{ id: 'furniture-native-guid', level: 'floor-1', polygon: [[5,2],[6,2],[6,3],[5,3]], height_m: .75 }],
  zones: [], service_points: [], vertical_links: [],
});
export const nativeStatus = (): NativeStatus => ({ protocol: NATIVE_PROTOCOL, application: 'Rhino', applicationVersion: '8.0',
  document: { id: 'doc-1', name: 'Test.3dm', unitSystem: 'Millimeters' },
  floors: [{ id: 'floor-1', name: 'Ground', elevationM: 0, roomCount: 1, furnitureCount: 1 }], ready: true, diagnostics: [] });
export const nativeSnapshot = (): NativeSnapshot => ({ protocol: NATIVE_PROTOCOL, document: nativeStatus().document, levelId: 'floor-1', revision: 'revision-1', plan: nativeRawPlan(), diagnostics: [] });
export const nativeLink = () => `http://localhost:3000/?panel=connect#rhino=${encodeURIComponent(JSON.stringify(nativeConnection))}`;
