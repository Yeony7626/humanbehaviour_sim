import type { Pt } from '@behavior-sim/sim-core';
import type { NativeDraft } from './review';
import type { NativeDiagnostic } from './client';

export interface ReadingRow {
  nativeId: string; kind: string; name: string; level: string | null;
  used?: string; dropped?: string; reason: string; objectIds: string[];
}
export interface ReadingCount { captured: number; used: number; dropped: number; byReason: Record<string, number>; nonPrimaryDesignOption?: number }
export interface ReadingReport { mode: '3d' | 'levels'; rows: ReadingRow[]; counts: Record<string, ReadingCount> }
export const DROPPED_STYLE = { color: '#a43126', stroke: '#a43126', fill: 'none' } as const;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(v => typeof v === 'string');
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function sourceReport(draft: NativeDraft): ReadingReport | null {
  const report = object(draft.native_source) ? draft.native_source.readingReport : undefined;
  if (!object(report) || report.mode !== '3d' || !Array.isArray(report.rows) || !object(report.counts)) return null;
  if (!report.rows.every(r => object(r) && typeof r.nativeId === 'string' && typeof r.kind === 'string' && typeof r.name === 'string'
    && (r.level === null || typeof r.level === 'string') && typeof r.reason === 'string' && strings(r.objectIds)
    && (typeof r.used === 'string' && !!r.used && r.dropped === undefined || typeof r.dropped === 'string' && !!r.dropped && r.used === undefined))) return null;
  if (!Object.values(report.counts).every(c => object(c) && count(c.captured) && count(c.used) && count(c.dropped) && object(c.byReason)
    && Object.values(c.byReason).every(count) && (c.nonPrimaryDesignOption === undefined || count(c.nonPrimaryDesignOption)))) return null;
  return structuredClone(report) as unknown as ReadingReport;
}

/** Read-only presentation: older snapshots are never rewritten to add a report or capture version. */
export function readingHeader(draft: NativeDraft, source?: { captureVersion?: number }): string {
  if (sourceReport(draft)) return 'Read in 3D';
  const version = source?.captureVersion;
  if (!count(version)) return 'Read by levels: capture version unknown';
  return `Read by levels: capture version ${version}: ${version <= 7 ? 'no room heights or floors above grade; re-capture with the current add-in' : 'W14.1 fields missing'}`;
}

/** Preserve the bridge's inventory counts. The fallback accounts for actual draft objects and supplied diagnostics. */
export function readingReportOf(draft: NativeDraft, diagnostics: readonly NativeDiagnostic[] = []): ReadingReport {
  const captured = sourceReport(draft);
  if (captured) return captured;
  const rows: ReadingRow[] = [];
  const groups = [['rooms', 'room'], ['doors', 'door'], ['vertical_links', 'vertical link'], ['targets', 'target'],
    ['obstacles', 'obstacle'], ['entrances', 'entrance'], ['zones', 'zone'], ['service_points', 'service point']] as const;
  for (const [key, kind] of groups) for (const item of draft[key]) {
    const value = item as unknown as Record<string, unknown>;
    rows.push({ nativeId: item.id, kind, name: String(value.label ?? value.name ?? item.id),
      level: typeof value.level === 'string' ? value.level : null, used: `Imported as ${kind}`,
      reason: 'Present in the level-based draft', objectIds: [item.id] });
  }
  const represented = new Set(rows.map(r => r.nativeId));
  for (const diagnostic of diagnostics) for (const id of diagnostic.objectIds ?? []) {
    if (represented.has(id)) continue;
    rows.push({ nativeId: id, kind: 'source element', name: id, level: null, dropped: diagnostic.code, reason: diagnostic.message, objectIds: [id] });
    represented.add(id);
  }
  const counts: Record<string, ReadingCount> = {};
  for (const row of rows) {
    const c = counts[row.kind] ??= { captured: 0, used: 0, dropped: 0, byReason: {} };
    c.captured++;
    if (row.used) c.used++;
    else { c.dropped++; c.byReason[row.dropped!] = (c.byReason[row.dropped!] ?? 0) + 1; }
  }
  return { mode: 'levels', rows, counts };
}

export function readingCountLines(report: ReadingReport): string[] {
  return Object.entries(report.counts).map(([kind, c]) => {
    const noun = c.captured === 1 || kind.endsWith('furniture') ? kind : `${kind}s`;
    const reasons = Object.entries(c.byReason).map(([reason, n]) => `${reason} (${n})`).join(', ');
    return `${c.captured} ${noun}: ${c.used} used, ${c.dropped} dropped${reasons ? ` — ${reasons}` : ''}${c.nonPrimaryDesignOption ? ` (${c.nonPrimaryDesignOption} in non-primary design options, written)` : ''}`;
  });
}

/** A floor location is not an XY position. Only draw a point when source geometry actually supplies it. */
export function readingDrawList(draft: NativeDraft, level: string): (ReadingRow & { style: typeof DROPPED_STYLE; point?: Pt })[] {
  const source = object(draft.native_source) ? draft.native_source : {};
  const locations = [...(Array.isArray(source.furnishingLocations) ? source.furnishingLocations : []),
    ...(Array.isArray(source.serviceFixtures) ? source.serviceFixtures : [])];
  const seen = new Set<string>();
  return readingReportOf(draft).rows.filter(row => row.dropped && row.level === level && !seen.has(row.nativeId) && !!seen.add(row.nativeId)).map(row => {
    const location = locations.find(item => {
      if (!object(item) || item.id !== row.nativeId) return false;
      // Capture locations retain separate native level/phase ids; report rows use the assembled plan level id.
      const sourceLevel = typeof item.level === 'string' ? item.level
        : typeof item.phaseId === 'string' ? `${item.levelId}:${item.phaseId}` : item.levelId;
      return sourceLevel === level;
    });
    const point = object(location) && Array.isArray(location.point) && location.point.length === 2 && location.point.every(n => typeof n === 'number' && Number.isFinite(n)) ? location.point as Pt : undefined;
    return { ...row, style: DROPPED_STYLE, ...(point ? { point } : {}) };
  });
}
