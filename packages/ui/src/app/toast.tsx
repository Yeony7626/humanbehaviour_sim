// Short-lived notices (P6 visual review round 2): "Switched to so far …", "Replay moved to 12:40 (seed 1)". One stack
// per page, bottom-centre; each toast lives `ms` (default 3 s).
import { useEffect, useState } from 'react';

interface Toast { id: number; text: string }
let next = 1;
let toasts: Toast[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function toast(text: string, ms = 3000) {
  const t = { id: next++, text };
  toasts = [...toasts.filter((x) => x.text !== text), t].slice(-3);
  emit();
  setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); emit(); }, ms);
}

export function Toasts() {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  if (!toasts.length) return null;
  return <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}</div>;
}
