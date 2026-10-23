// Population identity for tier-2 pairing (spec §6, §11.2 "Run semantics"; owner 2026-10-22, tier 2). Read-only: it
// runs the §8 generator on its own streams for `config.run.seed` (§5) and adds no state to any sim.
import type { RunConfig } from '../config';
import { canonicalJson, sha256Hex } from '../hash';
import type { Plan } from '../plan/schema';
import { createStreams } from '../rng';
import { generatePopulation } from './generator';
import { anchorPopulation, isAnchor } from './occupancy';
import { resolveScenario } from './scenario';

export interface PopulationHash { hash: string; anchors: { room: string; P: number }[] }

/**
 * `hash` = SHA-256 of the canonical JSON of the generated population for `config.run.seed`: per actor in id order its
 * role, anchor, arrive_s, entrance, agenda target ids and dwell, depart and host. `anchors` = the anchor rooms in
 * generator order with their §8 population P.
 */
export function populationHash(plan: Plan, config: RunConfig): PopulationHash {
  const pop = generatePopulation(plan, config, createStreams(config.run.seed));
  const actors = pop.actors.map((a) => ({
    role: a.role ?? null, anchor: a.anchor ?? null, arrive_s: a.arrive_s, entrance: a.entrance ?? null,
    agenda: a.agenda.map((g) => ({ target: g.target ?? null, dwell_s: g.dwell_s ?? null })), depart: a.depart ?? null, host: a.host ?? null,
  }));
  const anchors = resolveScenario(plan, config).rooms.filter(isAnchor).map((r) => ({ room: r.id, P: anchorPopulation(r, config) }));
  return { hash: sha256Hex(canonicalJson(actors)), anchors };
}
