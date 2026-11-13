import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RunSession } from '../session';
import { hhmm } from '../../charts/core';
import { howLong, roomAt } from '../quiet/derive';
import { prose, type Story } from '../quiet/stories';
import { buildBrief, candidateGroup, filterStories, momentIndex, playbackSpan, poseAt, routeCounts, stepFreeRequired, type PersonFilters } from './data';
import { PixelPerson } from './PixelPerson';
import { PersonaPlan } from './PersonaPlan';
import { officeDayLines } from '../workspace/scenarioReceipt';
import './persona.css';

const PersonaEye = lazy(() => import('./PersonaEye'));
interface KeptChooser { key: number; config: RunSession['resolved']; plan: RunSession['plan']; ready: RunSession['ready']; chosen: number | null; all: boolean; filters: PersonFilters; origin: string }
const keptChoosers = new WeakMap<RunSession, KeptChooser>();
let chooserKey = 0;

export function PersonaDay({ session }: { session: RunSession }) {
  const [, redraw] = useState(0);
  useEffect(() => session.onChange(() => redraw(n => n + 1)), [session]);
  let kept = keptChoosers.get(session);
  if (!kept || kept.config !== session.resolved || kept.plan !== session.plan || kept.ready !== session.ready) {
    kept = { key: ++chooserKey, config: session.resolved, plan: session.plan, ready: session.ready, chosen: null, all: false, filters: { search: '', group: '', route: '' }, origin: '' };
    keptChoosers.set(session, kept);
  }
  return <PersonaDayView key={kept.key} session={session} kept={kept} />;
}

