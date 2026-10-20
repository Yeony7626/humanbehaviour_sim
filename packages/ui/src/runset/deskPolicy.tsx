// Desk policy switch (owner 2026-10-20; spec §2.5 `occupancy.desk_policy`, §8). Part of the run config, so the config hash,
// the run-set cache key and both A/B sides follow it.
import { DESK_POLICIES, type DeskPolicy, type PartialRunConfig } from '@behavior-sim/sim-core';

export type { DeskPolicy };

const LABEL: Record<DeskPolicy, string> = { assigned: 'assigned desks', 'hot-desk': 'hot-desking' };
const HINT = 'Assigned: each person has their own desk all day, drawn at random. Hot-desking: people take free desks in order of arrival, window side and away from circulation first; leftover desks stay empty.';

export function withDeskPolicy(config: PartialRunConfig, desk_policy: DeskPolicy): PartialRunConfig {
  return { ...config, occupancy: { ...config.occupancy, desk_policy } };
}

export function DeskPolicySelect({ value, onChange }: { value: DeskPolicy; onChange: (p: DeskPolicy) => void }) {
  return (
    <label className="seeds" title={HINT}>desks <select value={value} onChange={(e) => onChange(e.target.value as DeskPolicy)}>
      {DESK_POLICIES.map((p) => <option key={p} value={p}>{LABEL[p]}</option>)}
    </select></label>
  );
}
