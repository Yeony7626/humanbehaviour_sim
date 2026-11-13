import { hashOf, resolveConfig, type PartialRunConfig } from '@behavior-sim/sim-core';
import type { RunSession, ReadyMsg } from './session';

export type SavedRecording = Pick<RunSession, 'events' | 'snapshots' | 'acc' | 'series' | 'record' | 'movement' | 'trajectories' | 'countLines'> & { key: string; ready: ReadyMsg; chunks: Float32Array[] };
// One completed recording, capped at 256 MiB of frames. A cache failure never prevents a normal run.
export const RECORDING_LIMIT = 256 * 1024 * 1024;
export function recordingKey(raw: unknown, config: PartialRunConfig, build: string, engine: string) {
  return hashOf({ version: 1, raw, config: resolveConfig(config), build, engine });
}
export function completeRecording(saved: SavedRecording, cadence: number): boolean {
  if (!(cadence > 0) || !Number.isFinite(cadence)) return false;
  if (!saved.record || !saved.ready || !Array.isArray(saved.chunks) || !saved.chunks.length ||
      ![saved.events, saved.snapshots, saved.acc, saved.series].every(Array.isArray)) return false;
  const stride = saved.ready.frame_stride;
  if (!Number.isInteger(stride) || stride !== 2 + 6 * saved.ready.max_actors) return false;
  let previous = -Infinity, count = 0, bytes = 0;
  for (const c of saved.chunks) {
    if (!(c instanceof Float32Array) || !c.length || c.length % stride) return false;
    bytes += c.byteLength;
    if (bytes > RECORDING_LIMIT) return false;
    for (let i = 0; i < c.length; i += stride) {
      const t = c[i];
      if (!Number.isFinite(t) || t <= previous) return false;
      if (previous === -Infinity && t !== 0) return false;
      if (Math.abs(t - count * cadence) > .01) return false;
      count++;
      previous = t;
    }
  }
  return Number.isFinite(saved.ready.duration_s) && count === Math.floor(saved.ready.duration_s / cadence + 1e-6) + 1;
}
async function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('behavior-sim-recorded-day', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('recording');
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); r.onblocked = () => reject(new Error('Storage unavailable'));
  });
}
export async function loadRecording(key: string, cadence: number): Promise<SavedRecording | null> {
  let db: IDBDatabase | undefined;
  try {
    db = await open();
    const saved = await new Promise<SavedRecording | undefined>((resolve, reject) => {
      const r = db!.transaction('recording').objectStore('recording').get('latest');
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    if (!saved || saved.key !== key || !completeRecording(saved, cadence)) return null;
    return saved;
  } catch { return null; } finally { db?.close(); }
}
export async function saveRecording(saved: SavedRecording): Promise<boolean> {
  let db: IDBDatabase | undefined;
  try {
    db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction('recording', 'readwrite'); tx.objectStore('recording').put(saved, 'latest');
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    return true;
  } catch { return false; } finally { db?.close(); }
}
