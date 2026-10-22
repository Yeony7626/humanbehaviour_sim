// "Export summary" (UX loop 1, R10b): the current view as one report-ready PNG — a title, what the view answers, the
// headline text (Answer / recommendation / What-if headline / gaze findings), the drawings on screen side by side, and
// the findings — wrapped to the image width. No build string, no owner notes.
import { downloadBlob, wrapText } from './download';

export interface SummaryPart { heading?: string; lines: string[] }

/** Canvases that are drawn and visible inside `root` (folded or hidden ones are left out). */
export function visibleCanvases(root: ParentNode | null, max = 4): HTMLCanvasElement[] {
  if (!root) return [];
  return [...root.querySelectorAll('canvas')].filter((c) => c.width > 40 && c.height > 40 && c.getClientRects().length > 0 && !c.closest('details:not([open])')).slice(0, max);
}

/** Text of the first `n` elements matching `sel` under `root`, whitespace collapsed. */
export function textsOf(root: ParentNode | null, sel: string, n = 8): string[] {
  if (!root) return [];
  return [...root.querySelectorAll(sel)].slice(0, n).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function exportSummaryPng(name: string, title: string, parts: SummaryPart[], canvases: HTMLCanvasElement[], width = 1600) {
  if (typeof document === 'undefined') return;
  const pad = 24, gap = 16, lh = 20, hh = 26;
  const m = document.createElement('canvas').getContext('2d')!;
  const textW = width - 2 * pad;
  const laid: { font: string; text: string; colour: string; dy: number }[] = [];
  m.font = '700 22px system-ui, sans-serif';
  for (const l of wrapText(title, textW, (t) => m.measureText(t).width)) laid.push({ font: m.font, text: l, colour: '#0b0b0b', dy: hh + 4 });
  for (const p of parts) {
    if (!p.lines.length) continue;
    if (p.heading) { m.font = '700 15px system-ui, sans-serif'; laid.push({ font: m.font, text: p.heading, colour: '#0b0b0b', dy: lh + 8 }); }
    m.font = '14px system-ui, sans-serif';
    for (const line of p.lines) for (const w of wrapText(line, textW, (t) => m.measureText(t).width)) laid.push({ font: m.font, text: w, colour: '#2f2e2b', dy: lh });
  }
  const textH = laid.reduce((s, x) => s + x.dy, 0) + pad;
  // Drawings side by side, scaled to share the width.
  const n = Math.max(1, canvases.length), cw = (width - 2 * pad - gap * (n - 1)) / n;
  const scaled = canvases.map((c) => ({ c, w: cw, h: (c.height / Math.max(1, c.width)) * cw }));
  const drawH = scaled.length ? Math.max(...scaled.map((x) => x.h)) + gap : 0;
  const out = document.createElement('canvas');
  out.width = width; out.height = Math.ceil(pad + textH + drawH + pad);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#fcfcfb'; ctx.fillRect(0, 0, out.width, out.height);
  let y = pad;
  for (const x of laid) { y += x.dy; ctx.font = x.font; ctx.fillStyle = x.colour; ctx.fillText(x.text, pad, y - 6); }
  y += pad / 2;
  let xx = pad;
  for (const s of scaled) { ctx.drawImage(s.c, xx, y, s.w, s.h); ctx.strokeStyle = '#d6d4cc'; ctx.strokeRect(xx + 0.5, y + 0.5, s.w - 1, s.h - 1); xx += s.w + gap; }
  out.toBlob((b) => { if (b) downloadBlob(name, b); }, 'image/png');
}
