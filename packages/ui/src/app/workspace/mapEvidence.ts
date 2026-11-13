import { configHash, hashOf } from '@behavior-sim/sim-core';
import type { RunSession } from '../session';
import type { DesignModel } from '../design/model';
import { statOf, type Stat } from '../design/stats';
import { quietDay } from '../quiet/derive';
import { matchesRunConfigHash } from './evidenceContext';

/** Completed evidence must belong to the drawing and configuration currently open. */
export function recordedMapReady(session: RunSession): boolean {
  const r = session.record;
  return !!(session.plan && session.resolved && session.state.phase === 'done' && r &&
    r.plan.hash === hashOf(session.plan) && r.config.hash === configHash(session.resolved) && r.seed === session.resolved.run.seed);
}

export function matchingMapModel(session: RunSession, model: DesignModel | null): DesignModel | null {
  if (!session.plan || !session.resolved || !model || !model.n || model.records.length !== model.n || model.runs.length !== model.n || model.seeds.length !== model.n) return null;
  const planHash = hashOf(session.plan), cfgHash = configHash(session.resolved);
  if (hashOf(model.plan) !== planHash || configHash(model.config) !== cfgHash || !model.seeds.includes(session.resolved.run.seed)) return null;
  if (model.records.some((r, i) => r.seed !== model.seeds[i] || r.seed !== model.runs[i].seed || r.plan.hash !== planHash || !matchesRunConfigHash(r.config.hash, model.config) || (session.record && r.build_hash !== session.record.build_hash))) return null;
  return model;
}

export interface MapRoomEvidence { id: string; through: number | null; dwellMin: number | null; heldMin: Stat | null }
export function mapRoomEvidence(session: RunSession, model: DesignModel | null): MapRoomEvidence[] {
  const ready = recordedMapReady(session), matched = matchingMapModel(session, model);
  const day = ready ? quietDay(session.plan, session.events, session.resolved.scenario.window.start_s, session.resolved.run.duration_s!) : null;
  const heldAvailable = !!matched && matched.runs.every(r => !!r.held);
  return (session.plan?.rooms ?? []).map(room => {
    const d = day?.rooms.get(room.id);
    return { id: room.id, through: d?.through ?? null, dwellMin: d ? d.stay_s / 60 : null,
      heldMin: heldAvailable ? statOf(matched!.runs.map(r => r.held!.rooms.filter(z => z.room === room.id && z.level === room.level).reduce((s, z) => s + z.s, 0) / 60)) : null };
  });
}
