// "Open plan…" import entry, non-React core (spec §11.3 "Import entry"; owner 2026-10-22, D1–D10, step 1; §1.3 rule 12).
// The file text is parsed (failure → one `E_JSON` error with a 1-based line and column; a UI code, not a loader code), then
// `loadPlan`. On any error the list `code · <array>/<id>.<field> · message` is returned and the open plan does not change.
// On success the plan opens with `rawPlan` = the parsed file (the stated file, the what-if substrate) and its `plan.hash`;
// loader warnings are returned and do not block. "Export plan.json" writes the stated file as canonical JSON (§2.6).
import { canonicalJson, hashOf, loadPlan, type LoaderError, type Plan } from '@behavior-sim/sim-core';
import { registerContext } from '../view/residentialContext';

export interface OpenPlan { plan: Plan; rawPlan: unknown; hash: string }
export interface ImportError { code: string; path: string; message: string; line?: number; column?: number }
export type ImportResult =
  | { ok: true; plan: Plan; rawPlan: unknown; hash: string; warnings: string[] }
  | { ok: false; errors: ImportError[] };

/** Offset of the first character a strict JSON parser rejects (ECMA-404), or −1 when the text is valid JSON. */
export function jsonErrorOffset(t: string): number {
  let i = 0;
  const fail = (): never => { throw i; };
  const ws = () => { while (i < t.length && (t[i] === ' ' || t[i] === '\t' || t[i] === '\n' || t[i] === '\r')) i++; };
  const lit = (w: string) => { for (const ch of w) { if (t[i] !== ch) fail(); i++; } };
  const str = () => {
    i++; // opening quote
    for (;;) {
      if (i >= t.length) fail();
      const c = t.charCodeAt(i);
      if (c === 0x22) { i++; return; }
      if (c < 0x20) fail();
      if (c === 0x5c) {
        i++;
        const e = t[i];
        if (e === 'u') { i++; for (let k = 0; k < 4; k++) { if (!/[0-9a-fA-F]/.test(t[i] ?? '')) fail(); i++; } continue; }
        if (!e || !'"\\/bfnrt'.includes(e)) fail();
      }
      i++;
    }
  };
  const digits = () => { const s = i; while (i < t.length && t[i] >= '0' && t[i] <= '9') i++; if (i === s) fail(); };
  const num = () => {
    if (t[i] === '-') i++;
    if (t[i] === '0') i++; else digits();
    if (t[i] === '.') { i++; digits(); }
    if (t[i] === 'e' || t[i] === 'E') { i++; if (t[i] === '+' || t[i] === '-') i++; digits(); }
  };
  const value = (): void => {
    ws();
    const c = t[i];
    if (c === '{') {
      i++; ws();
      if (t[i] === '}') { i++; return; }
      for (;;) {
        ws(); if (t[i] !== '"') fail(); str(); ws();
        if (t[i] !== ':') fail(); i++;
        value(); ws();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === '}') { i++; return; }
        fail();
      }
    }
    if (c === '[') {
      i++; ws();
      if (t[i] === ']') { i++; return; }
      for (;;) {
        value(); ws();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === ']') { i++; return; }
        fail();
      }
    }
    if (c === '"') return str();
    if (c === '-' || (c >= '0' && c <= '9')) return num();
    if (c === 't') return lit('true');
    if (c === 'f') return lit('false');
    if (c === 'n') return lit('null');
    fail();
  };
  try { value(); ws(); if (i < t.length) fail(); return -1; } catch (e) { if (typeof e === 'number') return e; throw e; }
}

/** 1-based line and column of an offset (a CR before LF ends its line, so CRLF files count as LF ones). */
export function lineColumn(t: string, offset: number): { line: number; column: number } {
  let line = 1, start = 0;
  for (let k = 0; k < offset && k < t.length; k++) if (t[k] === '\n') { line++; start = k + 1; }
  return { line, column: offset - start + 1 };
}

/** Entity path `<array>/<id>` or `<array>/<id>.<field>` from a loader message (every loader message starts with it). */
export function errorPath(e: LoaderError): string {
  const m = /^([a-z_]+\/[^\s:]+)(?::|$)/.exec(e.message) ?? /^([a-z_]+)(?::|\[\])/.exec(e.message);
  return m ? m[1] : '';
}

/** Parse and load one plan.json text. */
export function importPlanText(text: string): ImportResult {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // a UTF-8 BOM from a Windows editor
  let parsed: unknown;
  try { parsed = JSON.parse(t); } catch (err) {
    const at = jsonErrorOffset(t), { line, column } = lineColumn(t, at < 0 ? 0 : at);
    const why = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [{ code: 'E_JSON', path: '', message: `not valid JSON at line ${line}, column ${column}: ${why}`, line, column }] };
  }
  const r = loadPlan(structuredClone(parsed));
  if (Array.isArray(r)) return { ok: false, errors: (r as LoaderError[]).map((e) => ({ code: e.code, path: errorPath(e), message: e.message })) };
  const plan = r as Plan;
  registerContext(parsed); // spec §11.8 W11: the views draw the plan's residential context (drawing only)
  return { ok: true, plan, rawPlan: parsed, hash: hashOf(plan), warnings: [...plan.warnings] };
}

/** The open plan of the import entry: `open` replaces it only on success; on any error it stays the same object. */
export function createPlanStore(initial: OpenPlan | null = null): { readonly current: OpenPlan | null; open(text: string): ImportResult } {
  let current = initial;
  return {
    get current() { return current; },
    open(text: string) {
      const r = importPlanText(text);
      if (r.ok) current = { plan: r.plan, rawPlan: r.rawPlan, hash: r.hash };
      return r;
    },
  };
}

/** "Export plan.json": the stated file as canonical JSON (§2.6); reloading it gives the same `plan.hash`. */
export function exportPlanJson(rawPlan: unknown): string {
  return canonicalJson(rawPlan);
}

/** One line per error, as shown: `code · <array>/<id>.<field> · message` (E_JSON: `E_JSON · line L, column C · message`). */
export function errorLine(e: ImportError): string {
  const where = e.code === 'E_JSON' ? `line ${e.line}, column ${e.column}` : e.path || 'plan';
  const msg = e.path && e.message.startsWith(`${e.path}:`) ? e.message.slice(e.path.length + 1).trim() : e.message; // the path is shown once
  return `${e.code} · ${where} · ${msg}`;
}
