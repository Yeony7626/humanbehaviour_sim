// P6 visual review round 4 (R4-FIX3, coding agent, not a gate file): one COLOUR_ROLES table — no hex value belongs to
// two roles, and no layer or chart carries its own hex literal (every colour comes from view/theme.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLOUR_ROLES } from '../src/view/theme';

/** Every hex string under a role (nested objects and arrays), lower-cased. */
function hexes(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') { if (/^#[0-9a-f]{3,8}$/i.test(v)) out.add(v.toLowerCase()); }
  else if (Array.isArray(v)) for (const x of v) hexes(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) hexes(x, out);
  return out;
}

describe('R4-FIX3 colour roles', () => {
  it('colour.no_hex_in_two_roles', () => {
    const owner = new Map<string, string>(), clash: string[] = [];
    for (const [role, v] of Object.entries(COLOUR_ROLES)) for (const h of hexes(v)) {
      const o = owner.get(h);
      if (o && o !== role) clash.push(`${h} in ${o} and ${role}`);
      owner.set(h, role);
    }
    expect(clash).toEqual([]);
    // The roles the brief names are all there.
    for (const r of ['flowLine', 'presenceHeat', 'purpose', 'coreIdentity', 'delta', 'descriptiveDelta', 'queueLoss', 'encounters', 'walkTime']) expect(Object.keys(COLOUR_ROLES)).toContain(r);
    // Presence heat is never blue; the flow line is the only flow-line hue.
    for (const h of hexes(COLOUR_ROLES.presenceHeat)) { const [r, , b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); expect(b).toBeLessThanOrEqual(r); }
  });

  it('colour.no_hex_literals_in_layers_and_charts', () => {
    const offenders: string[] = [];
    for (const [dir, ext] of [['../src/layers/', '.ts'], ['../src/charts/', '.tsx']] as const) {
      const path = fileURLToPath(new URL(dir, import.meta.url));
      for (const f of readdirSync(path).filter((x) => x.endsWith(ext))) {
        const src = readFileSync(path + f, 'utf8').split('\n');
        src.forEach((line, i) => { const code = line.replace(/\/\/.*$/, ''); for (const m of code.matchAll(/['"`]#[0-9a-fA-F]{3,8}\b/g)) offenders.push(`${dir}${f}:${i + 1} ${m[0]}`); });
      }
    }
    expect(offenders).toEqual([]);
  });
});
