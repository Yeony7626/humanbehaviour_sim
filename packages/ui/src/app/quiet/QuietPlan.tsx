// Quiet plan-first front door (owner 2026-11-03, row "Presentation tone: quiet and plan-first"; approved mockup
// docs/design/mockups/quiet-plan.html): the plan fills the screen under a thin bar (project, day, people); one soft layer
// at a time (plan only / where people go / where people stay / where eyes go), no traffic-light hue and no grades; a
// click on a room gives its day (visits, most people at once, typical stay, visits by hour) with links to the day
// stories, Replay at that moment and What-if. The evidence tabs stay one click away in the studio bar; model caveats
// stay on screen. All numbers are one simulated day (the replay day) read from its own event log.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GazeOutput, Plan, Room } from '@behavior-sim/sim-core';
import { hhmm } from '../../charts/core';
import { labelAnchor } from '../../layers/plan';
import { segDist } from '../../view/interact';
import { fitView, levelBox, toScreen, toWorld, type View } from '../../view/transform';
import { elementName } from '../design/model';
import { displayName, roomLabel } from '../names';
import type { RunSession } from '../session';
import { DayStories } from './DayStories';
import { floorsOf } from './floors';
import { streetFloorIndex } from '../../view/streetFloor';
import { howLong, quietDay, roomAt, stayLevels, type RoomDay } from './derive';
import { gazeTop, paintNames, paintOutline, paintQuietPlan } from './draw';
import { pencilNotes, type Note } from './notes';
import { indexLog, modelNotes, roster, walkedBy, type StoryCtx } from './stories';
import { contextNoteOfPlan, isContextLevel } from '../../view/residentialContext';
import './quiet.css';

export type QuietLayer = 'off' | 'go' | 'stay' | 'eyes';
const LAYERS: { id: QuietLayer; label: string; read: string }[] = [
  { id: 'off', label: 'Plan only', read: '' },
  { id: 'go', label: 'Where people go', read: 'thicker = more people through that door in the day; click a door' },
  { id: 'stay', label: 'Where people stay', read: 'darker = more minutes spent per m² (own desks included)' },
  { id: 'eyes', label: 'Where eyes go', read: 'darker = more looking at that floor, per m²' },
];
const WEEKDAY: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' };
/** Rooms named on the plan: the shared ones (cellular rooms, corridors and cores stay unnamed). */
const NAMED = new Set(['open-plan', 'cafe-kitchen', 'reception', 'meeting', 'wc', 'print-aux', 'amenity', 'lobby', 'laundry', 'bike-room', 'parcel-room', 'retail']);
const TAG_WORD: Record<string, string> = { 'open-plan': 'open plan', 'cafe-kitchen': 'café', meeting: 'meeting', 'print-aux': 'copy', reception: 'reception', wc: 'WC', amenity: 'amenity' };
const shortName = (r: Room) => { const l = roomLabel(r), t = l.code || l.name; return t.length <= 16 ? t : TAG_WORD[r.tag] ?? ''; };

export interface QuietPlanProps {
  session: RunSession;
  /** "ARCH540 Seagram floors 2–4 · A · private offices (91 desks)". */
  title: string;
  /** The A/B partner's short name, when the plan has one. */
  partner?: string;
  /** Floor to open on (index in `floorsOf`): a floor the user chose elsewhere; default the street floor. */
  floor?: number;
  gaze: GazeOutput | null;
  /** 0–1 while the gaze pass runs, else null. */
  gazeProgress: number | null;
  gazeEstimate: string;
  onComputeGaze: () => void;
  onCompare?: () => void;
  /** Replay at sim time t. */
  onSee: (t: number) => void;
  /** What-if, coming from a room. */
  onChange: (room: string) => void;
  /** Navigation design 2026-11-03: the layer shown (a map in Maps opens it); without it the plan keeps its own choice. */
  layer?: QuietLayer;
  /** The layer chips; off in "What the plan does" (the maps live in Maps). */
  showLayers?: boolean;
  /** The bottom-left model-notes line; off where the page shows one merged line instead. */
  showCaveats?: boolean;
  /** A pencil note was clicked: true = the host handled it (opened its finding), false = open the room card. */
  onNote?: (room: string) => boolean;
  /** Open "+ person" (a day story) on mount: the "Follow one person's day" map. */
  openStory?: boolean;
  /** Pencil notes on a plain plan too ("What the plan does"); without it they follow the layer. */
  notes?: boolean;
  /** The model notes of this day, for a host that shows them in one merged line. */
  onNotes?: (notes: readonly (readonly [string, string])[]) => void;
}

