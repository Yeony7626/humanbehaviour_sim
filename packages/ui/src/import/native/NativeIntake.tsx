import {NativeDiagnostics} from './NativeDiagnostics';
import { useEffect, useRef, useState } from 'react';
import type { OpenedPlan } from '../OpenPlan';
import { NativeReview } from './NativeReview';
import { NativeClient, connectionFromLink, consumeConnectionFragment, type NativeCandidate, type NativeConnection, type NativeStatus } from './client';
import { disconnectNative, nativeSession, rememberNativeSession } from './session';
import './native-intake.css';

export function NativeIntake({ onOpen, onCancel, onPdf }: {
  onOpen: (plan: OpenedPlan) => void | Promise<void>; onCancel: () => void; onPdf: () => void;
}) {
  const [link, setLink] = useState(''), [status, setStatus] = useState<NativeStatus | null>(null), [floorId, setFloorId] = useState('');
  const [candidate, setCandidate] = useState<NativeCandidate | null>(null);
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const client = useRef<NativeClient | null>(null), pending = useRef<AbortController | null>(null), sequence = useRef(0);
  const errorRef = useRef<HTMLDivElement>(null);
  const begin = (message: string) => {
    pending.current?.abort(); const controller = new AbortController(), request = ++sequence.current;
    pending.current = controller; setBusy(message); setError(''); setNotice(''); return { controller, request };
  };
  const connect = async (connection: NativeConnection) => {
    const { controller, request } = begin('Connecting to your model…');
    setCandidate(null); setStatus(null);
    try {
      const next = new NativeClient(connection), received = await next.status(controller.signal);
      if (request !== sequence.current) return;
      client.current = next; setStatus(received);
      const previous = nativeSession(), selection = received.document.id === previous?.documentId && received.floors.some(f => f.id === previous.levelId) ? previous.levelId! : received.floors[0]?.id ?? '';
      setFloorId(selection); setLink('');
      rememberNativeSession({ connection, documentId: received.document.id, levelId: selection,
        ...(previous?.documentId === received.document.id ? { lastHash: previous.lastHash } : {}) });
    } catch (failure) {
      if (request === sequence.current && (failure as Error).name !== 'AbortError') { client.current = null; setError((failure as Error).message); }
    } finally { if (request === sequence.current) setBusy(''); }
  };
  useEffect(() => {
    document.title = 'Connect a model · behavior-sim';
    try { const connection = consumeConnectionFragment() ?? nativeSession()?.connection; if (connection) void connect(connection); }
    catch (failure) { setError((failure as Error).message); }
    return () => { ++sequence.current; pending.current?.abort(); };
    // A launch fragment is deliberately consumed once. Subsequent pairing is an explicit action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const pair = () => { try { void connect(connectionFromLink(link)); } catch (failure) { setLink(''); setError((failure as Error).message); } };
  const sync = async () => {
    if (!client.current || !status || !floorId) return;
    const { controller, request } = begin('Syncing the selected floor…');
    setCandidate(null);
    try {
      const next = await client.current.snapshot(status.document.id, floorId, controller.signal);
      if (request !== sequence.current) return;
      setCandidate(next);
      const previous = nativeSession();
      setNotice(previous?.lastHash === next.sourceHash ? 'The model is unchanged since the last opened snapshot.' : 'Snapshot ready. Review this floor before running.');
      if (previous) rememberNativeSession({ ...previous, levelId: floorId });
    } catch (failure) { if (request === sequence.current && (failure as Error).name !== 'AbortError') setError((failure as Error).message); }
    finally { if (request === sequence.current) setBusy(''); }
  };
  const cancelRequest = () => { ++sequence.current; pending.current?.abort(); setBusy(''); setNotice('Sync cancelled. Your open plan has not changed.'); };
  const disconnect = () => {
    cancelRequest(); disconnectNative(); client.current = null; setStatus(null); setCandidate(null); setNotice('Disconnected. Saved plans remain available in the studio.');
  };
  const open = async (opened: OpenedPlan) => {
    if (!candidate || busy) return;
    setBusy('Opening your floor…'); setError('');
    try {
      await onOpen(opened);
      const previous = nativeSession(); if (previous) rememberNativeSession({ ...previous, lastHash: candidate.sourceHash });
    } catch { setError('The floor could not be opened. Your previous plan is still available. Try again.'); }
    finally { setBusy(''); }
  };
  return <div className="native-intake">
    <header className="native-header"><button className="native-brand" onClick={onCancel}>behavior-sim<span>.</span></button><button onClick={onCancel}>Back</button></header>
    <main className="native-main">
      <div className="native-heading"><h1>{status ? 'Your model, ready to review.' : 'Connect your model.'}</h1><p>Model in Rhino or Revit. Simulate and review here.</p></div>
      {error && <div className="native-error" role="alert" tabIndex={-1} ref={errorRef}><strong>Connection needs attention</strong><p>{error}</p><span>Your open plan has not changed.</span></div>}
      {!status ? <section className="native-pair" aria-label="Connect to Rhino or Revit">
        <p>Start the behavior-sim connector in Rhino or Revit, then paste its connection link. The connector reads your model without changing it.</p>
        <form onSubmit={event => { event.preventDefault(); pair(); }}><label>Model connection link<input type="password" value={link} autoComplete="off" spellCheck={false} onChange={event => setLink(event.target.value)} placeholder="Paste the link from your connector" /></label><button className="native-primary" disabled={!link.trim() || !!busy}>Connect model</button></form>
        <details className="native-setup"><summary>First-time setup</summary><p>Revit 2026: launch with the local connector using tools/revit/start.ps1, then paste its link. Choose a level and phase before syncing. Rhino 8 setup:</p><ol><li>Open your model in Rhino 8.</li><li>Open <code>tools/rhino/bridge/start.py</code> from the behavior-sim folder in Rhino’s ScriptEditor and run it with Python 3.</li><li>Copy the connection link it displays. Keep Rhino and the connector running.</li></ol><p>The initial connector reads named floor layers such as Rooms, Doors and Furniture. Missing room outlines or unsupported objects will be listed for correction.</p><p>Use this website’s address when starting the connector: <code>{window.location.origin}</code></p></details>
        <button className="native-text-button" onClick={onPdf}>Open a PDF or plan file instead</button>
      </section> : <>
        <section className="native-connection" aria-label={`${status.application} connection`}><div><strong>{status.document.name}</strong><span>{status.application} {status.applicationVersion} · model units: {status.document.unitSystem}</span></div><button onClick={disconnect} disabled={!!busy}>Disconnect</button></section>
        <NativeDiagnostics items={status.diagnostics}/>
        {!status.floors.length ? <section className="native-empty"><h2>No floor definitions found.</h2><p>Check room definitions and the selected level and phase in your model, then refresh. A floor also needs doors and arrival access.</p><button onClick={() => client.current && void connect(client.current.connection)} disabled={!!busy}>Refresh connection</button></section>
          : <section className="native-floor-controls" aria-label="Choose a floor"><label>Floor<select value={floorId} disabled={!!busy} onChange={event => { setFloorId(event.target.value); setCandidate(null); setError(''); setNotice(''); }}>{status.floors.map(floor => <option key={floor.id} value={floor.id}>{floor.name} · {floor.roomCount} {status.application === 'Revit' ? 'native rooms' : 'rooms'}</option>)}</select></label><button className="native-primary" onClick={() => void sync()} disabled={!!busy || !status.ready || !floorId}>Sync floor</button><button onClick={() => client.current && void connect(client.current.connection)} disabled={!!busy}>Refresh connection</button></section>}
        {candidate && <NativeReview candidate={candidate} captureVersion={status?.captureVersion} busy={!!busy} onOpen={opened => void open(opened)} aiSend={client.current ? request => client.current!.aiRead(request) : undefined} />}
      </>}
      <div className="native-feedback" aria-live="polite">{busy || notice}{busy && !busy.startsWith('Opening') && <button onClick={cancelRequest}>Cancel</button>}</div>
    </main>
  </div>;
}
