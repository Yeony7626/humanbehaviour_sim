import type {RunSession} from '../../app/session';
import {displayName} from '../../app/names';
/** Recorded observables of an explicit public study; keeps operational claims bounded by the available evidence. */
export function PublicStudyEvidence({session}:{session:RunSession}) {
  const actors=session.config.population?.actors;
  if(!actors?.some(a=>a.role==='visitor'))return null;
  const record=session.record;
  const roles=['visitor','staff'] as const;
  const dwells=new Map<string,number>();
  for(const e of session.events)if(e.kind==='dwell')dwells.set(e.room,(dwells.get(e.room)??0)+Math.max(0,e.t1-e.t0));
  return <details className="native-diagnostics"><summary>Customer and staff study evidence</summary>
    <p>Explicit demand and dwell are scenario assumptions. Targets beginning “native-estimated” are estimated places, not measured seats. Purchase/service queues, takeaway demand and staffing forecasts are outside this study.</p>
    <table><caption>Role travel recorded for this run</caption><thead><tr><th>Role</th><th>Scheduled actors</th><th>Mean travel</th><th>Mean distance</th></tr></thead><tbody>{roles.map(role=>{const stats=record?.summary.per_role[role];return <tr key={role}><th>{role==='visitor'?'Customers':'Staff'}</th><td>{actors.filter(a=>a.role===role).length}</td><td>{stats?`${stats.travel_time_s_mean.toFixed(1)} s`:'Pending'}</td><td>{stats?`${stats.distance_m_mean.toFixed(1)} m`:'Pending'}</td></tr>;})}</tbody></table>
    {record&&<p>{record.population.arrived} arrived; {record.population.departed} departed across all roles. A recorded departure alone does not establish that every intended destination was reached.</p>}
    {dwells.size>0&&<ul aria-label="Recorded venue dwell">{[...dwells].map(([rid,seconds])=><li key={rid}>{displayName(session.plan.rooms.find(r=>r.id===rid),rid)}: {(seconds/60).toFixed(1)} person-minutes of recorded dwell</li>)}</ul>}
    <p>Use door counts, crowding and encounter layers to locate conflicts. Missing source links or destinations block affected journeys during review and are source limitations, not successful connected trips.</p>
  </details>;
}
