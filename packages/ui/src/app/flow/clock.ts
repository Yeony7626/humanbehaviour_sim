// Animation clock of the flow views (P6 animated flow): one per page, UI-only (never the worker). Drives the dash
// phase (wall seconds) and the time-lapse clock (sim seconds at `speed` × wall time, looping over the run). Runs a
// requestAnimationFrame loop only while a view holds it and something moves.
// UX loop 1 (R1c): moving dashes are off by default, the loop pauses while the page is hidden
// (document.visibilityState), and a view can hold the clock only while its canvas is on screen (holdVisible).
export const LAPSE_SPEEDS = [1, 10, 60, 120, 300, 600];

/** The page is hidden (another browser tab, minimised): no frames. */
export const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export class AnimClock {
  t = 0; duration = 0; speed = 300; playing = false; loop = true;
  /** Moving dashes (off = still lines, e.g. for a PNG). Off by default (R1c). */
  dashes = false;
  /** Wall seconds of dash animation. */
  phase = 0;
  private raf = 0; private last = 0; private holders = 0; private visHooked = false;
  private listeners = new Set<() => void>();

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }

  /** A view that draws from this clock holds it while mounted; the loop stops when nobody holds it. */
  hold(): () => void {
    this.holders++; this.kick();
    return () => { this.holders = Math.max(0, this.holders - 1); };
  }

  /** Views holding the clock now (tests, console). */
  get holderCount() { return this.holders; }

  set(p: Partial<Pick<AnimClock, 't' | 'duration' | 'speed' | 'playing' | 'loop' | 'dashes'>>) {
    Object.assign(this, p);
    if (p.t !== undefined) this.t = Math.max(0, Math.min(this.duration || Infinity, p.t));
    this.emit(); this.kick();
  }

  private kick() {
    if (!this.visHooked && typeof document !== 'undefined') {
      this.visHooked = true;
      document.addEventListener('visibilitychange', () => { this.last = performance.now(); this.kick(); });
    }
    if (this.raf || !this.holders || !(this.playing || this.dashes) || pageHidden()) return;
    this.last = performance.now();
    const tick = (now: number) => {
      this.raf = 0;
      const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
      if (this.dashes) this.phase += dt;
      if (this.playing && this.duration > 0) {
        this.t += dt * this.speed;
        if (this.t >= this.duration) { if (this.loop) this.t = 0; else { this.t = this.duration; this.playing = false; } }
      }
      this.emit();
      if (this.holders && (this.playing || this.dashes) && !pageHidden()) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
}

/**
 * Hold `clock` only while `el` is on screen (IntersectionObserver; R1c): a canvas scrolled away, collapsed or hidden
 * stops asking for frames. Without IntersectionObserver (tests, old browsers) it holds as before.
 */
export function holdVisible(clock: AnimClock, el: Element | null): () => void {
  if (!el || typeof IntersectionObserver === 'undefined') return clock.hold();
  let release: (() => void) | null = null;
  const io = new IntersectionObserver((es) => {
    const on = es[es.length - 1]?.isIntersecting ?? false;
    if (on && !release) release = clock.hold();
    else if (!on && release) { release(); release = null; }
  });
  io.observe(el);
  return () => { io.disconnect(); release?.(); release = null; };
}
