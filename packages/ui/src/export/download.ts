// Browser downloads for the export node (architecture EXP "PNG / SVG / CSV"): text files and the plan canvas as PNG.
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadText = (name: string, text: string, type = 'text/csv') => downloadBlob(name, new Blob([text], { type: `${type};charset=utf-8` }));

/** The canvas as PNG; `footer` lines (e.g. the walk-time bin breaks, R3-FIX8c) are stamped in a strip under the plan. */
export function downloadCanvasPng(name: string, canvas: HTMLCanvasElement, footer: string[] = []) {
  let out = canvas;
  if (footer.length && typeof document !== 'undefined') {
    const k = canvas.width / (parseFloat(canvas.style.width) || canvas.width), lh = Math.round(16 * k);
    out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height + lh * footer.length + Math.round(8 * k);
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#fcfcfb'; ctx.fillRect(0, 0, out.width, out.height); ctx.drawImage(canvas, 0, 0);
    ctx.fillStyle = '#0b0b0b'; ctx.font = `${Math.round(12 * k)}px system-ui, sans-serif`;
    footer.forEach((l, i) => ctx.fillText(l, Math.round(8 * k), canvas.height + lh * (i + 1)));
  }
  out.toBlob((b) => { if (b) downloadBlob(name, b); }, 'image/png');
}
