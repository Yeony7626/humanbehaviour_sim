// Day stories panel (owner 2026-11-03; mockup docs/design/mockups/day-stories.html, drawn in the quiet tone): pick a
// person (everyone, or who comes to one room) and read their day, written by rules from the log (stories.ts), beside a
// small plan with the desk (D), the places visited in order (1, 2, …) and the rooms walked through without stopping.
import { useEffect, useMemo, useRef } from 'react';
import type { Plan } from '@behavior-sim/sim-core';
import { labelAnchor } from '../../layers/plan';
import { QUIET, withAlpha } from '../../view/theme';
import { fitView, levelBox, toScreen, type View } from '../../view/transform';
import { howLong } from './derive';
import { paintQuietPlan, polyPath } from './draw';
import { cameTo, dayStory, prose, roleName, type LineKind, type Story, type StoryCtx } from './stories';

const STAY_KINDS = new Set<LineKind>(['wc', 'cafe', 'print', 'lunch', 'meeting', 'visit', 'stay']);
const dotClass = (k: LineKind) => (STAY_KINDS.has(k) ? 'k-stay' : k === 'wait' || k === 'chance' || k === 'planned' ? 'k-other' : 'k-own');

export function DayStories({ ctx, room, person, notes, level, onPick, onClose }: {
  ctx: StoryCtx; room?: string; person?: number; notes: [string, string][]; level: string; onPick: (id: number) => void; onClose: () => void;
}) {
  const ids = useMemo(() => (room ? cameTo(ctx.log, room) : ctx.people.map((p) => p.id).filter((id) => ctx.log.has(id) || ctx.walked.has(id))), [ctx, room]);
  const list = useMemo(() => ids.map((id) => dayStory(ctx, id)), [ctx, ids]);
  const s = list.find((x) => x.id === person) ?? list[0];
  return (
    <div className="qstories" role="dialog" aria-label="day stories" data-testid="day-stories">
      <div className="qs-head">
        <button className="link" onClick={onClose}>← back to the plan</button>
        <h2>{room ? `Who comes to ${prose(ctx.plan, room)}` : "Follow one person's day"}</h2>
        <p className="sub">Written by fixed rules from this simulated day's own log: the same run always gives the same story, and every line is a logged event.</p>
      </div>
      <div className="qs-grid">
        <nav className="qs-people" aria-label="people">
          {list.map((x) => (
            <button key={x.id} className={x.id === s?.id ? 'on' : ''} aria-current={x.id === s?.id} onClick={() => onPick(x.id)}>
              <b>Person {x.id} · {roleName(x.role)}</b><span>{x.desk ? prose(ctx.plan, x.desk.room) : 'no desk'} · {x.hook}</span>
            </button>
          ))}
          {!list.length && <p className="sub">Nobody stayed here this day.</p>}
        </nav>
        {s && (
          <article className="qs-story" data-testid="day-story">
            <div className="qs-title"><h3>Person {s.id} · {roleName(s.role)}</h3><span className="sub">{s.desk ? `desk: ${prose(ctx.plan, s.desk.room)}` : 'no desk'}</span></div>
            <div className="qs-nums">
              <div><b>{s.walked_m} m</b>walked</div><div><b>{s.trips}</b>trips</div><div><b>{howLong(s.waited_s)}</b>waiting</div>
              <div><b>{s.chance}</b>chance meetings</div><div><b>{s.planned}</b>planned</div>
            </div>
            {s.shows && <p className="qs-shows">{s.shows}</p>}
            <div className="qs-cols">
              <ol className="qs-tl">
                {s.lines.map((l, i) => <li key={i}><span className="c">{l.clock}</span><span className={`dot ${dotClass(l.kind)}`} /><span>{l.text}{l.back && <span className="fine"> → back to desk</span>}</span></li>)}
              </ol>
              <div className="qs-plan">
                <StoryPlan plan={ctx.plan} s={s} level={s.desk ? ctx.plan.targets.find((t) => t.id === s.desk!.target)?.level ?? level : level} />
                <div className="qs-legend"><span><i className="sw own" />D desk</span><span><i className="sw stay" />places visited, in order</span><span><i className="sw thru" />walked through, never stopped</span></div>
                {notes.length > 0 && <div className="qs-notes"><b>Model notes</b><ul>{notes.map((n) => <li key={n[0]}>{n[1]}</li>)}</ul></div>}
              </div>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}

const W = 440;

function StoryPlan({ plan, s, level }: { plan: Plan; s: Story; level: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const b = useMemo(() => levelBox(plan, level), [plan, level]), h = Math.max(220, Math.min(520, Math.round((W * (b.y1 - b.y0 + 2)) / (b.x1 - b.x0 + 2))));
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1, v = fitView(b, W, h, 1);
    c.width = W * dpr; c.height = h * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintQuietPlan(ctx, v, W, h, plan, level);
    paintStory(ctx, v, plan, s, level);
  }, [plan, s, level, b, h]);
  return <canvas ref={cv} style={{ width: W, height: h }} role="img" aria-label={`Plan of this day: the desk, ${s.visited.length} places visited and ${s.through.length} rooms walked through`} />;
}

/** Desk room shaded, rooms walked through hatched (the most-crossed one labelled), places visited numbered in order. */
function paintStory(ctx: CanvasRenderingContext2D, v: View, plan: Plan, s: Story, level: string) {
  const rooms = new Map(plan.rooms.map((r) => [r.id, r])), at = (id: string) => { const r = rooms.get(id)!; return toScreen(v, ...labelAnchor(r.polygon)); };
  const through = s.through.filter(([id]) => rooms.get(id)?.level === level && !rooms.get(id)?.is_circulation);
  for (const [id] of through) {
    const r = rooms.get(id)!;
    ctx.save(); polyPath(ctx, v, r.polygon); ctx.clip();
    const xs = r.polygon.map((p) => toScreen(v, p[0], p[1]));
    const x0 = Math.min(...xs.map((p) => p[0])), x1 = Math.max(...xs.map((p) => p[0])), y0 = Math.min(...xs.map((p) => p[1])), y1 = Math.max(...xs.map((p) => p[1]));
    ctx.strokeStyle = withAlpha(QUIET.pencil, 0.45); ctx.lineWidth = 1; ctx.beginPath();
    for (let k = x0 - (y1 - y0); k < x1; k += 6) { ctx.moveTo(k, y1); ctx.lineTo(k + (y1 - y0), y0); }
    ctx.stroke(); ctx.restore();
  }
  const desk = s.desk && rooms.get(s.desk.room)?.level === level ? at(s.desk.room) : null;
  if (s.desk && desk) { ctx.save(); polyPath(ctx, v, rooms.get(s.desk.room)!.polygon); ctx.fillStyle = withAlpha(QUIET.ink, 0.07); ctx.fill(); ctx.restore(); }
  const visited = s.visited.filter((id) => rooms.get(id)?.level === level);
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 10px system-ui, sans-serif';
  if (desk) {
    ctx.strokeStyle = withAlpha(QUIET.ochre, 0.7); ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    for (const id of visited) { const [x, y] = at(id); ctx.beginPath(); ctx.moveTo(desk[0], desk[1]); ctx.lineTo(x, y); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  visited.forEach((id, i) => { const [x, y] = at(id); ctx.fillStyle = QUIET.ochre; ctx.beginPath(); ctx.arc(x, y, 8, 0, 2 * Math.PI); ctx.fill(); ctx.fillStyle = QUIET.paper; ctx.fillText(String(i + 1), x, y + 0.5); });
  if (desk) { ctx.fillStyle = QUIET.ink; ctx.beginPath(); ctx.arc(desk[0], desk[1], 9, 0, 2 * Math.PI); ctx.fill(); ctx.fillStyle = QUIET.paper; ctx.fillText('D', desk[0], desk[1] + 0.5); }
  if (through[0]) {
    const [x, y] = at(through[0][0]), text = `walked through ${through[0][1]}×`;
    ctx.font = '600 11px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = QUIET.ink; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 18, w, 16, 4); ctx.fill();
    ctx.fillStyle = QUIET.paper; ctx.fillText(text, x, y - 10);
  }
  ctx.restore();
}
