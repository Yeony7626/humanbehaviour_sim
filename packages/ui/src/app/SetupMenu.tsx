import type { ReactNode } from 'react';

/** One menu for every setup action, apart from the reading (owner 2026-11-03, navigation design): open a plan, connect a
 *  model, who is in the building, export, jobs, the glossary and the programme library. A native disclosure, so it is
 *  keyboard-accessible without a dependency. */
export interface SetupMenuProps {
  onOpenPlan?: () => void;
  onConnect?: () => void;
  connectLabel: string;
  onSettings: () => void;
  exports: ReactNode;
  jobs: ReactNode;
  glossary: ReactNode;
  library: ReactNode;
  running: boolean;
  defaultOpen?: boolean;
}

export function SetupMenu(p: SetupMenuProps) {
  const close = (e: { currentTarget: Element }) => { const d = e.currentTarget.closest('details'); if (d) d.open = false; };
  return (
    <span className="setupwrap">
      {p.running && <span className="setup-running" data-testid="setup-running" title="a simulation is running; see Jobs" aria-label="running" />}
      <details className="setup" open={p.defaultOpen}>
        <summary className="settings-button">Plan &amp; setup ▾</summary>
        <div className="setupmenu" role="menu">
          {p.onOpenPlan && <button role="menuitem" onClick={(e) => { close(e); p.onOpenPlan!(); }}>Open your plan<i>PDF, image or JSON</i></button>}
          {p.onConnect && <button role="menuitem" onClick={(e) => { close(e); p.onConnect!(); }}>{p.connectLabel}</button>}
          <button role="menuitem" onClick={(e) => { close(e); p.onSettings(); }}>Who is in the building<i>headcount, day, run settings</i></button>
          <hr />
          <div className="setupgroup"><b>Export</b>{p.exports}</div>
          <div className="setupgroup">{p.jobs}</div>
          <div className="setupgroup"><span className="muted">Words used here</span> {p.glossary}</div>
          <div className="setupgroup" data-testid="library-footer"><span className="muted">Programme library</span> {p.library}</div>
        </div>
      </details>
    </span>
  );
}
