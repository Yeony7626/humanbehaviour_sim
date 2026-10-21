// Spec §2.6 (owner 2026-10-18, question (j) option 1): config.hash leaves out run.seed. Coding-agent test, not a gate file.
import { describe, expect, it } from 'vitest';
import { configHash, hashOf, resolveConfig } from '../src/index';

describe('config hash', () => {
  it('config.hash_excludes_seed_only', () => {
    const a = resolveConfig({ run: { seed: 1 } }), b = resolveConfig({ run: { seed: 99 } });
    expect(configHash(a)).toBe(configHash(b));
    expect(configHash(a)).not.toBe(configHash(resolveConfig({ run: { seed: 1, dt_s: 0.05 } })));
    const { seed: _s, ...run } = a.run;
    const { gaze: _g, ...rest } = a; // §2.6 (owner 2026-10-20, gaze): the gaze block is left out too
    expect(configHash(a)).toBe(hashOf({ ...rest, run }));
    expect(a.run.seed).toBe(1); // the config itself is not mutated
  });
});
