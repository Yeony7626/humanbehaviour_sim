import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { TestPage } from './app/TestPage';
import { DebugView } from './debug/DebugView';

// `?test=1` = render-gate page (P6), `?debug=1` = the Phase 2 debug view, otherwise the app.
const q = new URLSearchParams(window.location.search);
const Root = q.get('test') === '1' ? TestPage : q.get('debug') === '1' ? DebugView : App;
createRoot(document.getElementById('root')!).render(<Root />);
