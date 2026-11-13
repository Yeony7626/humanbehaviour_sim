import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { LandingPage } from './app/landing/LandingPage';
import { PlanSourceChooser } from './app/landing/PlanSourceChooser';
import './app/fonts.css';
import { TestPage } from './app/TestPage';
import { DebugView } from './debug/DebugView';
import type { OpenedPlan } from './import/OpenPlan';
import { suggestPlanDetail } from './app/workspace/planDetail';

const Studio = lazy(() => import('./app/App').then((m) => ({ default: m.App })));
const PdfIntake = lazy(() => import('./import/pdf/PdfIntake').then(m => ({ default: m.PdfIntake })));
const NativeIntake = lazy(() => import('./import/native/NativeIntake').then(m => ({ default: m.NativeIntake })));
const PlanIntakeReview = lazy(() => import('./app/workspace/PlanIntakeReview').then(m => ({ default: m.PlanIntakeReview })));
const intakePanels = new Set(['source', 'import', 'connect']);
const isStudioRoute = (search: string) => { const q = new URLSearchParams(search); return !intakePanels.has(q.get('panel') ?? '') && (q.has('scene') || q.has('panel')); };
export function Application() {
  const [search, setSearch] = useState(window.location.search);
  const [studioStarted, setStudioStarted] = useState(() => isStudioRoute(window.location.search));
  const returnUrl = useRef<string | null>(null);
  const [pendingPlan, setPendingPlan] = useState<OpenedPlan | null>(null);
  const [importError, setImportError] = useState('');
  useEffect(() => {
    const sync = () => { setSearch(window.location.search); if (isStudioRoute(window.location.search)) setStudioStarted(true); };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const params = new URLSearchParams(search);
  const navigate = (next: URL) => {
    window.history.pushState({}, '', next);
    setSearch(next.search);
    // The mounted studio owns its internal state and follows the same history event.
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0, 0);
  };
  const enter = (panel = 'plan', scene = 'arch540-a', detail?: 'low' | 'mid' | 'high') => {
    const next = new URL(window.location.href);
    if (next.searchParams.get('scene') !== scene) for (const key of ['attendance', 'weekday', 'desks', 'stress', 'stepfree']) next.searchParams.delete(key);
    next.searchParams.set('scene', scene);
    next.searchParams.set('panel', panel);
    next.searchParams.delete('workspace'); next.searchParams.delete('map'); next.searchParams.delete('change'); next.searchParams.delete('detail');
    if (panel === 'plan') next.searchParams.set('workspace', 'setup');
    if (detail) next.searchParams.set('detail', detail);
    setStudioStarted(true); navigate(next);
  };
  const home = () => {
    setPendingPlan(null); navigate(new URL(window.location.pathname, window.location.origin));
  };
  const showIntake = (panel: 'source' | 'import' | 'connect') => {
    if (!intakePanels.has(new URLSearchParams(window.location.search).get('panel') ?? '')) returnUrl.current = isStudioRoute(window.location.search) ? window.location.href : null;
    const next = new URL(window.location.href);
    next.searchParams.set('panel', panel); next.hash = ''; navigate(next);
  };
  const openPlan = () => showIntake('source');
  const connectRhino = () => showIntake('connect');
  const returnToStudy = () => {
    setPendingPlan(null);
    if (returnUrl.current) navigate(new URL(returnUrl.current));
    else if (params.has('scene')) enter('plan', params.get('scene')!);
    else home();
  };
  // Review an imported plan before starting its analysis or replacing the mounted study.
  const acceptPlan = (plan: OpenedPlan) => { setImportError(''); setPendingPlan(plan); };
  const confirmPlan = async (detail: 'low' | 'mid' | 'high') => {
    if (!pendingPlan) return;
    const reading = suggestPlanDetail(pendingPlan);
    if (reading.topologyIncomplete) throw new Error(reading.readinessIssues.join(' '));
    try {
      const {registerImportedPlan}=await import('./import/registerPlan');
      const scene=await registerImportedPlan(pendingPlan);
      setPendingPlan(null); enter('plan', scene, detail);
    } catch (error) { setImportError(error instanceof Error ? error.message : String(error)); }
  };
  const intakeReview = pendingPlan && <Suspense fallback={<p className="app-loading" role="status">Reviewing plan detail…</p>}>{importError && <p role="alert">{importError}</p>}<PlanIntakeReview opened={pendingPlan} onConfirm={confirmPlan} onBack={() => setPendingPlan(null)} /></Suspense>;
  // Keep both the study and the current intake alive through review and cancellation.
  // A URL change is navigation, not a reason to discard a simulation or an untested draft.
  const panel = params.get('panel'), studioVisible = isStudioRoute(search);
  return <>
    <div hidden={!studioVisible}>{studioStarted && <Suspense fallback={<p className="app-loading" role="status">Opening your studio…</p>}><Studio onHome={home} onImport={openPlan} onConnect={connectRhino} /></Suspense>}</div>
    {!studioVisible && <>
      <div hidden={!!pendingPlan}>
        {panel === 'source' && <PlanSourceChooser onPdf={() => showIntake('import')} onConnect={connectRhino} onPrepared={acceptPlan} onExample={() => enter()} onBack={returnToStudy} returning={!!returnUrl.current || params.has('scene')} />}
        {panel === 'import' && <Suspense fallback={<p className="app-loading" role="status">Opening plan import…</p>}><PdfIntake onOpen={acceptPlan} onCancel={openPlan} /></Suspense>}
        {panel === 'connect' && <Suspense fallback={<p className="app-loading" role="status">Opening model connection…</p>}><NativeIntake onOpen={acceptPlan} onPdf={() => showIntake('import')} onCancel={openPlan} /></Suspense>}
        {!intakePanels.has(panel ?? '') && <LandingPage onOpenStudio={enter} onOpenPlan={openPlan} />}
      </div>
      {intakeReview}
    </>}
  </>;
}

// Dedicated test/debug routes remain independent from the product shell.
const q = new URLSearchParams(window.location.search);
const Root = q.get('test') === '1' ? TestPage : q.get('debug') === '1' ? DebugView : Application;
const root = document.getElementById('root');
if (root) createRoot(root).render(<Root />);
