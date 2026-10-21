// Gaze pass math (spec §11.1 "exact elevation integration", §12 "the tol covers Φ / erf approximations"): a truncated
// normal CDF over elevation in degrees. Nodes are computed with an erfc accurate to ~1e-15 (series below 2.5, continued
// fraction beyond); between nodes a cubic Hermite with the exact pdf as slope (error ≪ 1e-12 at the 0.02° node step).
// No RNG, no clock.
import { splitmix32 } from '../rng';

/** erfc to ~1e-15 relative: positive-term series for 0 ≤ x < 2.5, Lentz continued fraction beyond; erfc(−x) = 2 − erfc(x). */
export function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  if (x < 2.5) {
    let term = x, s = x;
    for (let n = 1; n < 200; n++) { term *= (2 * x * x) / (2 * n + 1); s += term; if (term < 1e-17 * s) break; }
    return 1 - (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * s;
  }
  const tiny = 1e-300;
  let f = x, C = x, D = 0;
  for (let n = 1; n < 500; n++) {
    const a = n / 2;
    D = x + a * D; if (Math.abs(D) < tiny) D = tiny; D = 1 / D;
    C = x + a / C; if (Math.abs(C) < tiny) C = tiny;
    const delta = C * D; f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / f;
}

/** Standard normal CDF. */
export const Phi = (z: number) => 0.5 * erfc(-z / Math.SQRT2);

const STEP_DEG = 0.02;

/** CDF in degrees of N(mu, sd) truncated to [lo, hi] and renormalised (§2.7 `elev_window_deg`). */
export interface TruncCdf { mu: number; sd: number; lo: number; hi: number; F(eDeg: number): number }

export function truncCdf(mu: number, sd: number, lo: number, hi: number): TruncCdf {
  const pLo = Phi((lo - mu) / sd), Z = Phi((hi - mu) / sd) - pLo;
  const n = Math.max(1, Math.ceil((hi - lo) / STEP_DEG));
  const h = (hi - lo) / n;
  const T = new Float64Array(n + 1), D = new Float64Array(n + 1);
  const k = 1 / (sd * Math.sqrt(2 * Math.PI) * Z);
  for (let i = 0; i <= n; i++) {
    const e = lo + i * h, z = (e - mu) / sd;
    T[i] = i === 0 ? 0 : i === n ? 1 : (Phi(z) - pLo) / Z;
    D[i] = k * Math.exp(-0.5 * z * z) * h; // slope per node step
  }
  const F = (e: number): number => {
    if (!(e > lo)) return 0;
    if (e >= hi) return 1;
    const u = (e - lo) / h;
    let i = Math.floor(u);
    if (i >= n) i = n - 1;
    const t = u - i;
    if (t === 0) return T[i];
    const t2 = t * t, t3 = t2 * t;
    const v = (2 * t3 - 3 * t2 + 1) * T[i] + (t3 - 2 * t2 + t) * D[i] + (-2 * t3 + 3 * t2) * T[i + 1] + (t3 - t2) * D[i + 1];
    return v < 0 ? 0 : v > 1 ? 1 : v;
  };
  return { mu, sd, lo, hi, F };
}

/** Azimuth fan (§2.7): offsets −cut … +cut in `step` degrees, weights ∝ exp(−o² / 2σ_h²) normalised over the fan. */
export function fan(stepDeg: number, cutDeg: number, sigmaHDeg: number): { o: Float64Array; w: Float64Array } {
  const m = Math.round(cutDeg / stepDeg);
  const o = new Float64Array(2 * m + 1), w = new Float64Array(2 * m + 1);
  let W = 0;
  for (let k = -m; k <= m; k++) { const a = k * stepDeg; o[k + m] = a; w[k + m] = Math.exp(-(a * a) / (2 * sigmaHDeg * sigmaHDeg)); W += w[k + m]; }
  for (let i = 0; i < w.length; i++) w[i] /= W;
  return { o, w };
}

/** §5 gaze seeking hash: h = s(s(s(seed ⊕ 0x67617A65) ⊕ actor_id) ⊕ n), s = first splitmix32 output; u = (h >>> 8) × 2⁻²⁴. */
export function seekU(seed: number, actor: number, n: number): number {
  const s = (x: number) => splitmix32(x >>> 0)();
  const h = s(s(s(seed ^ 0x67617a65) ^ actor) ^ n);
  return (h >>> 8) * 2 ** -24;
}
