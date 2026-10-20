// Pointer handling of a plan canvas (P6 visual review round 2, R2F1 / R2F7b), shared by the plan views and the A|B flow
// panes: drag = pan, a pointerup within CLICK_TOL_PX of its pointerdown = click (hit dispatch), hover (cursor:pointer
// over a hit, a delayed custom tooltip), Ctrl/⌘ + wheel = zoom about the cursor (a plain wheel scrolls the page and
// shows a short "use Ctrl + wheel to zoom" hint), double-click = fit.
import type { Hit } from '../layers/design';
import { isClick } from './interact';
import { toWorld, type View } from './transform';

export interface PointerOpts {
  view(): View | null;
  setView(v: View): void;
  /** Hit under the cursor (pins, door callouts, Q2 circles); null = none. */
  hit(x: number, y: number): Hit | null;
  /** Something clickable without a hit (a room), for the pointer cursor. */
  clickable?(x: number, y: number): boolean;
  /** A click; `e` lets a chip stop the event from reaching anything under it (R5-FIX3). */
  click(x: number, y: number, hit: Hit | null, e?: PointerEvent): void;
  hover(x: number, y: number, hit: Hit | null): void;
  leave(): void;
  fit(): void;
  /** Plain wheel over the canvas (the page scrolls): show the zoom hint. */
  wheelHint?(): void;
  /** A pan started (closes popovers). */
  panStart?(): void;
}

export function attachPlanPointer(c: HTMLCanvasElement, o: PointerOpts): () => void {
  let down: { x: number; y: number; ox: number; oy: number; panning: boolean; id: number } | null = null;
  const local = (e: MouseEvent): [number, number] => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const wheel = (e: WheelEvent) => {
    const v = o.view(); if (!v) return;
    if (!(e.ctrlKey || e.metaKey)) { o.wheelHint?.(); return; } // plain wheel scrolls the page
    e.preventDefault();
    const [x, y] = local(e), [wx, wy] = toWorld(v, x, y), k = Math.exp(-e.deltaY * 0.0015);
    const scale = Math.max(2, Math.min(200, v.scale * k));
    o.setView({ scale, ox: wx - x / scale, oy: wy + y / scale });
  };
  const pdown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const v = o.view(); if (!v) return;
    down = { x: e.clientX, y: e.clientY, ox: v.ox, oy: v.oy, panning: false, id: e.pointerId };
  };
  const move = (e: PointerEvent) => {
    const [x, y] = local(e);
    if (down) {
      if (!down.panning && !isClick([down.x, down.y], [e.clientX, e.clientY])) {
        down.panning = true; o.panStart?.();
        try { c.setPointerCapture(down.id); } catch { /* pointer gone */ }
        c.style.cursor = 'grabbing';
      }
      if (down.panning) {
        const v = o.view(); if (!v) return;
        o.setView({ ...v, ox: down.ox - (e.clientX - down.x) / v.scale, oy: down.oy + (e.clientY - down.y) / v.scale });
        return;
      }
    }
    const h = o.hit(x, y);
    c.style.cursor = h || o.clickable?.(x, y) ? 'pointer' : 'grab';
    o.hover(x, y, h);
  };
  const up = (e: PointerEvent) => {
    const d = down; down = null;
    if (!d) return;
    try { c.releasePointerCapture(d.id); } catch { /* not captured */ }
    if (d.panning) { c.style.cursor = 'grab'; return; }
    const [x, y] = local(e);
    o.click(x, y, o.hit(x, y), e);
  };
  const leave = () => { if (!down) o.leave(); };
  const dbl = (e: MouseEvent) => { e.preventDefault(); o.fit(); };
  c.addEventListener('wheel', wheel, { passive: false }); c.addEventListener('pointerdown', pdown); c.addEventListener('pointermove', move);
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('dblclick', dbl); c.addEventListener('pointerleave', leave);
  return () => {
    c.removeEventListener('wheel', wheel); c.removeEventListener('pointerdown', pdown); c.removeEventListener('pointermove', move);
    c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); c.removeEventListener('dblclick', dbl); c.removeEventListener('pointerleave', leave);
  };
}
