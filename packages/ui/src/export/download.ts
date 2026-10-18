// Browser downloads for the export node (architecture EXP "PNG / SVG / CSV"): text files and the plan canvas as PNG.
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadText = (name: string, text: string, type = 'text/csv') => downloadBlob(name, new Blob([text], { type: `${type};charset=utf-8` }));

export function downloadCanvasPng(name: string, canvas: HTMLCanvasElement) {
  canvas.toBlob((b) => { if (b) downloadBlob(name, b); }, 'image/png');
}