type Sel = { kind: 'room' | 'door'; id: string };

/** Width of a pencil note [px]. */
const NOTE_W = 196;
type Placed = Note & { x: number; y: number; ax: number; ay: number; lx: number; ly: number };
/** Notes in the margin on their room's side (left half of the stage → left margin), stacked in the order of the rooms'
 *  height on the plan, each with a leader from its edge to the room; heights estimated from the text length. The left
 *  margin keeps its foot free for the hint and the model notes. */
function placeNotes(plan: Plan, notes: readonly Note[], v: View, w: number, h: number): Placed[] {
  const est = (n: Note) => 18 * Math.ceil(n.text.length / 26) + 15 * Math.ceil(n.sub.length / 34) + 4;
  const at = notes.map((n) => { const [ax, ay] = toScreen(v, ...labelAnchor(plan.rooms.find((r) => r.id === n.room)!.polygon)); return { n, ax, ay }; });
  const out: Placed[] = [];
  for (const left of [true, false]) {
    let bottom = 8;
    for (const { n, ax, ay } of at.filter((a) => (a.ax < w / 2) === left).sort((a, b) => a.ay - b.ay)) {
      const x = left ? 22 : w - 22 - NOTE_W, y = Math.max(bottom, Math.min(ay - 16, h - est(n) - (left ? 70 : 8)));
      out.push({ ...n, x, y, ax, ay, lx: left ? x + NOTE_W + 4 : x - 4, ly: y + 10 });
      bottom = y + est(n) + 12;
    }
  }
  return out;
}

/** Pencil notes show when the host asks for them, else whenever a layer is on; never without notes to show. */
export const notesShown = (layer: QuietLayer, forced: boolean | undefined, n: number) => n > 0 && (forced ?? layer !== 'off');

