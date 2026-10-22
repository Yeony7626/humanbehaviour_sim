// Browser downloads for the export node (architecture EXP "PNG / SVG / CSV"): text files and the plan canvas as PNG.
// UX loop 1: every download says 'Saved <file>' in a toast (R10d); saveText builds the file after the click has painted (R1d).
import { toast } from '../app/toast';
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Saved ${name}`, 4000);
}

export const downloadText = (name: string, text: string, type = 'text/csv') => downloadBlob(name, new Blob([text], { type: `${type};charset=utf-8` }));

/** The canvas as PNG; `footer` lines (e.g. the walk-time bin breaks, R3-FIX8c) are stamped in a strip under the plan. */
export function downloadCanvasPng(name: string, canvas: HTMLCanvasElement, footer: string[] = []) {
  let out = canvas;
  if (footer.length && typeof document !== 'undefined') {
    const k = canvas.width / (parseFloat(canvas.style.width) || canvas.width), lh = Math.round(16 * k), pad = Math.round(8 * k);
    // Caption lines wrap inside the image width (R10a): measured on a scratch context in the footer font.
    const font = `${Math.round(12 * k)}px system-ui, sans-serif`;
    const m = document.createElement('canvas').getContext('2d')!; m.font = font;
    const lines = footer.flatMap((l) => wrapText(l, canvas.width - 2 * pad, (t) => m.measureText(t).width));
    out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height + lh * lines.length + pad;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#fcfcfb'; ctx.fillRect(0, 0, out.width, out.height); ctx.drawImage(canvas, 0, 0);
    ctx.fillStyle = '#0b0b0b'; ctx.font = font;
    lines.forEach((l, i) => ctx.fillText(l, pad, canvas.height + lh * (i + 1)));
  }
  out.toBlob((b) => { if (b) downloadBlob(name, b); }, 'image/png');
}

/** Build the text after this click has painted (a large CSV never blocks the click, R1d), then download it. */
export function saveText(name: string, build: () => string, type = 'text/csv') {
  setTimeout(() => downloadText(name, build(), type), 0);
}

/** Greedy word wrap of one line to `width` (measured by `measure`); a word longer than the width stays on its own line. */
export function wrapText(text: string, width: number, measure: (t: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean), out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && measure(next) > width) { out.push(cur); cur = w; } else cur = next;
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}
