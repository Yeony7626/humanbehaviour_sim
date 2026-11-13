import { OpenPlanButton, type OpenedPlan } from '../../import/OpenPlan';
import './plan-source-chooser.css';

export function PlanSourceChooser(p: { onPdf: () => void; onConnect: () => void; onPrepared: (plan: OpenedPlan) => void; onExample: () => void; onBack: () => void; returning: boolean }) {
  return <main className="plan-source-chooser">
    <header><span className="source-brand">behavior-sim</span><button onClick={p.onBack}>{p.returning ? 'Return to your study' : 'Back to home'}</button></header>
    <nav className="source-steps" aria-label="Setup steps"><span aria-current="step">1 · Source</span><span>2 · Check plan</span><span>3 · People &amp; day</span><span>4 · Run</span></nav>
    <section aria-labelledby="source-heading"><p className="source-eyebrow">PLAN &amp; SETUP</p><h1 id="source-heading">Start with your plan.</h1><p className="source-intro">Choose where your plan comes from. Review its spaces and connections, then choose the day you want to study.</p>
      <div className="source-choices">
        <button className="source-choice" onClick={p.onPdf}><span><strong>PDF drawing</strong><small>Review a page, its scale, rooms and doors.</small></span><span aria-hidden="true">↗</span></button>
        <button className="source-choice" onClick={p.onConnect}><span><strong>Rhino / Revit model</strong><small>Connect your model and review its interpretation.</small></span><span aria-hidden="true">↗</span></button>
        <div className="source-choice source-prepared"><div><strong>Prepared plan JSON</strong><small>Open geometry already prepared for simulation.</small></div><OpenPlanButton onOpen={p.onPrepared} /></div>
      </div>
      <p className="source-review-note">Every source goes through plan review before it replaces your current study.</p>
      <button className="source-example" onClick={p.onExample}>Use the example plan instead <span aria-hidden="true">→</span></button>
    </section>
  </main>;
}
