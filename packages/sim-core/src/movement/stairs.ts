// Stair capacity and speed (spec §2.1 `stair`, `density.stair_admit` / `stair_cap`; S6 S7 S9). ρ on a stair = actors on the link ÷
// (length along slope × width) (A: slope area, both directions together). Entry is refused while it would take the link
// above ⌊stair_admit × area⌋ (2.0 P/m², D: where flow ρ × v(ρ) of the S6 factors peaks), so on-link ρ stays ≤ 2 < 3.4
// (`stair_cap`, the never-exceed bound) and the stair never fills into band F, where flow collapses.
import type { RunConfig } from '../config';
import type { Plan } from '../plan/schema';
import { stairLosFactor } from './density';

export class Stairs {
  /** Index into plan.vertical_links; area and capacity are 0 / Infinity for elevators. */
  readonly area: Float64Array;
  readonly cap: Int32Array;
  /** Live on-link count and the world-pass copy (previous step). */
  count: Int32Array; prev: Int32Array;
  private params: RunConfig['parameters'];

  constructor(plan: Plan, config: RunConfig) {
    this.params = config.parameters;
    const n = plan.vertical_links.length;
    this.area = Float64Array.from(plan.vertical_links, (v) => (v.stair ? v.stair.length_m * v.stair.width_m : 0));
    const admit = Math.min(config.parameters.density.stair_admit, config.parameters.density.stair_cap); // never above the cap
    this.cap = Int32Array.from(this.area, (a) => (a > 0 ? Math.max(1, Math.floor(admit * a + 1e-9)) : 0));
    this.count = new Int32Array(n); this.prev = new Int32Array(n);
  }

  canEnter(link: number) { return this.count[link] < this.cap[link]; }

  /** ρ of the others on the link at the previous step; `self` = 1 if the actor was already on it. */
  rho(link: number, self: number) { return this.area[link] > 0 ? Math.max(0, this.prev[link] - self) / this.area[link] : 0; }

  /** Along-slope speed = per-actor free stair speed × LOS factor of the others' density (S6 S7). */
  speed(link: number, self: number, free: number) { return free * stairLosFactor(this.rho(link, self), this.params); }
}

/** Per-actor free stair speed from the actor's normal deviate z (shared with the walking-speed draw, A): impaired climbers 0.33 ± 0.16 (S7), else 0.48 ± sd. */
export function stairFreeSpeed(config: RunConfig, z: number, impaired: boolean): number {
  const p = config.parameters;
  const v = impaired ? p.speed.impaired_stair_mps + 0.16 * z : p.stair.free_mps + p.stair.free_sd_mps * z;
  return Math.max(0.1, v); // A: floor so a far-tail draw never stalls a stair
}
