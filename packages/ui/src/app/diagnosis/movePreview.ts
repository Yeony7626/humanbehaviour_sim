import type { Plan, TrajectoryStore, Variant } from '@behavior-sim/sim-core';
import type { Move } from './derive';
import { emptyVariant, evaluate, nextElementId, placeSegment } from '../../whatif/model';
import { presetOf } from '../../whatif/presets';
import { expandTemplate } from '../../whatif/templates';
import { placementCtxFor } from '../../whatif/edgeCtx';

/** Expand the same edit as Test this, without changing the user's variant or running a simulation. */
export interface MovePreview { plan: Plan | null; note: string; variant?: Variant }
export function previewMove(base: Plan, raw: unknown, move: Move, store?: TrajectoryStore): MovePreview {
  const a = move.action;
  if (!a) return { plan: base, note: 'Keep the existing arrangement' };
  if (a.kind === 'new-plan') return { plan: null, note: a.note };
  if (a.kind === 'suggest-layouts') return { plan: null, note: 'Choose a furniture arrangement to preview and test' };
  try {
    const v = emptyVariant(base, 'drawing-preview', move.title);
    if (a.kind === 'element') {
      const preset = presetOf(a.preset);
      if (!preset) return { plan: null, note: 'This element needs to be drawn in the editor' };
      v.edits = [{ op: 'add', element: placeSegment(preset, nextElementId([base], preset.key), a.level, a.segment[0], a.segment[1]) }];
    } else {
      if (!raw) return { plan: null, note: 'Open this plan to preview its edits' };
      v.edits = expandTemplate(a.template, raw, structuredClone(a.params), placementCtxFor(a.template, a.params, raw, base, store) ?? undefined);
    }
    const result = evaluate(base, v, raw);
    return { plan: result.applied, variant: result.applied ? v : undefined, note: result.applied ? 'Proposed geometry · not yet simulated' : 'Adjust this move in the editor before testing' };
  } catch {
    return { plan: null, note: 'Adjust this move in the editor before testing' };
  }
}

export function seatingChange(base: Plan, proposed: Plan | null): string {
  if (!proposed) return 'Depends on the drawn option';
  const count = (p: Plan, type: string) => p.targets.filter(t => t.type === type).length;
  const desks = count(proposed, 'desk') - count(base, 'desk'), seats = count(proposed, 'seat') - count(base, 'seat');
  const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`;
  const removed = base.obstacles.filter(o => !proposed.obstacles.some(p => p.id === o.id)).length;
  const added = proposed.obstacles.filter(o => !base.obstacles.some(p => p.id === o.id)).length;
  const capacity = (p: Plan) => p.rooms.reduce((n, room) => n + room.capacity, 0);
  const capacityDelta = capacity(proposed) - capacity(base);
  const destinations = `${desks ? `${signed(desks)} modelled desk destinations` : `${count(base, 'desk')} modelled desk destinations unchanged`} · ${seats ? `${signed(seats)} other seat destinations` : `${count(base, 'seat')} seat destinations unchanged`}.`;
  const objects = [removed ? `${removed} drawn furniture / obstacle object${removed === 1 ? '' : 's'} removed` : '', added ? `${added} drawn furniture / obstacle object${added === 1 ? '' : 's'} added` : ''].filter(Boolean).join('; ');
  return `${objects ? `${objects}. ` : ''}${destinations} ${capacityDelta ? `Summed room capacity ${signed(capacityDelta)}.` : 'Simulation room capacity unchanged.'}${removed ? ' Check physical workstation provision: destinations do not prove usable desks remain.' : ''}`;
}
