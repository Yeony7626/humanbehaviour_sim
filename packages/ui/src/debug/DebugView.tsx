// Throwaway Phase 2 debug view: rooms + doors of one level on a canvas, actor dots from the latest worker frame.
// Replaced by the real visualisation in Phase 6.
import { useEffect, useRef, useState } from 'react';
import { decodeFrame, loadPlan, type FromWorker, type PartialRunConfig, type Plan } from '@behavior-sim/sim-core';
import planJson from '../../../../fixtures/plans/office-floor.json';
import { browserPort, createClient } from '../worker/workerClient';

const CONFIG: PartialRunConfig = {
  run: { seed: 42, duration_s: 600, walk_cell_m: 0.25 },
  population: {
    actors: [
      { arrive_s: 0, agenda: [{ target: 'L01-work-t0', dwell_s: 60 }, { level: 'L01', point: [27.5, 3], dwell_s: 20 }, { target: 'L00-cafe-t1', dwell_s: 40 }] },
      { arrive_s: 8, role: 'visitor', agenda: [{ target: 'L00-counter', dwell_s: 30 }, { target: 'L01-office-t0', dwell_s: 90 }] },
      { arrive_s: 15, agenda: [{ target: 'L00-cafe-t3', dwell_s: 25 }, { target: 'L01-work-t4', dwell_s: 120 }] },
    ],
  },
};
const STATE_COLOUR = ['#444', '#aaa', '#4caf50', '#ff9800', '#9c27b0', '#2196f3', '#e91e63', '#f06292'];
const STATE_NAME = ['inactive', 'routing', 'moving', 'queued', 'riding', 'stair', 'sitting', 'standing'];
const SCALE = 24; // px per metre

export function DebugView() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [plan] = useState(() => { const p = loadPlan(planJson); if (Array.isArray(p)) throw new Error(p.map((e) => e.message).join('; ')); return p as Plan; });
  const [level, setLevel] = useState(0);
  const [frame, setFrame] = useState<Float32Array | null>(null);
  const [status, setStatus] = useState('init…');
  const [speed, setSpeedState] = useState(1);
  const client = useRef<ReturnType<typeof createClient> | null>(null);
  const maxActors = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL('../worker/simWorker.entry.ts', import.meta.url), { type: 'module' });
    const c = createClient(browserPort(w), 'debug');
    client.current = c;
    c.on((m: FromWorker) => {
      if (m.type === 'frames') { maxActors.current ||= (m.buffer.length / m.count - 2) / 6; setFrame(m.buffer.subarray((m.count - 1) * (m.buffer.length / m.count))); }
      if (m.type === 'progress') setStatus(`t = ${m.t_s.toFixed(1)} s · ${m.steps_per_wall_s.toFixed(0)} steps/s`);
      if (m.type === 'done') setStatus(`done · ${m.runRecord.steps} steps · arrived ${m.runRecord.population.arrived} departed ${m.runRecord.population.departed}`);
      if (m.type === 'error') setStatus(`error ${m.code}: ${m.message}`);
    });
    c.init(planJson, CONFIG).then((r) => { maxActors.current = r.max_actors; setStatus('ready'); });
    return () => w.terminate();
  }, []);

  useEffect(() => {
    const cv = canvas.current!, ctx = cv.getContext('2d')!;
    const lv = plan.levels[level];
    const rooms = plan.rooms.filter((r) => r.level === lv.id);
    const xs = rooms.flatMap((r) => r.polygon.map((p) => p[0])), ys = rooms.flatMap((r) => r.polygon.map((p) => p[1]));
    const x0 = Math.min(...xs) - 1, y1 = Math.max(...ys) + 1;
    cv.width = (Math.max(...xs) - x0 + 1) * SCALE; cv.height = (y1 - Math.min(...ys) + 1) * SCALE;
    const X = (x: number) => (x - x0) * SCALE, Y = (y: number) => (y1 - y) * SCALE; // Y up (Rhino frame)
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, cv.width, cv.height);
    for (const r of rooms) {
      ctx.beginPath();
      r.polygon.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
      ctx.closePath();
      ctx.fillStyle = r.is_circulation ? '#1e2a1e' : '#1e1e2e'; ctx.fill();
      ctx.strokeStyle = '#777'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#888'; ctx.font = '11px system-ui';
      const cx = r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length, cy = r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length;
      ctx.fillText(`${r.id} (${r.tag})`, X(cx) - 30, Y(cy));
    }
    ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 4;
    for (const d of plan.doors.filter((d) => d.level === lv.id)) { ctx.beginPath(); ctx.moveTo(X(d.segment[0][0]), Y(d.segment[0][1])); ctx.lineTo(X(d.segment[1][0]), Y(d.segment[1][1])); ctx.stroke(); }
    ctx.fillStyle = '#90caf9';
    for (const v of plan.vertical_links) for (const s of v.stops.filter((s) => s.level === lv.id)) { ctx.fillRect(X(s.point[0]) - 5, Y(s.point[1]) - 5, 10, 10); ctx.fillText(v.id, X(s.point[0]) + 7, Y(s.point[1]) + 4); }
    for (const t of plan.targets.filter((t) => t.level === lv.id)) { ctx.fillStyle = '#555'; ctx.fillRect(X(t.point[0]) - 2, Y(t.point[1]) - 2, 4, 4); }
    if (frame && maxActors.current) {
      const f = decodeFrame(frame, 0, maxActors.current);
      f.actors.forEach((a, id) => {
        if (a.state === 0 || a.level !== level) return;
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), 6, 0, 2 * Math.PI); ctx.fillStyle = STATE_COLOUR[a.state]; ctx.fill();
        ctx.beginPath(); ctx.moveTo(X(a.x), Y(a.y)); ctx.lineTo(X(a.x + 0.5 * Math.cos(a.heading)), Y(a.y + 0.5 * Math.sin(a.heading))); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.fillText(`${id} ${STATE_NAME[a.state]}`, X(a.x) + 8, Y(a.y) - 8);
      });
    }
  }, [plan, level, frame]);

  const setSpeed = (f: number) => { setSpeedState(f); client.current?.speed(f); };
  return (
    <div style={{ padding: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <strong>behavior-sim P2 debug</strong>
        <button onClick={() => client.current?.start()}>start</button>
        <button onClick={() => client.current?.pause()}>pause</button>
        <button onClick={() => client.current?.step(10)}>step ×10</button>
        <label>speed ×<input type="number" value={speed} min={0} step={1} onChange={(e) => setSpeed(Number(e.target.value))} style={{ width: 60 }} /></label>
        <select value={level} onChange={(e) => setLevel(Number(e.target.value))}>{plan.levels.map((l, i) => <option key={l.id} value={i}>{l.id}</option>)}</select>
        <span>{status}</span>
      </div>
      <canvas ref={canvas} />
      <div style={{ marginTop: 6, color: '#888' }}>{STATE_NAME.map((n, i) => <span key={n} style={{ marginRight: 10 }}><span style={{ color: STATE_COLOUR[i] }}>●</span> {n}</span>)}</div>
    </div>
  );
}