export function QuietPlan(p: QuietPlanProps) {
  const { session } = p, plan: Plan = session.plan, cfg = session.resolved, done = session.state.phase === 'done';
  const start_s = cfg.scenario.window.start_s, duration = cfg.run.duration_s ?? 43200;
  const day = cfg.scenario.day_type === 'weekday' ? WEEKDAY[cfg.scenario.weekday] ?? 'Weekday' : cfg.scenario.day_type === 'saturday' ? 'Saturday' : 'Sunday';
  const [layer, setLayer] = useState<QuietLayer>(p.layer ?? 'stay');
  useEffect(() => { if (p.layer) setLayer(p.layer); }, [p.layer]);
  // Opens on the street floor (owner 2026-11-06), or the floor the host says the user chose; a pick here is kept until
  // another plan is shown.
  const [li, setLi] = useState(() => p.floor ?? streetFloorIndex(plan));
  const [liPlan, setLiPlan] = useState(plan);
  if (liPlan !== plan) { setLiPlan(plan); setLi(p.floor ?? streetFloorIndex(plan)); }
  // Floors as drawn: split levels sharing a name (L1 - Block 35 / 37 / 43) are one floor (owner 2026-11-05).
  const floors = useMemo(() => floorsOf(plan), [plan]);
  const floor = floors[Math.min(li, floors.length - 1)], level = floor.level, fp = floor.plan;
  const [sel, setSel] = useState<Sel | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [story, setStory] = useState<{ room?: string; person?: number } | null>(p.openStory ? {} : null);
  const [notesOpen, setNotesOpen] = useState(false);

  // The day's facts, once the replay day is simulated.
  const facts = useMemo(() => {
    if (!done) return null;
    const qd = quietDay(plan, session.events, start_s, duration), people = roster(plan, cfg), log = indexLog(session.events);
    const walked = session.trajectories ? walkedBy(session.trajectories) : new Map<number, { m: number; first: number; last: number }>();
    const ctx: StoryCtx = { plan, start_s, duration_s: duration, levels: session.levels, people, log, throughBy: qd.throughBy, walked };
    const targets = new Map(plan.targets.map((t) => [t.id, t]));
    // At desks: people (not visitors, who sit at their host's desk) with a stay at a desk.
    const atDesks = people.filter((x) => x.role !== 'visitor' && log.get(x.id)?.dwell.some((d) => d.target && targets.get(d.target)?.type === 'desk')).length;
    return { day: qd, ctx, came: new Set([...log.keys(), ...walked.keys()]).size, atDesks, notes: modelNotes(plan, people, log) };
  }, [session, done, plan, cfg, start_s, duration]);
  const onNotes = p.onNotes;
  useEffect(() => { onNotes?.(facts?.notes ?? []); }, [facts, onNotes]);

  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Pencil notes (owner 2026-11-03, "Four, scaled by people"): on every layer but "Plan only", in margins kept free.
  const pencil = useMemo(() => (facts ? pencilNotes(fp, facts.day, session.events, level, facts.came) : []), [facts, fp, session, level]);
  const showNotes = notesShown(layer, p.notes, pencil.length);
  const gutter = showNotes && size.w >= 900 ? NOTE_W + 34 : 0;
  const view = useMemo(() => {
    if (!(size.w > 2 * gutter && size.h > 0)) return null;
    const v = fitView(levelBox(fp, level), size.w - 2 * gutter, size.h, 1.5);
    return { ...v, ox: v.ox - gutter / v.scale };
  }, [fp, level, size, gutter]);
  const placed = useMemo(() => (view && showNotes ? placeNotes(fp, pencil, view, size.w, size.h) : []), [fp, pencil, view, showNotes, size]);

  const stay = useMemo(() => (facts && layer === 'stay' ? stayLevels(fp, facts.day, level) : undefined), [facts, layer, fp, level]);
  const doors = useMemo(() => {
    if (!facts || layer !== 'go') return undefined;
    const ds = fp.doors.filter((d) => d.level === level).map((d) => ({ d, n: facts.day.doors.get(d.id) ?? 0 })).filter((x) => x.n > 0);
    const mx = Math.max(1, ...ds.map((x) => x.n));
    return ds.map((x) => ({ id: x.d.id, seg: x.d.segment, share: Math.sqrt(x.n / mx) }));
  }, [facts, layer, fp, level]);
  const gazeLevel = p.gaze?.levels.find((l) => l.id === level) ?? null;
  const gaze = useMemo(() => (layer === 'eyes' && gazeLevel ? { level: gazeLevel, max: gazeTop(gazeLevel) } : undefined), [layer, gazeLevel]);
  const names = useMemo(() => fp.rooms.filter((r) => r.level === level && NAMED.has(r.tag)).map((r) => ({ room: r.id, text: shortName(r) })).filter((n) => n.text), [fp, level]);

  useEffect(() => {
    const c = cv.current;
    if (!c || !view) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(size.w * dpr); c.height = Math.round(size.h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintQuietPlan(ctx, view, size.w, size.h, fp, level, { stay, doors, gaze });
    paintNames(ctx, view, fp, names);
    if (hover && hover !== sel?.id) paintOutline(ctx, view, fp, hover, false);
    if (sel?.kind === 'room') paintOutline(ctx, view, fp, sel.id, true);
  }, [view, size, fp, level, stay, doors, gaze, names, hover, sel]);

  const local = (e: React.MouseEvent): [number, number] => { const r = cv.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const roomHit = (px: number, py: number) => (view ? roomAt(fp, level, ...toWorld(view, px, py))?.id ?? null : null);
  const doorHit = (px: number, py: number) => (view && doors ? doors.find((d) => segDist([...toScreen(view, d.seg[0][0], d.seg[0][1]), ...toScreen(view, d.seg[1][0], d.seg[1][1])], px, py) <= 6 + 4.5 * d.share)?.id ?? null : null);
  const click = (e: React.MouseEvent) => {
    if (!facts) return;
    const [x, y] = local(e), d = layer === 'go' ? doorHit(x, y) : null;
    if (d) { setSel({ kind: 'door', id: d }); return; }
    const r = roomHit(x, y);
    setSel(r ? { kind: 'room', id: r } : null);
  };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setSel(null); setStory(null); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);

  // Card anchor: the room's label point or the door's middle, kept inside the stage.
  const anchor = useMemo((): [number, number] | null => {
    if (!sel || !view) return null;
    if (sel.kind === 'door') { const d = plan.doors.find((x) => x.id === sel.id); return d ? toScreen(view, (d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2) : null; }
    const r = plan.rooms.find((x) => x.id === sel.id);
    return r ? toScreen(view, ...labelAnchor(r.polygon)) : null;
  }, [sel, view, plan]);
  const cardPos = anchor ? { left: Math.max(8, Math.min(anchor[0] + 28, size.w - 288)), top: Math.max(8, Math.min(anchor[1] - 110, size.h - 330)) } : undefined;

  const levelName = (i: number) => floors[i]?.name ?? '';
  const read = LAYERS.find((l) => l.id === layer)!.read;
  return (
    <div className="quiet" data-testid="quiet-plan">
      <div className="qbar">
        <b>{p.title}</b>
        {floors.length > 1
          ? <span className="qlevels" role="group" aria-label="floor">{floors.map((f, i) => f.members.every((m) => isContextLevel(plan, m)) ? null : <button key={f.level} className={i === li ? 'on' : ''} aria-pressed={i === li} title={f.members.length > 1 ? `${f.members.length} split levels drawn together; simulated as separate levels` : undefined} onClick={() => { setLi(i); setSel(null); }}>{f.name}</button>)}</span>
          : <span>{levelName(0)}</span>}
        <span className="sp" />
        <span className="chip" data-testid="quiet-day">{day} · {facts ? `${facts.came} people · ${facts.atDesks} at desks` : `simulating the day · ${Math.round((100 * session.state.t_s) / duration)} %`}</span>
        <button className="chip" disabled={!facts} onClick={() => setStory({})} title="follow one person's day, written from the log">+ person</button>
        {p.partner && p.onCompare && <button className="link" onClick={p.onCompare}>compare with {p.partner}</button>}
      </div>
      {contextNoteOfPlan(plan) && <p className="qnote" data-testid="context-note">{contextNoteOfPlan(plan)}</p>}
      <div className="qstage" ref={box}>
        <canvas ref={cv} style={{ width: size.w, height: size.h }} onClick={click} onMouseMove={(e) => setHover(roomHit(...local(e)))} onMouseLeave={() => setHover(null)}
          className={hover ? 'over' : ''} role="img" aria-label={`Plan of ${levelName(li)}: ${LAYERS.find((l) => l.id === layer)!.label.toLowerCase()}; click a room for its day`} />
        {layer === 'eyes' && !gazeLevel && (
          <div className="qwait" role="status">{p.gazeProgress !== null ? `Working out where eyes go · ${Math.round(100 * p.gazeProgress)} %` : <>Where eyes go takes its own pass over the day ({p.gazeEstimate}). <button className="link" onClick={p.onComputeGaze}>Work it out</button></>}</div>
        )}
        {placed.length > 0 && !story && (
          <>
            <svg className="qleaders" aria-hidden="true">{placed.map((n) => <g key={n.room}><path d={`M${n.lx},${n.ly} C${(n.lx + n.ax) / 2},${n.ly} ${(n.lx + n.ax) / 2},${n.ay} ${n.ax},${n.ay}`} /><circle cx={n.ax} cy={n.ay} r="3" /></g>)}</svg>
            {placed.map((n) => <button key={n.room} className="qnote" style={{ left: n.x, top: n.y }} data-testid="pencil-note" onClick={() => { if (!p.onNote?.(n.room)) setSel({ kind: 'room', id: n.room }); }}>{n.text}<i>{n.sub}</i></button>)}
          </>
        )}
        {sel && cardPos && facts && (sel.kind === 'room'
          ? <RoomCard plan={plan} room={sel.id} f={facts.day.rooms.get(sel.id)!} start_s={start_s} hour0={facts.day.hour0} day={day} style={cardPos}
              onClose={() => setSel(null)} onWho={() => setStory({ room: sel.id })} onSee={p.onSee} onChange={() => p.onChange(sel.id)} />
          : <DoorCard session={session} door={sel.id} start_s={start_s} style={cardPos} onClose={() => setSel(null)} />)}
        <div className="qcorner">
          <p className="qhint">{!facts ? 'The plan is ready; its day appears when the simulation finishes.' : showNotes ? 'Click any room for its day. Pencil notes mark what stands out; nothing is graded.' : 'Click any room for its day. Nothing is graded.'}</p>
          {p.showCaveats !== false && facts && facts.notes.length > 0 && (
            <div className="qnotes" data-testid="quiet-caveats">
              <span>Model notes: {facts.notes.map((n) => n[0]).join(' · ')}</span> <button className="link" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>{notesOpen ? 'less' : 'more'}</button>
              {notesOpen && <ul>{facts.notes.map((n) => <li key={n[0]}>{n[1]}</li>)}</ul>}
            </div>
          )}
        </div>
        {story && facts && <DayStories ctx={facts.ctx} room={story.room} person={story.person} notes={facts.notes} level={level}
          onPick={(id) => setStory({ ...story, person: id })} onClose={() => setStory(null)} />}
      </div>
      <div className="qfoot">
        {p.showLayers !== false && <div className="qlayers" role="radiogroup" aria-label="layer">
          {LAYERS.map((l) => <button key={l.id} role="radio" aria-checked={layer === l.id} className={layer === l.id ? 'on' : ''} disabled={!facts && l.id !== 'off'} onClick={() => { setLayer(l.id); setSel(null); }}>{l.label}</button>)}
        </div>}
        <span className="qread">{read}</span>
        <DayStrip session={session} start_s={start_s} duration={duration} onSee={p.onSee} />
      </div>
    </div>
  );
}

function RoomCard({ plan, room, f, start_s, hour0, day, style, onClose, onWho, onSee, onChange }: {
  plan: Plan; room: string; f: RoomDay; start_s: number; hour0: number; day: string; style: React.CSSProperties;
  onClose: () => void; onWho: () => void; onSee: (t: number) => void; onChange: () => void;
}) {
  const r = plan.rooms.find((x) => x.id === room)!, mx = Math.max(1, ...f.byHour), top = f.byHour.indexOf(Math.max(...f.byHour));
  const hh = (h: number) => `${String((hour0 + h) % 24).padStart(2, '0')}:00`;
  const places = r.capacity > 0 && !r.is_circulation ? `${r.capacity} place${r.capacity === 1 ? '' : 's'} · ` : '';
  return (
    <div className="qcard" style={style} role="dialog" aria-label={`${displayName(r)}: its day`} data-testid="quiet-card">
      <button className="qclose" onClick={onClose} aria-label="close">×</button>
      <h4>{displayName(r)}</h4>
      <div className="sub">{places}its day, {day}</div>
      {f.visits > 0 ? (
        <>
          <dl>
            <dt>Visits</dt><dd>{f.visits}</dd>
            <dt>Most people at once</dt><dd>{f.peak} ({hhmm(start_s + f.peak_t)})</dd>
            <dt>Typical stay</dt><dd>{howLong(f.typical_s)}</dd>
            {f.through > 0 && <><dt>Walked through, no stop</dt><dd>{f.through}</dd></>}
          </dl>
          <svg viewBox={`0 0 ${f.byHour.length * 18} 42`} width="100%" height="42" aria-label={`visits by hour, busiest ${hh(top)}`}>
            {f.byHour.map((v, i) => <rect key={i} x={i * 18} y={40 - (38 * v) / mx} width="14" height={(38 * v) / mx} className={i === top ? 'top' : ''} />)}
          </svg>
          <div className="sub">visits by hour, {hh(0)}–{hh(f.byHour.length)}</div>
        </>
      ) : <p className="sub">{f.through ? `Walked through ${f.through} times; nobody stopped here this day.` : 'Nobody stopped here this day.'}</p>}
      <div className="qlinks">
        {f.visits > 0 && <button className="link" onClick={onWho}>who comes here</button>}
        {f.visits > 0 && <button className="link" onClick={() => onSee(f.peak_t)}>see it at {hhmm(start_s + f.peak_t)}</button>}
        <button className="link" onClick={onChange}>try a change</button>
      </div>
      {f.visits > 0 && <p className="fine">"At once" counts people staying; people walking through are not counted.</p>}
    </div>
  );
}

/** A threshold on "where people go" (owner 2026-11-03, on the Movement callouts: name the door by what it joins and lead
 *  with what matters for the design: how many went through and whether anyone had to wait). */
function DoorCard({ session, door, start_s, style, onClose }: { session: RunSession; door: string; start_s: number; style: React.CSSProperties; onClose: () => void }) {
  const plan = session.plan, d = plan.doors.find((x) => x.id === door)!;
  const f = useMemo(() => {
    let n = 0, waits = 0, longest = 0;
    const byHour = new Map<number, number>();
    for (const e of session.events) {
      if (e.kind === 'door_crossing' && e.door === door) { n++; const h = Math.floor((start_s + e.t) / 3600); byHour.set(h, (byHour.get(h) ?? 0) + 1); }
      else if (e.kind === 'queue' && e.queue === door && e.t_served - e.t_join >= 1) { waits++; longest = Math.max(longest, e.t_served - e.t_join); }
    }
    const top = [...byHour].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    return { n, waits, longest, top };
  }, [session, door, start_s]);
  const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
  return (
    <div className="qcard" style={style} role="dialog" aria-label={`${elementName(plan, { id: door, kind: 'door', label: door })}: its day`} data-testid="quiet-door-card">
      <button className="qclose" onClick={onClose} aria-label="close">×</button>
      <h4>{elementName(plan, { id: door, kind: 'door', label: door })}</h4>
      <div className="sub">{d.width_m.toFixed(2)} m clear · its day</div>
      <dl>
        <dt>People through</dt><dd>{f.n}</dd>
        {f.top && <><dt>Busiest hour</dt><dd>{hh(f.top[0])}–{hh(f.top[0] + 1)} ({f.top[1]})</dd></>}
        <dt>Waiting</dt><dd>{f.waits ? `${f.waits} waited, longest ${howLong(f.longest)}` : 'nobody had to wait'}</dd>
      </dl>
    </div>
  );
}

/** People on the floor through the day (the replay day's 30 s series); a click opens Replay at that moment. */
function DayStrip({ session, start_s, duration, onSee }: { session: RunSession; start_s: number; duration: number; onSee: (t: number) => void }) {
  const [at, setAt] = useState<number | null>(null);
  const pts = session.series.map((s) => [s.t_s, s.byState.reduce((a, b) => a + b, 0)] as const);
  const W = 600, H = 34, mx = Math.max(1, ...pts.map((x) => x[1]));
  const best = pts.reduce<readonly [number, number] | null>((b, x) => (!b || x[1] > b[1] ? x : b), null);
  const X = (t: number) => (W * t) / (duration || 1), Y = (n: number) => H - 2 - ((H - 6) * n) / mx;
  const near = (t: number) => pts.reduce<readonly [number, number] | null>((b, x) => (!b || Math.abs(x[0] - t) < Math.abs(b[0] - t) ? x : b), null);
  const tOf = (e: React.MouseEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); return (duration * (e.clientX - r.left)) / r.width; };
  const shown = at !== null ? near(at) : best;
  return (
    <div className="qtime">
      <span>{hhmm(start_s)}</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onMouseMove={(e) => setAt(tOf(e))} onMouseLeave={() => setAt(null)} onClick={(e) => pts.length && onSee(tOf(e))}
        role="img" aria-label="people on the floor through the day; click to watch that moment in Replay">
        {pts.length > 1 && <polyline points={pts.map(([t, n]) => `${X(t).toFixed(1)},${Y(n).toFixed(1)}`).join(' ')} />}
        {shown && <line x1={X(shown[0])} x2={X(shown[0])} y1={0} y2={H} />}
      </svg>
      <span>{hhmm(start_s + duration)}</span>
      <span className="qtime-at">{shown ? `${hhmm(start_s + shown[0])} · ${shown[1]} on the floor${at === null ? ' (most)' : ''}` : 'people on the floor'}</span>
    </div>
  );
}