function PersonaDayView({ session, kept }: { session: RunSession; kept: KeptChooser }) {
  const ready = session.state.phase === 'done';
  const brief = useMemo(() => ready ? buildBrief(session) : null, [session, ready]);
  const [chosen, setChosen] = useState<number | null>(kept.chosen);
  const [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(60);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [time, setTime] = useState(session.replay.time());
  const [scrub, setScrub] = useState<number | null>(null);
  const [all, setAll] = useState(kept.all);
  const [filters, setFilters] = useState<PersonFilters>(kept.filters);
  const playButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null), listHeading = useRef<HTMLHeadingElement>(null), root = useRef<HTMLElement>(null);
  const pendingFocus = useRef<'replay' | 'list' | null>(null);
  const origin = useRef(kept.origin);
  useEffect(() => { Object.assign(kept, { chosen, all, filters, origin: origin.current }); }, [kept, chosen, all, filters]);
  useLayoutEffect(() => {
    if (pendingFocus.current === 'replay') heading.current?.focus();
    if (pendingFocus.current === 'list') {
      const button = [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-person-origin]') ?? [])].find(button => button.dataset.personOrigin === origin.current);
      (button ?? listHeading.current)?.focus();
    }
    pendingFocus.current = null;
  }, [chosen]);
  const lock = useRef(false), alive = useRef(true), playingRef = useRef(false);
  const story = brief?.stories.find(s => s.id === chosen);
  const candidate = brief?.candidates.find(c => c.story.id === chosen);
  const plannedDay = brief?.ctx.people?.find(person => person.id === chosen)?.officeDay;
  const pose = chosen === null ? null : poseAt(session.replay.frame(), chosen);
  const index = story ? momentIndex(story, time) : -1;
  const now = story?.lines[index];
  const [first, last] = story && brief ? playbackSpan(brief.ctx, story) : [0, 0];
  const stop = () => { playingRef.current = false; setPlaying(false); };
  useEffect(() => {
    alive.current = true;
    const off = session.replay.onChange(() => setTime(session.replay.time()));
    return () => { alive.current = false; playingRef.current = false; off(); };
  }, [session]);

  // One worker operation at a time. A paused/unmounted player never schedules a follow-up request.
  const seek = async (t: number) => {
    if (lock.current) return;
    stop(); lock.current = true; setBusy(true); setError(''); setScrub(null);
    // Events can fall between recorded frames. Open the first frame at/after the event,
    // otherwise a cached nearest-frame seek can leave Next moment pointing at that same event.
    const frameDt = session.replay.info().frame_dt_s || 0.5;
    const atOrAfter = Math.ceil((t - 1e-6) / frameDt) * frameDt;
    try { await session.replay.seek(Math.max(0, Math.min(atOrAfter, brief?.ctx.duration_s ?? atOrAfter))); }
    catch (e) { if (alive.current) setError(`Could not open this moment. ${e instanceof Error ? e.message : String(e)}`); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  const choose = (s: Story, from: string) => { if (lock.current) return; origin.current = from; pendingFocus.current = 'replay'; setChosen(s.id); void seek(s.lines[0]?.t ?? 0); };
  // Keep async seek controls focusable. ARIA announces their unavailable state;
  // the same lock that serializes worker requests enforces it immediately.
  const seekFromControl = (t: number) => { if (!lock.current && !playingRef.current) void seek(t); };
  useEffect(() => {
    if (!playing || !story) return;
    let cancelled = false, timer: ReturnType<typeof setTimeout>;
    const step = async () => {
      if (cancelled || !playingRef.current) return;
      if (lock.current) { timer = setTimeout(step, 100); return; }
      lock.current = true;
      try {
        const before = session.replay.time(), frameDt = session.replay.info().frame_dt_s || 0.1;
        const n = Math.max(1, Math.floor(Math.min(speed * 0.1, last - before) / frameDt));
        await session.replay.advance(n);
        const after = session.replay.time();
        if (after >= last - frameDt || after <= before) { if (!cancelled && alive.current) stop(); return; }
      } catch (e) {
        if (!cancelled && alive.current) { setError(`Playback stopped. ${e instanceof Error ? e.message : String(e)}`); stop(); }
      } finally { lock.current = false; }
      if (!cancelled && playingRef.current) timer = setTimeout(step, 100);
    };
    timer = setTimeout(step, 100);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [playing, speed, session, story, last]);

  if (!brief) {
    const duration = session.resolved.run.duration_s ?? 43200;
    const reached = Math.max(0, Math.min(duration, session.state.t_s || 0));
    const percent = Math.min(99, Math.floor(100 * reached / Math.max(1, duration)));
    const start = session.resolved.scenario.window.start_s;
    return <section className="persona-day" aria-label="Follow one person's day">
      <h1>Meet the people who use this space.</h1>
      {session.state.phase === 'error' ? <p role="alert">The day could not finish: {session.state.message}</p> : <div className="persona-preparing">
        <p>Their stories will appear when the recorded day is ready. Preparing a full office day can take several minutes.</p>
        <progress aria-label="Recorded day progress" max={100} value={percent} />
        <p role="status">{reached > 0 ? `${percent}% recorded · ${hhmm(start + reached)} of ${hhmm(start + duration)}` : 'Preparing the plan and arrival schedules…'}</p>
        <p>You can explore the other maps while this runs. The characters will appear here automatically; refreshing starts the recording again.</p>
      </div>}
    </section>;
  }
  const weekdays: Record<string, string> = { monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday' };
  const weekday = session.resolved.scenario.day_type === 'weekday' ? weekdays[session.resolved.scenario.weekday] ?? 'Weekday' : session.resolved.scenario.day_type;
  const routes = routeCounts(brief.ctx, brief.stories), matches = filterStories(brief.ctx, brief.stories, filters);
  const groups = [...new Map(brief.stories.map(s => candidateGroup(brief.ctx, s)))].sort(([a], [b]) => a.localeCompare(b));
  if (!story) return <section ref={root} className="persona-day" aria-label="Follow one person's day" data-testid="persona-brief">
    <header className="persona-intro"><span className="persona-eyebrow">A day in this plan · {weekday} · first simulated day</span><h1>{brief.people} {brief.people === 1 ? 'person uses' : 'people use'} this space in this simulated day.</h1><p>Choose a recorded person to follow their route and day.</p></header>
    <div className="persona-stats" aria-label="The day's numbers"><div><b>{brief.atDesks}</b><span>people used a desk</span></div><div><b>{brief.peak}</b><span>most people present · {hhmm(brief.ctx.start_s + brief.peakTime)}</span></div><div><b>{brief.meetings}</b><span>recorded meetings</span></div><div><b>{brief.candidates.length}</b><span>people to explore</span></div></div>
    <h2 ref={listHeading} tabIndex={-1}>Whose day would you like to follow?</h2><p className="persona-sub">Up to eight recorded people with different activities and route needs. Appearance is illustrative; it does not indicate disability.</p>
    <p className="persona-route-summary">Step-free route required: {routes.recorded} recorded of {routes.configured} configured people in this run. {routes.configured > routes.recorded && 'Some configured people have no recorded journey in this window; the reason is not established.'} Route needs are model settings, not verified physical accessibility.</p>
    {!brief.people && <p className="persona-empty">No people were recorded. Check the plan's population and arrival settings, then run the day again.</p>}
    <div className="persona-candidates">{brief.candidates.map(c => { const day = brief.ctx.people?.find(person => person.id === c.story.id)?.officeDay; return <button key={c.key} data-person-origin={`card-${c.story.id}`} className="persona-card" onClick={() => choose(c.story, `card-${c.story.id}`)} disabled={busy}>
      <PixelPerson id={c.story.id} /><span className="persona-eyebrow">1 of {c.count} in this group</span><h3>{c.title}</h3><p>{c.story.desk ? prose(session.plan, c.story.desk.room) : c.story.role || 'Recorded person'}</p>{stepFreeRequired(brief.ctx, c.story.id) && <span className="persona-route-badge">Step-free route required</span>}<span>{c.story.trips} trips · {howLong(c.story.waited_s)} waiting</span><small>Person {c.story.id} · {day ? `Planned ${hhmm(day.arrival_clock_s)}–${hhmm(day.departure_clock_s)}` : `Recorded ${c.story.lines[0]?.clock}–${c.story.lines.at(-1)?.clock}`}</small><b className="persona-follow">Follow this person →</b>
    </button>; })}</div>
    {!!brief.people && <details open={all} onToggle={e => setAll(e.currentTarget.open)} className="persona-everyone"><summary>Search all {brief.people} recorded {brief.people === 1 ? 'person' : 'people'}</summary>{all && <>
      <div className="persona-filters"><label>Person number or space<input type="search" aria-label="Person number or space" value={filters.search} onChange={e => setFilters(f => ({ ...f, search: e.target.value }))} /></label><label>Activity group<select aria-label="Activity group" value={filters.group} onChange={e => setFilters(f => ({ ...f, group: e.target.value }))}><option value="">All activity groups</option>{groups.map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label><label>Route requirement<select aria-label="Route requirement" value={filters.route} onChange={e => setFilters(f => ({ ...f, route: e.target.value as PersonFilters['route'] }))}><option value="">All route requirements</option><option value="step-free">Step-free route required</option><option value="other">No step-free requirement configured</option></select></label><button onClick={() => setFilters({ search: '', group: '', route: '' })}>Clear filters</button></div>
      <p role="status">{matches.length ? `${matches.length} recorded ${matches.length === 1 ? 'person matches' : 'people match'}.` : 'No recorded people match. Try another search or clear the filters.'}</p>
      <div className="persona-person-list">{matches.map(s => <button key={s.id} data-person-origin={`list-${s.id}`} onClick={() => choose(s, `list-${s.id}`)} disabled={busy}>Person {s.id} · {s.desk ? prose(session.plan, s.desk.room) : s.role || 'recorded person'} · {s.trips} trips{stepFreeRequired(brief.ctx, s.id) && <span className="persona-route-badge">Step-free route required</span>}</button>)}</div>
    </>}</details>}
    <p className="persona-foot">Simulated journeys, not observations of real occupants. Peak presence is sampled from this day only. {officeDayLines(session.resolved)[0]}</p>
  </section>;

  const title = candidate?.title ?? `Person ${story.id}`;
  const fallback = session.plan.levels.findIndex(l => l.id === session.plan.rooms.find(r => r.id === (now?.room ?? story.desk?.room))?.level);
  const currentRoom = pose && session.plan.levels[pose.level] ? roomAt(session.plan, session.plan.levels[pose.level].id, pose.x, pose.y) : null;
  const activity = pose ? `${pose.state === 6 ? 'Seated' : pose.state <= 2 ? 'Walking' : 'Standing or waiting'}${currentRoom ? ` in ${prose(session.plan, currentRoom.id)}` : ''}` : 'Outside the plan or travelling between floors';
  return <section className="persona-day persona-playing" aria-label="One person's replay" data-testid="persona-replay">
    <header className="persona-replay-head"><button onClick={() => { stop(); pendingFocus.current = 'list'; setChosen(null); }} disabled={busy}>← Choose another person</button><div><h1 ref={heading} tabIndex={-1}>{title}</h1><p>Person {story.id} · {story.desk ? prose(session.plan, story.desk.room) : story.role || 'Recorded person'} · {weekday}</p>{stepFreeRequired(brief.ctx, story.id) && <p className="persona-route-badge">Step-free route required · a configured route rule, not a disability identity.</p>}{plannedDay && <p>Planned office day: arrive {hhmm(plannedDay.arrival_clock_s)} · {howLong(plannedDay.work_s)} work · {howLong(plannedDay.lunch_s)} lunch · begin leaving {hhmm(plannedDay.departure_clock_s)}. The moments below are recorded outcomes.</p>}</div></header>
    <section className="persona-controls" aria-label="Playback controls"><div>
      <button ref={playButton} aria-disabled={busy || (time >= last && !playing)} onClick={() => { if (playingRef.current) { stop(); return; } if (lock.current) return; if (session.replay.time() < last) { playingRef.current = true; setPlaying(true); } }}>{playing ? 'Pause' : 'Play their day'}</button>
      <button aria-disabled={busy || playing || time <= first} onClick={() => { if (time > first) seekFromControl(story.lines[Math.max(0, index - 1)]?.t ?? first); }}>← Previous moment</button>
      <button aria-disabled={busy || playing || index >= story.lines.length - 1} onClick={() => { if (index < story.lines.length - 1) seekFromControl(story.lines[Math.min(story.lines.length - 1, index + 1)].t); }}>Next moment →</button>
      <label>Speed <select value={speed} onChange={e => setSpeed(Number(e.target.value))}><option value={1}>1×</option><option value={10}>10×</option><option value={60}>60×</option><option value={300}>300×</option></select></label>
      <button aria-disabled={busy || playing} onClick={() => seekFromControl(first)}>Restart</button>
    </div>
      <label className="persona-scrub">{hhmm(brief.ctx.start_s + first)}<input aria-label="Person's day time" aria-valuetext={hhmm(brief.ctx.start_s + (scrub ?? Math.max(first, Math.min(last, Number.isFinite(time) ? time : first))))} type="range" min={first} max={Math.max(first, last)} step={1} value={scrub ?? Math.max(first, Math.min(last, Number.isFinite(time) ? time : first))} disabled={playing || first === last} aria-disabled={busy || playing || first === last} aria-busy={busy} onChange={e => { if (!lock.current && !playingRef.current) setScrub(Number(e.target.value)); }} onPointerDown={e => { if (lock.current) e.preventDefault(); }} onPointerUp={e => seekFromControl(Number(e.currentTarget.value))} onKeyDown={e => { if (lock.current && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) e.preventDefault(); }} onKeyUp={e => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) seekFromControl(Number(e.currentTarget.value)); }} />{hhmm(brief.ctx.start_s + last)}</label>
      {busy && <p role="status">Loading the recorded moment…</p>}{error && <p role="alert">{error}</p>}
    </section>
    <div className="persona-replay-grid"><div><div className="persona-views">
      <PersonaPlan session={session} person={story.id} pose={pose} time={time} fallbackLevel={Math.max(0, fallback)} />
      <Suspense fallback={<p role="status">Opening the eye-level view…</p>}><PersonaEye session={session} pose={pose} time={time} /></Suspense>
      </div>
      <div className="persona-now"><PixelPerson id={story.id} moving={playing && !!pose && pose.state <= 2} /><div><span className="persona-eyebrow">{hhmm(brief.ctx.start_s + (Number.isFinite(time) ? time : first))} · Now</span><h2>{busy ? 'Opening this moment…' : activity}</h2>{now && <p>Latest recorded moment: {now.text}</p>}</div></div>
    </div><aside className="persona-today"><div className="persona-today-heading"><h2>Their day</h2><button className="persona-playback-link" onClick={() => playButton.current?.focus()}>Back to playback controls</button></div><div className="persona-person-stats"><span><b>{story.walked_m} m</b> walked</span><span><b>{story.trips}</b> trips</span><span><b>{howLong(story.waited_s)}</b> waiting</span><span><b>{story.chance}</b> chance encounters</span></div>
      {story.shows && <p className="persona-meaning">{story.shows}</p>}
      <ol>{story.lines.map((line, i) => <li key={i}><button aria-current={i === index ? 'step' : undefined} aria-disabled={busy || playing} onClick={() => seekFromControl(line.t)}><time>{line.clock}</time><span>{line.text}</span></button></li>)}</ol>
    </aside></div>

    <p className="persona-foot">{plannedDay ? 'The planned workday excludes lunch and includes ordinary office activities. Exit walking and queues can delay leaving; the recording may end before the final exit is observed.' : session.resolved.parameters?.office_day ? 'The bounded workday applies to generated office workers, including reception staff. This person follows their own role or source schedule.' : 'This person’s arrival and departure follow building occupancy assumptions. Individual work-shift lengths are not currently constrained, so a long simulated stay is not evidence of a typical working day.'}</p>
  </section>;
}
