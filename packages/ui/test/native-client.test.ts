import { describe, expect, it, vi } from 'vitest';
import { NativeClient, NativeConnectionError, connectionFromLink, validateConnection, validateSnapshot, validateStatus } from '../src/import/native/client';
import { nativeConnection, nativeLink, nativeSnapshot, nativeStatus } from './native-fixture';
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
describe('local native connector client', () => {
  it('accepts a fragment pairing link and only a bounded local endpoint', () => {
    expect(connectionFromLink(nativeLink())).toEqual(nativeConnection);
    for (const endpoint of ['https://127.0.0.1:18799', 'http://example.com:18799', 'http://127.0.0.1', 'http://127.0.0.1:18799/execute', 'http://user:pass@127.0.0.1:18799', 'http://127.0.0.1:18799/?token=abc'])
      expect(() => validateConnection({ ...nativeConnection, endpoint })).toThrow(NativeConnectionError);
    expect(() => validateConnection({ ...nativeConnection, token: 'short' })).toThrow();
    expect(() => connectionFromLink('http://localhost:3000/?token=do-not-accept-query')).toThrow();
  });
  it('rejects unsupported protocol, duplicate floors and mismatched documents', () => {
    expect(() => validateStatus({ ...nativeStatus(), protocol: 'other' })).toThrow();
    expect(() => validateStatus({ ...nativeStatus(), floors: [...nativeStatus().floors, ...nativeStatus().floors] })).toThrow();
    expect(() => validateSnapshot(nativeSnapshot(), { documentId: 'other-doc', levelId: 'floor-1' })).toThrow(/document or floor changed/);
  });
  it('loads stable native identities and keeps envelope revisions outside the simulation hash', () => {
    const a = validateSnapshot(nativeSnapshot(), { documentId: 'doc-1', levelId: 'floor-1' });
    const b = validateSnapshot({ ...nativeSnapshot(), revision: 'later-capture' }, { documentId: 'doc-1', levelId: 'floor-1' });
    expect(a.opened!.hash).toBe(b.opened!.hash);
    expect(a.opened!.plan.rooms[0].id).toBe('room-native-guid');
    expect(a.opened!.plan.obstacles[0].id).toBe('furniture-native-guid');
    expect(JSON.stringify(a.opened!.rawPlan)).not.toContain(nativeConnection.token);
    const changed = nativeSnapshot(); (changed.plan as ReturnType<typeof import('./native-fixture').nativeRawPlan>).rooms[0].capacity = 3;
    expect(validateSnapshot(changed, { documentId: 'doc-1', levelId: 'floor-1' }).opened!.hash).not.toBe(a.opened!.hash);
  });
  it('rejects invalid geometry and native error diagnostics before producing an import', () => {
    const invalid = nativeSnapshot(); (invalid.plan as { rooms: unknown[] }).rooms = [];
    expect(() => validateSnapshot(invalid, { documentId: 'doc-1', levelId: 'floor-1' })).toThrow();
    expect(() => validateSnapshot({ ...nativeSnapshot(), diagnostics: [{ severity: 'error', code: 'BAD_ROOM', message: 'Close the room outline.' }] }, { documentId: 'doc-1', levelId: 'floor-1' })).toThrow('Close the room outline.');
  });
  it('stages a source upper floor with no access as a draft, never a fabricated runnable plan', () => {
    const snapshot = nativeSnapshot(), raw = snapshot.plan as ReturnType<typeof import('./native-fixture').nativeRawPlan>;
    raw.levels[0].kind = 'typical'; raw.levels[0].elevation_m = 9; raw.entrances = []; raw.doors = [];
    const result = validateSnapshot(snapshot, { documentId: 'doc-1', levelId: 'floor-1' });
    expect(result.opened).toBeNull(); expect(result.draft.vertical_links).toEqual([]); expect(result.draft.entrances).toEqual([]);
    expect(result.draft.levels[0].kind).toBe('typical');
  });
  it('uses authenticated fixed endpoints without redirecting or persisting credentials', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(nativeStatus())).mockResolvedValueOnce(response(nativeSnapshot()));
    const client = new NativeClient(nativeConnection, request);
    await client.status(); await client.snapshot('doc-1', 'floor-1');
    expect(request.mock.calls[0][0]).toBe(nativeConnection.endpoint + '/v1/status');
    expect(request.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store', headers: { Authorization: `Bearer ${nativeConnection.token}` } });
    expect(JSON.parse(request.mock.calls[1][1]!.body as string)).toEqual({ documentId: 'doc-1', levelId: 'floor-1' });
  });
  it('surfaces disconnected, oversized, unauthorized and timed-out responses', async () => {
    await expect(new NativeClient(nativeConnection, vi.fn().mockRejectedValue(new TypeError('network failure'))).status()).rejects.toMatchObject({ code: 'DISCONNECTED' });
    const huge = new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': String(17 * 1024 * 1024) } });
    await expect(new NativeClient(nativeConnection, vi.fn().mockResolvedValue(huge)).status()).rejects.toMatchObject({ code: 'TOO_LARGE' });
    await expect(new NativeClient(nativeConnection, vi.fn().mockResolvedValue(response({ error: { code: 'AUTH', message: 'Pair again.' } }, 401))).status()).rejects.toMatchObject({ code: 'AUTH' });
    const stalled: typeof fetch = (_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
    await expect(new NativeClient(nativeConnection, stalled, 5).status()).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
  it('does not accept a late response after cancellation', async () => {
    let finish!: (response: Response) => void;
    const request: typeof fetch = () => new Promise(resolve => { finish = resolve; });
    const controller = new AbortController(), pending = new NativeClient(nativeConnection, request).status(controller.signal);
    controller.abort(); finish(response(nativeStatus()));
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
