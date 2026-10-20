// A layer checkbox that can be greyed with its reason on screen (R3-FIX1b) and whose click on the greyed label switches
// to where the layer is drawn and turns it on (P6 visual review round 4, R4-FIX1a / U4-1). The label's own default
// activation would reach the input after it has been re-enabled and untick it again, so the wake click calls
// preventDefault before switching.
import type { ReactNode } from 'react';

export function WakeLabel({ off, why, title, checked, onChange, onWake, children, className }: {
  /** Greyed: the input is disabled and the reason shows next to the label. */ off: boolean;
  /** " (2D only)", " (time-lapse only)" — shown while off. */ why?: string;
  title?: string; checked: boolean; onChange: (on: boolean) => void;
  /** Called on a click while off (switch mode, turn the layer on); nothing when absent. */ onWake?: () => void;
  children: ReactNode; className?: string;
}) {
  return (
    <label className={[off ? 'off' : '', className ?? ''].filter(Boolean).join(' ') || undefined} title={title}
      onClick={off ? (e) => { e.preventDefault(); onWake?.(); } : undefined}>
      <input type="checkbox" disabled={off} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}{off && why && <span className="why">{why}</span>}
    </label>
  );
}
