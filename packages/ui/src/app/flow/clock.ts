// Animation clock of the flow views (P6 animated flow): one per page, UI-only (never the worker). Drives the dash
// phase (wall seconds) and the time-lapse clock (sim seconds at `speed` × wall time, looping over the run). Runs a
// requestAnimationFrame loop only while a view holds it and something moves.
export const LAPSE_SPEEDS = [1, 10, 60, 120, 300, 600];

export class AnimClock {
  t = 0; duration = 0; speed = 300; playing = false; loop = true;
  /** Moving dashes (off = still lines, e.g. for a PNG). */
  dashes = true;
  /** Wall seconds of dash animation. */
  phase = 0;
  private raf = 0; private last = 0; private holders = 0;
  private listeners = new Set<() => void>();

  onChange(cb: () => void) { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit() { for (const l of this.listeners) l(); }

  /** A view that draws from this clock holds it while mounted; the loop stops when nobody holds it. */
  hold(): () => void {
    this.holders++; this.kick();
    return () => { this.holders = Math.max(0, this.holders - 1); };
  }

  set(p: Partial<Pick<AnimClock, 't' | 'duration' | 'speed' | 'playing' | 'loop' | 'dashes'>>) {
    Object.assign(this, p);
    if (p.t !== undefined) this.t = Math.max(0, Math.min(this.duration || Infinity, p.t));
    this.emit(); this.kick();
  }

  private kick() {
    if (this.raf || !this.holders || !(this.playing || this.dashes)) return;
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
      if (this.holders && (this.playing || this.dashes)) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
}
