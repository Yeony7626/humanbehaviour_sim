// Table row → plan link (UX loop 1, R7b / R11d): a row in the Gaze, What-if or A/B tables (or the keyboard) names a
// place; every map of that level draws a pulsing ring round it with its readable name. One page-wide focus.
import { useEffect, useState } from 'react';
import { toScreen, type View } from './transform';
import { SELECTION } from './theme';

export interface PlanFocus { level: string; point: readonly [number, number]; label: string; key: number }

let current: PlanFocus | null = null;
const listeners = new Set<() => void>();

export function focusPlace(level: string, point: readonly [number, number], label: string) {
  current = { level, point, label, key: Date.now() };
  for (const l of listeners) l();
}
export function clearFocus() { current = null; for (const l of listeners) l(); }
export const planFocus = () => current;

const PULSE_MS = 1600;
/** The focus, re-rendering the caller every frame while the ring pulses. */
export function usePlanFocus(): { focus: PlanFocus | null; pulse: number } {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  const f = current, age = f ? Date.now() - f.key : Infinity;
  useEffect(() => {
    if (!f || age > PULSE_MS || typeof requestAnimationFrame === 'undefined') return;
    const r = requestAnimationFrame(() => tick((n) => n + 1));
    return () => cancelAnimationFrame(r);
  });
  return { focus: f, pulse: age < PULSE_MS ? 0.5 + 0.5 * Math.sin((age / 200) * Math.PI) : 0 };
}

/** The ring and its label on a map of `level` (nothing when the focus is on another level). */
export function drawFocusRing(ctx: CanvasRenderingContext2D, v: View, level: string, f: PlanFocus | null, pulse = 0) {
  if (!f || f.level !== level) return;
  const [x, y] = toScreen(v, f.point[0], f.point[1]), r = 12 + 6 * pulse;
  ctx.save();
  ctx.strokeStyle = SELECTION; ctx.lineWidth = 3; ctx.globalAlpha = 0.9;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke();
  ctx.font = '600 12px system-ui, sans-serif';
  const w = ctx.measureText(f.label).width + 10;
  ctx.globalAlpha = 1; ctx.fillStyle = SELECTION; ctx.fillRect(x + r + 4, y - 9, w, 18);
  ctx.fillStyle = '#ffffff'; ctx.fillText(f.label, x + r + 9, y + 4);
  ctx.restore();
}

/** Props that make a table row a keyboard-reachable link to its place on the plan. */
export function rowLink(level: string, point: readonly [number, number] | undefined, label: string) {
  if (!point) return {};
  const go = () => focusPlace(level, point, label);
  return {
    className: 'rowlink', tabIndex: 0, role: 'button', 'aria-label': `${label}: show on the plan`,
    onClick: go, onMouseEnter: go,
    onKeyDown: (e: { key: string; preventDefault: () => void }) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } },
  };
}
