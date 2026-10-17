// PRNG (spec §5, §15.1): xoshiro128** seeded by splitmix32; six named streams in fixed order.
export const STREAMS = ['generator', 'arrivals', 'events', 'dwell', 'movement', 'encounter'] as const;
export type StreamName = (typeof STREAMS)[number];

/** splitmix32 over a uint32 seed; each call returns the next uint32. */
export function splitmix32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };
}

const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;

/** xoshiro128** with 4 × uint32 state and a cached Box–Muller second value. State = 6 numbers. */
export class Xoshiro128 {
  s0 = 0; s1 = 0; s2 = 0; s3 = 0;
  private cached = NaN;

  constructor(s0: number, s1: number, s2: number, s3: number) { this.s0 = s0 >>> 0; this.s1 = s1 >>> 0; this.s2 = s2 >>> 0; this.s3 = s3 >>> 0; }

  /** Next uint32. */
  next(): number {
    const r = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;
    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;
    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = rotl(this.s3, 11);
    return r;
  }

  /** Float in [0, 1): (x >>> 8) × 2⁻²⁴. */
  float(): number { return (this.next() >>> 8) * 2 ** -24; }

  /** Standard normal by Box–Muller; the second value is cached in the stream state. */
  normal(mean = 0, sd = 1): number {
    let z: number;
    if (Number.isNaN(this.cached)) {
      const u1 = this.float(), u2 = this.float();
      const r = Math.sqrt(-2 * Math.log(1 - u1));
      z = r * Math.cos(2 * Math.PI * u2);
      this.cached = r * Math.sin(2 * Math.PI * u2);
    } else { z = this.cached; this.cached = NaN; }
    return mean + sd * z;
  }

  state(): number[] { return [this.s0, this.s1, this.s2, this.s3, Number.isNaN(this.cached) ? 0 : 1, Number.isNaN(this.cached) ? 0 : this.cached]; }
  setState(v: ArrayLike<number>, o = 0) { this.s0 = v[o] >>> 0; this.s1 = v[o + 1] >>> 0; this.s2 = v[o + 2] >>> 0; this.s3 = v[o + 3] >>> 0; this.cached = v[o + 4] ? v[o + 5] : NaN; }
}

export type Streams = Record<StreamName, Xoshiro128>;

/** Stream k takes the next four splitmix32 outputs, in STREAMS order. */
export function createStreams(seed: number): Streams {
  const sm = splitmix32(seed);
  const out = {} as Streams;
  for (const name of STREAMS) out[name] = new Xoshiro128(sm(), sm(), sm(), sm());
  return out;
}
