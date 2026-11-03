import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useEffect, useState } from 'react';
import { LandingPage } from './app/landing/LandingPage';
import './app/fonts.css';
import { TestPage } from './app/TestPage';
import { DebugView } from './debug/DebugView';
import type { OpenedPlan } from './import/OpenPlan';

const Studio = lazy(() => import('./app/App').then((m) => ({ default: m.App })));
const PdfIntake = lazy(() => import('./import/pdf/PdfIntake').then(m => ({ default: m.PdfIntake })));
const NativeIntake = lazy(() => import('./import/native/NativeIntake').then(m => ({ default: m.NativeIntake })));
function Application() {
  const [search, setSearch] = useState(window.location.search);
  useEffect(() => {
    const sync = () => setSearch(window.location.search);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const params = new URLSearchParams(search);
  const enter = (panel = 'diagnosis', scene = 'arch540-a') => {
    const next = new URL(window.location.href);
    next.searchParams.set('scene', scene);
    next.searchParams.set('panel', panel);
    window.history.pushState({}, '', next);
    setSearch(next.search);
    window.scrollTo(0, 0);
  };
  const home = () => {
    window.history.pushState({}, '', window.location.pathname);
    setSearch('');
    window.scrollTo(0, 0);
  };
  const openPlan = () => {
    const next = new URL(window.location.href);
    next.searchParams.set('panel', 'import'); next.hash = '';
    window.history.pushState({}, '', next); setSearch(next.search); window.scrollTo(0, 0);
  };
  const connectRhino = () => {
    const next = new URL(window.location.href);
    next.searchParams.set('panel', 'connect'); next.hash = '';
    window.history.pushState({}, '', next); setSearch(next.search); window.scrollTo(0, 0);
  };
  const acceptPlan = async (plan: OpenedPlan) => {
    const {registerImportedPlan}=await import('./import/registerPlan');
    const scene=await registerImportedPlan(plan);
    enter('diagnosis', scene);
  };
  if (params.get('panel') === 'import') return <Suspense fallback={<p className="app-loading" role="status">Opening plan import…</p>}><PdfIntake onOpen={acceptPlan} onCancel={() => params.has('scene') ? enter('diagnosis', params.get('scene')!) : home()} /></Suspense>;
  if (params.get('panel') === 'connect') return <Suspense fallback={<p className="app-loading" role="status">Opening model connection…</p>}><NativeIntake onOpen={acceptPlan} onPdf={openPlan} onCancel={() => params.has('scene') ? enter('diagnosis', params.get('scene')!) : home()} /></Suspense>;
  return params.has('scene') || params.has('panel')
    ? <Suspense fallback={<p className="app-loading" role="status">Opening your studio…</p>}><Studio key={search} onHome={home} onImport={openPlan} onConnect={connectRhino} /></Suspense>
    : <LandingPage onOpenStudio={enter} onOpenPlan={openPlan} onConnect={connectRhino} />;
}

// Dedicated test/debug routes remain independent from the product shell.
const q = new URLSearchParams(window.location.search);
const Root = q.get('test') === '1' ? TestPage : q.get('debug') === '1' ? DebugView : Application;
createRoot(document.getElementById('root')!).render(<Root />);
