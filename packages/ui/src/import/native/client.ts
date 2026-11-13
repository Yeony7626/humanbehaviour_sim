import { importPlanText, errorLine } from '../importPlan';
import type { OpenedPlan } from '../OpenPlan';
import { hashOf } from '@behavior-sim/sim-core';
import { readNativeDraft, type NativeDraft } from './review';

export const NATIVE_PROTOCOL = 'behavior-sim-rhino/1';
export const REVIT_PROTOCOL = 'behavior-sim-revit/1';
type NativeProtocol = typeof NATIVE_PROTOCOL | typeof REVIT_PROTOCOL;
export const nativeApplication = (protocol: NativeProtocol) => protocol === REVIT_PROTOCOL ? 'Revit' : 'Rhino';
export interface NativeConnection { endpoint: string; token: string }
export interface NativeDocument { id: string; name: string; unitSystem: string }
export interface NativeDiagnostic { severity: 'warning' | 'error'; code: string; message: string; objectIds?: string[] }
export interface NativeFloor { id: string; name: string; elevationM: number; roomCount: number; furnitureCount: number }
export interface NativeStatus {
  protocol: NativeProtocol; application: 'Rhino' | 'Revit'; applicationVersion: string;
  captureVersion?: number;
  document: NativeDocument; floors: NativeFloor[]; ready: boolean; diagnostics: NativeDiagnostic[];
}
export interface NativeSnapshot {
  protocol: NativeProtocol; document: NativeDocument; levelId: string; revision: string;
  plan: unknown; diagnostics: NativeDiagnostic[];
}
export interface NativeCandidate { snapshot: NativeSnapshot; draft: NativeDraft; sourceHash: string; opened: OpenedPlan | null }
export class NativeConnectionError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = 'NativeConnectionError'; }
}
const invalid = (message = 'The connector returned an unreadable response. Restart the model connector and reconnect.'): never => {
  throw new NativeConnectionError('INVALID_RESPONSE', message);
};
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 4096;
const integer = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

export function validateConnection(value: unknown): NativeConnection {
  if (!object(value) || !string(value.endpoint) || typeof value.token !== 'string' || !/^[A-Za-z0-9_-]{32,256}$/.test(value.token))
    throw new NativeConnectionError('INVALID_PAIRING', 'Paste the complete connection link shown by the model connector.');
  let url: URL;
  try { url = new URL(value.endpoint); } catch { throw new NativeConnectionError('INVALID_ENDPOINT', 'The local connector address is not valid.'); }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.port || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname))
    throw new NativeConnectionError('INVALID_ENDPOINT', 'Use the local connection link from your modeling application on this computer.');
  return { endpoint: url.origin, token: value.token };
}

export function connectionFromLink(link: string): NativeConnection {
  try {
    const url = new URL(link);
    const fragment = new URLSearchParams(url.hash.slice(1));
    if (fragment.has('rhino') && fragment.has('revit')) throw new Error('Ambiguous pairing');
    const data = fragment.get('rhino') ?? fragment.get('revit');
    if (!data) throw new Error('missing pairing');
    return validateConnection(JSON.parse(data));
  } catch (error) {
    if (error instanceof NativeConnectionError) throw error;
    throw new NativeConnectionError('INVALID_PAIRING', 'Paste the complete connection link shown by the model connector.');
  }
}

/** Consume a one-time launch fragment before displaying any model information. */
export function consumeConnectionFragment(): NativeConnection | null {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (!fragment.has('rhino') && !fragment.has('revit')) return null;
  const link = url.href;
  fragment.delete('rhino'); fragment.delete('revit'); url.hash = fragment.toString();
  window.history.replaceState(window.history.state, '', url);
  return connectionFromLink(link);
}

