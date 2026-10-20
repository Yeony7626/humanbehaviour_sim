// HTML overlays of a plan canvas (P6 visual review round 2, R2F1 / R2F7b): a custom tooltip that appears 150 ms after
// the cursor settles on something (replaces the native title), a popover anchored to a clicked door / Q2 element / room,
// and a short "use Ctrl + wheel to zoom" hint.
import { useEffect, useRef, useState } from 'react';

export interface Pop { title: string; lines: string[]; x: number; y: number }
export const TIP_DELAY_MS = 150;

export function usePlanTips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [hint, setHint] = useState(false);
  const timer = useRef(0), hintTimer = useRef(0), cur = useRef('');
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(hintTimer.current); }, []);
  return {
    tip, pop, hint, setPop,
    /** Cursor over `text` at (x, y): show it after TIP_DELAY_MS; '' hides it. */
    hover(text: string, x: number, y: number) {
      if (text === cur.current) { if (text) setTip((t) => (t ? { ...t, x, y } : t)); return; }
      cur.current = text; clearTimeout(timer.current); setTip(null);
      if (text) timer.current = window.setTimeout(() => setTip({ text, x, y }), TIP_DELAY_MS);
    },
    clearTip() { cur.current = ''; clearTimeout(timer.current); setTip(null); },
    wheelHint() { setHint(true); clearTimeout(hintTimer.current); hintTimer.current = window.setTimeout(() => setHint(false), 1500); },
  };
}

export function PlanTips({ t, width }: { t: ReturnType<typeof usePlanTips>; width: number }) {
  const left = (x: number, w: number) => Math.max(4, Math.min(width - w - 4, x + 12));
  return (
    <>
      {t.tip && !t.pop && <div className="plantip" style={{ left: left(t.tip.x, 320), top: t.tip.y + 16 }}>{t.tip.text.split('\n').map((l, i) => <div key={i}>{l}</div>)}</div>}
      {t.pop && (
        <div className="planpop" style={{ left: left(t.pop.x, 300), top: t.pop.y + 12 }} role="dialog">
          <button className="ghost close" onClick={() => t.setPop(null)} aria-label="close">×</button>
          <b>{t.pop.title}</b>
          {t.pop.lines.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}
      {t.hint && <div className="planhint">use Ctrl + wheel to zoom</div>}
    </>
  );
}
