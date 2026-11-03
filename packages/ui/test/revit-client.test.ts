import { describe, expect, it, vi } from 'vitest';
import { connectionFromLink, NativeClient, validateSnapshot, validateStatus } from '../src/import/native/client';
import { nativeConnection, nativeSnapshot, nativeStatus } from './native-fixture';

const revitProtocol = 'behavior-sim-revit/1';
describe('Revit native connection compatibility', () => {
  it('allows a Revit material capture to take longer than fifteen seconds', async () => {
    vi.useFakeTimers();
    try {
      const respond=(value: unknown)=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
      const request=vi.fn().mockResolvedValueOnce(respond({...nativeStatus(),protocol:revitProtocol,application:'Revit'}))
        .mockImplementationOnce((_url, init)=>new Promise((resolve,reject)=>{
          init.signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));
          setTimeout(()=>resolve(respond({...nativeSnapshot(),protocol:revitProtocol})),25_000);
        }));
      const client=new NativeClient(nativeConnection,request); await client.status();
      const pending=client.snapshot('doc-1','floor-1');
      const assertion=expect(pending).resolves.toMatchObject({snapshot:{protocol:revitProtocol}});
      await vi.advanceTimersByTimeAsync(25_000); await assertion;
    } finally { vi.useRealTimers(); }
  });
  it('pairs a Revit fragment using the same bounded local transport', () => {
    expect(connectionFromLink('http://localhost/?panel=connect#revit=' + encodeURIComponent(JSON.stringify(nativeConnection)))).toEqual(nativeConnection);
  });
  it('whitelists the application and protocol together', () => {
    expect(validateStatus({ ...nativeStatus(), protocol: revitProtocol, application: 'Revit' }).application).toBe('Revit');
    expect(() => validateStatus({ ...nativeStatus(), application: 'Revit' })).toThrow();
    expect(() => validateStatus({ ...nativeStatus(), protocol: revitProtocol })).toThrow();
  });
  it('accepts a Revit review without pretending its source is Rhino', () => {
    const snapshot = { ...nativeSnapshot(), protocol: revitProtocol, document: { ...nativeSnapshot().document, name: 'Office.rvt' } };
    const candidate = validateSnapshot(snapshot, { documentId: 'doc-1', levelId: 'floor-1' });
    expect(candidate.opened?.file).toBe('Office.rvt · Revit');
    expect(candidate.draft.rooms[0].id).toBe('room-native-guid');
  });
  it('rejects a snapshot from a different protocol after pairing', async () => {
    const respond = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
    const request = vi.fn().mockResolvedValueOnce(respond({ ...nativeStatus(), protocol: revitProtocol, application: 'Revit' }))
      .mockResolvedValueOnce(respond(nativeSnapshot()));
    const client = new NativeClient(nativeConnection, request);
    await client.status();
    await expect(client.snapshot('doc-1', 'floor-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