function documentOf(value: unknown): NativeDocument {
  if (!object(value) || !string(value.id) || !string(value.name) || !string(value.unitSystem)) return invalid();
  return { id: value.id, name: value.name, unitSystem: value.unitSystem };
}
function diagnosticsOf(value: unknown): NativeDiagnostic[] {
  if (!Array.isArray(value) || value.length > 5000) return invalid();
  return value.map(row => {
    if (!object(row) || !['warning', 'error'].includes(row.severity as string) || !string(row.code) || !string(row.message) ||
      row.objectIds !== undefined && (!Array.isArray(row.objectIds) || row.objectIds.length > 10000 || !row.objectIds.every(string))) return invalid();
    return { severity: row.severity as NativeDiagnostic['severity'], code: row.code as string, message: row.message as string,
      ...(row.objectIds ? { objectIds: row.objectIds as string[] } : {}) };
  });
}
export function validateStatus(value: unknown): NativeStatus {
  if (!object(value) || !(value.protocol === NATIVE_PROTOCOL && value.application === 'Rhino' || value.protocol === REVIT_PROTOCOL && value.application === 'Revit') || !string(value.applicationVersion) ||
    typeof value.ready !== 'boolean' || !Array.isArray(value.floors) || value.floors.length > 1000 ||
    value.captureVersion !== undefined && !integer(value.captureVersion)) return invalid();
  const ids = new Set<string>();
  const floors = value.floors.map(row => {
    if (!object(row) || !string(row.id) || ids.has(row.id) || !string(row.name) || typeof row.elevationM !== 'number' ||
      !Number.isFinite(row.elevationM) || !integer(row.roomCount) || !integer(row.furnitureCount)) return invalid();
    ids.add(row.id);
    return row as unknown as NativeFloor;
  });
  return { protocol: value.protocol as NativeProtocol, application: value.application as NativeStatus['application'], applicationVersion: value.applicationVersion,
    document: documentOf(value.document), floors, ready: value.ready, diagnostics: diagnosticsOf(value.diagnostics),
    ...(value.captureVersion !== undefined ? { captureVersion: value.captureVersion as number } : {}) };
}
export function validateSnapshot(value: unknown, expected: { documentId: string; levelId: string; protocol?: NativeProtocol }): NativeCandidate {
  if (!object(value) || ![NATIVE_PROTOCOL, REVIT_PROTOCOL].includes(value.protocol as NativeProtocol) || expected.protocol && value.protocol !== expected.protocol || !string(value.levelId) || !string(value.revision) || !object(value.plan)) return invalid();
  const document = documentOf(value.document);
  if (document.id !== expected.documentId || value.levelId !== expected.levelId)
    throw new NativeConnectionError('MODEL_CHANGED', 'The connected document or floor changed during sync. Refresh the connection and choose the floor again.');
  const diagnostics = diagnosticsOf(value.diagnostics);
  const failures = diagnostics.filter(item => item.severity === 'error');
  if (failures.length) throw new NativeConnectionError('INVALID_MODEL', failures.map(item => item.message).join('\n'));
  let draft: NativeDraft;
  try { draft = readNativeDraft(value.plan, expected.levelId); }
  catch (error) { throw new NativeConnectionError('INVALID_PLAN', 'The floor needs correction in the source model:\n' + (error as Error).message); }
  const loaded = importPlanText(JSON.stringify(draft));
  const snapshot: NativeSnapshot = { protocol: value.protocol as NativeProtocol, document, levelId: value.levelId, revision: value.revision,
    plan: value.plan, diagnostics };
  return { snapshot, draft, sourceHash: hashOf(draft), opened: loaded.ok ? { plan: loaded.plan, rawPlan: loaded.rawPlan, hash: loaded.hash,
    file: `${document.name} · ${nativeApplication(snapshot.protocol)}`, warnings: [...diagnostics.map(item => item.message), ...loaded.warnings] } : null };
}

const MAX_BYTES = 16 * 1024 * 1024;
async function readJson(response: Response): Promise<unknown> {
  const length = response.headers.get('content-length');
  if (length && Number(length) > MAX_BYTES) throw new NativeConnectionError('TOO_LARGE', 'This floor is too large to sync. Choose a smaller floor or simplify unsupported objects.');
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) return invalid();
  if (!response.body) return invalid();
  const reader = response.body.getReader(), decoder = new TextDecoder(); let bytes = 0, text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) { await reader.cancel(); throw new NativeConnectionError('TOO_LARGE', 'This floor is too large to sync. Choose a smaller floor.'); }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    try { return JSON.parse(text); } catch { return invalid(); }
  } finally { reader.releaseLock(); }
}

export class NativeClient {
  private protocol?: NativeProtocol;
  readonly connection: NativeConnection;
  constructor(connection: NativeConnection, private request: typeof fetch = fetch, private timeoutMs = 600_000) {
    this.connection = validateConnection(connection);
  }
  private async call(path: '/v1/status' | '/v1/snapshot' | '/v1/ai-read', body: unknown, signal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController(); let timedOut = false;
    const abort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.timeoutMs);
    try {
      const request = this.request;
      const response = await request(this.connection.endpoint + path, {
        method: body === undefined ? 'GET' : 'POST', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store',
        referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { Authorization: `Bearer ${this.connection.token}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const value = await readJson(response);
      if (controller.signal.aborted) throw new DOMException('The request was cancelled.', 'AbortError');
      if (!response.ok) {
        if (object(value) && object(value.error) && string(value.error.code) && string(value.error.message))
          throw new NativeConnectionError(value.error.code, value.error.message);
        throw new NativeConnectionError('CONNECTOR_ERROR', 'The connector could not provide this floor. Check its connector and try again.');
      }
      return value;
    } catch (error) {
      if (timedOut) throw new NativeConnectionError('TIMEOUT', 'The modeling application took too long to respond. Finish its current command, then try again.');
      if (signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError');
      if (error instanceof NativeConnectionError) throw error;
      throw new NativeConnectionError('DISCONNECTED', 'Cannot reach the modeling application. Keep its connector running on this computer and allow the browser’s local-network connection if asked.');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  async status(signal?: AbortSignal): Promise<NativeStatus> {
    const status = validateStatus(await this.call('/v1/status', undefined, signal)); this.protocol = status.protocol; return status;
  }
  /** AI read at import (spec §11.9, AI1): the local bridge holds the key and forwards the one request; the browser never sees it. */
  async aiRead(request: unknown, signal?: AbortSignal): Promise<string> {
    const value = await this.call('/v1/ai-read', request, signal);
    if (!object(value) || typeof value.text !== 'string' || value.text.length > 1_000_000) return invalid('The AI read response from the connector is unreadable.');
    return value.text;
  }
  async snapshot(documentId: string, levelId: string, signal?: AbortSignal): Promise<NativeCandidate> {
    return validateSnapshot(await this.call('/v1/snapshot', { documentId, levelId }, signal), { documentId, levelId, protocol: this.protocol });
  }
}
