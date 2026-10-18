// Number formatting shared by charts, design panels and plain-TS design logic (no React here).
export const fmt = (v: number, d = 2) => (Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d));
