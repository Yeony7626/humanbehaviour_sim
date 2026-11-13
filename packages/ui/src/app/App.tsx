import recordingBuild from 'virtual:recording-build';
import {isPublicStudyScenario} from '../import/native/publicStudy';
import {captureReplayArtifact,exportReplayArtifact} from '../export/replayArtifact';
import {PublicStudyEvidence} from '../import/native/PublicStudyEvidence';
// behavior-sim app (Phase 6, architecture Layer F "UI"; P6 rework for design-decision communication, owner 2026-10-18).
// A design review of one plan: four design questions, each answered on the plan at true scale with numbers over N seeds
// and its design lever; ranked findings pinned on the plan; detailed charts in an evidence drawer; a replay of one seed;
// A/B scorecard with delta maps. Talks to sim-core only through the worker protocol (sim, design and analysis workers).
// P6 visual review round 2: a clickable plan (R2F1), a progress card and greyed controls while the run set loads (R2F2),
// a caption and a "what this view shows" panel per view (R2F6), finding focus that frames and keeps the card (R2F7),
// Run feedback, A/B kept across tab switches and a run-set cache (R2F8).
// P6 visual review round 3: a "results current" chip and a Re-run button instead of a disabled Run (R3-FIX1a); inactive
// controls say why on screen (R3-FIX1b); a finding click lands on its evidence with a way back (R3-FIX2); captions that
// describe what is drawn (R3-FIX5); one trail length on Replay and Flow (R3-FIX6a).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AbView } from '../ab/AbView';
import { ActivityChart } from '../charts/ActivityChart';
import { DwellChart } from '../charts/DwellChart';
import { EncounterChart } from '../charts/EncounterChart';
import { dwellByTag, doorSeries, encountersPerHour, queueSeries } from '../charts/derive';
import { LineChart, topSeries } from '../charts/LineChart';
import { MetricTiles } from '../charts/MetricTiles';
import { ObserverChart } from '../charts/ObserverChart';
import { SpaceChart } from '../charts/SpaceChart';
import { designCsv, designReportCsv, perRoleCsv, perSpaceCsv, runSetCsv, summaryCsv } from '../export/csv';
import { downloadCanvasPng, downloadText, saveText } from '../export/download';
import { exportSummaryPng, textsOf, visibleCanvases } from '../export/summary';
import { computeVga, type VgaResult } from '../layers/syntaxOverlay';
import { Timeline } from '../replay/Timeline';
import { DEFAULT_LAYERS, type DesignOverlay, type FieldLayer, type LayerState, type Legend, type PlanRenderer } from '../view/PlanRenderer';
import { PlanView, type Focus } from '../view/PlanView';
import { floorGroups, floorIndexOf, floorNameOf, floorPlan } from '../view/floors';
import { streetFloorIndex } from '../view/streetFloor';
import { isContextLevel } from '../view/residentialContext';
import { ENCOUNTER_STYLE, LOS_COLOUR, RAMPS, STATE_GROUPS } from '../view/theme';
import { fmt, hhmm } from '../charts/core';
import { PLANS, SCENES, addImportedScene, sceneNameParts } from './scenes';
import { OpenPlanButton, type OpenedPlan } from '../import/OpenPlan';
import { LabelChoices } from './LabelChoices';
import { LibraryPanel } from './LibraryPanel';
import { LayoutBanner, layoutNotDrawn } from '../import/LayoutBanner';
import { listImported } from '../import/db';
import {registerImportedPlan} from '../import/registerPlan';
import { browserSession, clock, type RunSession } from './session';
import { DesignLegend, FindingCard, FindingsPanel, QControls, QuestionPanel } from './DesignPanels';
import type { Finding } from './design/findings';
import { QUESTIONS, type Question } from './design/model';
import { DEFAULT_SEEDS, SeedSet, seedsFrom } from './design/seedSet';
import { FlowController } from './flow/controller';
import { PURPOSE_KEYS } from '../layers/movement';
import { walkBinsText, walkScaleFor, walkValues } from '../layers/design';
import { ClockFlow } from './flow/model';
import { durText, FlowBar, FlowClock, FlowLegend, FlowStrip, flowStripText, useFlowState } from './flow/FlowControls';
import { etaMin, RunProgress } from './RunProgress';
import { AnswerShows, captionOf, FlowShows, ReplayShows, type Spot } from './ViewPanels';
import { WakeLabel } from './WakeLabel';
import { anchorOne, answerOf, answerText, perRun, pinLabel } from './design/findings';
import { answerConfidence } from './design/confidence';
import { flowAnswer, replayAnswer } from './ViewPanels';
import { amenityLabel, elementName } from './design/model';
import { deskLabel, deskName, roomName, verticalName } from './names';
import { rowLink } from '../view/focusStore';
import { formatMeanCI } from '../charts/format';
import { warningsLine } from './warnings';
import { standardScale } from '../layers/design';
import { Toasts, toast } from './toast';
import { cacheKey, loadCached, saveCached } from '../runset/cache';
import { DeskPolicySelect, withDeskPolicy, type DeskPolicy } from '../runset/deskPolicy';
import { GEOMETRY_LABEL, updatedToast, waitingText, type Tier } from './design/stage';
import { fidelity, useFidelity } from '../fidelity/store';
import { FIDELITY, FIDELITY_LEVELS, FIDELITY_NAME, type Fidelity } from '../fidelity/levels';
import { gazeSeedsFor, jobStageText, levelOfN, LEVEL_HINT, stageTierText } from '../fidelity/text';
import { applyStress, STRESS, stressById, stressChip, stressText } from '../scenario/stress';
import { instability } from '../fidelity/wording';
import type { VariantComparison } from './diagnosis/variantCards';
import { GazeMain, GazeRail, useGaze } from '../gaze/GazePanels';
import { cancelRunningGaze, gazeRunFor } from '../gaze/store';
import { WhatIfCtl } from '../whatif/run';
import { placementCtxFor } from '../whatif/edgeCtx';
import { WhatIfMain, WhatIfRail, useWhatIf } from '../whatif/WhatIf';
import { hasPlanEdits } from '../whatif/model';
import { compareDiagnoses } from './diagnosis/variantCards';
import { TIER2_NOTE } from './diagnosis/derive';
import { canonicalJson } from '@behavior-sim/sim-core';
import './app.css';
import { JobsPanel, useJobs } from './JobsPanel';
import { SetupMenu } from './SetupMenu';
import { MAP_CARDS, MAP_QUESTIONS, placeState, mapForProblem, mapView, mergeModelNotes, noteToProblem, parsePlace, placeQuery, type MapId, type Place, type Where } from './places';
import { MapsGallery } from './MapsGallery';
import { ChangeChooser } from './ChangeChooser';
import { jobs, minText, workOf } from './jobs';
import { abStore, deskCount, planPair, shortPlan } from '../ab/abStore';
import { trackGaze } from '../gaze/store';
import { VIEW_ANSWERS, viewAnswer } from './viewAnswers';
import { PixelGuide, type GuideTarget } from './PixelGuide';
import { GlossaryButton } from './Glossary';
import { abHeader, diagnose, highlightOf, occupancyCurve, problemPins, singleHeader, fx, type Diagnosis, type Move, type Problem, type CurvePoint } from './diagnosis/derive';
import { DiagnosisPage, StudyArrow, type DiagSide } from './diagnosis/DiagnosisPage';
import { StudyComparisons } from './diagnosis/studyComparison';
import { QuietPlan } from './quiet/QuietPlan';
import { PersonaDay } from './persona/PersonaDay';
import { modelNotes as recordedModelNotes, roster, indexLog } from './quiet/stories';
import { ResultsDrawing } from './diagnosis/ResultsDrawing';
import { previewMove } from './diagnosis/movePreview';
import { nativeSession } from '../import/native/session';
import './diagnosis/diagnosis.css';
import './diagnosis/results-study.css';
import { scorecardRows } from '../ab/scorecard';
import { findings as deriveFindings } from './design/findings';
import { refreshModel, type DesignModel } from './design/model';
import { configHash, hashOf, loadPlan, resolveConfig, layoutKits, type Plan, type SpaceRef } from '@behavior-sim/sim-core';
import { SuggestPanel } from '../whatif/suggest/SuggestPanel';
import { seedScoresOf } from '../whatif/suggest/score';
import { presetOf } from '../whatif/presets';
import { nextElementId, placeSegment } from '../whatif/model';
import { MapsWorkspace, type MapNavigation } from './workspace/MapsWorkspace';
import { SuggestedChanges } from './workspace/SuggestedChanges';
import { DetailWorkspace } from './workspace/DetailWorkspace';
import { SetupWorkspace } from './workspace/SetupWorkspace';
import { ReviewSheet } from './workspace/ReviewSheet';
import { appliedScenarioLines } from './workspace/scenarioReceipt';
import { officeWorkdayConfig, readAppliedSettings, sameAppliedSettings, writeAppliedSettings, workspaceConfig, type AppliedSettings, type WorkspaceSettings } from './workspace/settings';
import { PlanIntakeReview } from './workspace/PlanIntakeReview';
import { suggestPlanDetail } from './workspace/planDetail';
import './workspace/workspace.css';
import './workspace/navigation.css';

// Quick-look schedule (owner decision 2026-10-20; default 'parallel', see seedSet.ts): `?quick=alone` runs seed 1 alone first.
{ const qs = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('quick') : null; if (qs === 'alone' || qs === 'parallel') SeedSet.schedule = qs; }

// 3D view (P6 scope addition): loaded on first use, so three.js stays out of the 2D app and the render-gate page.
const View3D = lazy(() => import('../view3d/View3D'));

const ENV = { build_hash: recordingBuild, engine: typeof navigator !== 'undefined' ? navigator.userAgent.match(/Chrom(e|ium)\/[\d.]+/)?.[0] ?? 'browser' : 'browser' };

/** Replay field layers, in plain words (R2F6h); the method sits in the legend's "how computed". */
const FIELDS: { id: FieldLayer; label: string; hint: string }[] = [
  { id: 'none', label: 'none', hint: 'plan and people only' },
  { id: 'dwell', label: 'dwell', hint: 'where people stay: hours occupied per m², own-desk sitting left out by default' },
  { id: 'density', label: 'density', hint: 'how crowded each spot is on average: people per m² over the window' },
  { id: 'flow', label: 'flow', hint: 'where people walk: passes through each cell' },
  { id: 'los', label: 'how crowded (A = free … F = jammed)', hint: 'how crowded each spot is at the playhead: crowding grade A (free) to F (jammed)' },
  { id: 'vga', label: 'how visible each spot is (sightlines)', hint: 'how much of the floor can be seen from each spot (sightlines)' },
];
/** Small live previews on the Maps cards (owner 2026-11-03): the plan with only that map's layer. "Crowded" previews the
 *  day's average crowding (density); the card itself opens the A–F grade at the busiest hour. */
const PREVIEW_QUIET: Partial<LayerState> = { actors: false, queues: false, livePairs: false, encounters: false, headings: false, labels: false, targets: false, doorCounts: false, trails: false };
const MAP_PREVIEW: Record<MapId, Partial<LayerState>> = {
  walk: { ...PREVIEW_QUIET, field: 'flow' }, doors: { ...PREVIEW_QUIET, field: 'none', doorCounts: true }, stay: { ...PREVIEW_QUIET, field: 'dwell' },
  crowded: { ...PREVIEW_QUIET, field: 'density' }, see: { ...PREVIEW_QUIET, field: 'vga' },
  day: { ...PREVIEW_QUIET, field: 'none', trails: true, actors: true }, play: { ...PREVIEW_QUIET, field: 'none', actors: true },
};
/** Width kept free right of the plate for the door callouts on the Flow tab (R3-FIX4d). */
const CALLOUT_GUTTER_PX = 270;
const READY_RUNSET = 'available when the simulated days finish';
const sceneShort = (id: string) => { const n = SCENES.find((s) => s.id === id)?.name ?? id; return sceneNameParts(n).option || n; };

type Tab = Question | 'plan' | 'diagnosis' | 'flow' | 'replay' | 'gaze' | 'whatif';
const NO_FINDINGS: Finding[] = [];

export function App({ onHome, onImport, onConnect }: { onHome?: () => void; onImport?: () => void; onConnect?: () => void } = {}) {
  const [boot] = useState(() => { const q = new URLSearchParams(window.location.search).get('scene'); const w = parsePlace(window.location.search, !!planPair(SCENES.some((x) => x.id === q) ? q! : SCENES[0].id)); return { w, s: placeState(w, false) }; });
  const [tab, setTab] = useState<'review' | 'ab'>(boot.s.tab);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [workspace, setWorkspace] = useState<'setup' | 'detail' | 'report' | null>(() => { const s = new URLSearchParams(window.location.search).get('workspace'); return s === 'setup' || s === 'detail' || s === 'report' ? s : null; });
  const [detailStage, setDetailStage] = useState<'low' | 'mid' | 'high'>(() => { const s = new URLSearchParams(window.location.search).get('detail'); return s === 'low' || s === 'mid' ? s : 'high'; });
  const [initialSettings] = useState(() => readAppliedSettings(new URLSearchParams(window.location.search), fidelity.seeds ?? DEFAULT_SEEDS));
  const [runDraft, setRunDraft] = useState<WorkspaceSettings>(initialSettings.draft);
  const [appliedDraft, setAppliedDraft] = useState<WorkspaceSettings>(initialSettings.draft);
  const appliedSettings = useRef<AppliedSettings>(initialSettings);
  const [pendingImport, setPendingImport] = useState<OpenedPlan | null>(null);
  const [mapNavigation, setMapNavigation] = useState<MapNavigation | null>(null);
  const routeFocus = useRef(false);
  const restoreRoute = useRef<() => void>(() => {});
  const content = useRef<HTMLDivElement>(null);
  const openWorkspace = (next: 'setup' | 'detail' | 'report' | null) => {
    routeFocus.current = true;
    setWorkspace(next); setSettingsOpen(false);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('workspace', next); else url.searchParams.delete('workspace');
    if (url.href !== window.location.href) window.history.pushState({}, '', url);
  };
  const chooseDetail = (stage: 'low' | 'mid' | 'high') => {
    setDetailStage(stage);
    const url = new URL(window.location.href); url.searchParams.set('detail', stage); window.history.replaceState({}, '', url);
  };
  const [sceneId, setSceneId] = useState(() => { const q = new URLSearchParams(window.location.search).get('scene'); return SCENES.some((s) => s.id === q) ? q! : SCENES[0].id; }); // ?scene=<id>
  // Fidelity dial (spec §2.8, owner 2026-10-23): the level sets the simulated days (Standard = 5 = today); `?seeds=N`
  // and the days box still set a custom N. The stress overlay (§2.4) is a named change of existing config fields.
  const fid = useFidelity();
  const [nSeeds, setNSeeds] = useState(initialSettings.days);
  const chooseLevel = (l: Fidelity) => { fidelity.setLevel(l); setNSeeds(FIDELITY[l].seeds); ab.setForm({ nSeeds: FIDELITY[l].seeds }); };
  const [ran, setRan] = useState<{ sceneId: string; nSeeds: number; deskPolicy?: DeskPolicy; stress?: string | null } | null>(null);
  const [deskPolicy, setDeskPolicy] = useState<DeskPolicy>(initialSettings.deskPolicy);
  const [lastRunMin, setLastRunMin] = useState<number | null>(null);
  const [session, setSession] = useState<RunSession | null>(null);
  const [set, setSet] = useState<SeedSet | null>(null);
  const studyComparisons = useMemo(() => set ? new StudyComparisons(set, ENV) : null, [set]);
  useEffect(() => () => studyComparisons?.dispose(), [studyComparisons]);
  const [, setTick] = useState(0);
  // The quiet plan-first front door is the first view (owner 2026-11-03): `?panel=plan` or no panel at all.
  // Three places (owner 2026-11-03): old `?panel=` values land through aliases. A compare link without a partner falls back
  // to a move once the pair is known (see `go`); What-if opens once it has loaded.
  const [where, setWhere] = useState<Where>(boot.w);
  const [quietNotes, setQuietNotes] = useState<readonly (readonly [string, string])[]>([]);
  const [view, setView] = useState<Tab>(boot.s.view);
  const [layers, setLayers] = useState<LayerState>({ ...DEFAULT_LAYERS, ...(boot.s.field ? { field: boot.s.field } : {}) });
  const [showPeople, setShowPeople] = useState(false);
  const [showPins, setShowPins] = useState(false);
  const [levelSel, setLevelSel] = useState<'all' | number>('all');
  const [dimInit] = useState<'2d' | '3d'>(() => (new URLSearchParams(window.location.search).get('view') === '3d' ? '3d' : '2d')); // ?view=3d
  // 2D / 3D is remembered per tab (UX loop 1, R8g), so the toggle always matches what the tab draws.
  const [dimByTab, setDimByTab] = useState<Record<string, '2d' | '3d'>>({});
  const dim = dimByTab[String(view)] ?? dimInit;
  const setDim = (d: '2d' | '3d') => setDimByTab((m) => ({ ...m, [String(view)]: d }));
  const [legend, setLegend] = useState<Legend>({ field: 'none' });
  const [hoverRoom, setHoverRoom] = useState<string | null>(null);
  const [vga, setVga] = useState(new Map<string, VgaResult>());
  const [vgaBusy, setVgaBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [amenityTag, setAmenityTag] = useState('');
  // A Q3 tag set by a finding click that has no button (private office, R5-FIX2).
  const [extraTag, setExtraTag] = useState<{ tag: string; label: string } | null>(null);
  const [encKinds, setEncKinds] = useState<'pc' | 'co'>('pc');
  // A/B lives in its store (R1b): the review only follows whether it runs and its flow tops (state bails out when equal).
  const ab = abStore(ENV);
  const [abRunning, setAbRunning] = useState(false);
  useEffect(() => ab.onChange(() => { setAbRunning(ab.running); setAbTops((t) => (t === ab.flowTops ? t : ab.flowTops)); }), [ab]);
  // A Run clicked while a run set simulates is queued, never ignored (R3d); a run set cancelled from the Jobs panel says so.
  const [queued, setQueued] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  // Round 3: Q1 highlighted core (R3-FIX1e), Q4 WCs shown (R3-FIX7), relative walk bins (R3-FIX8c), finding focus chip
  // (R3-FIX2c), a pulsing question tab after a pick changed it (R3-FIX2a), the other run set's flow top (R3-FIX10).
  const [hiCore, setHiCore] = useState<string | null>(null);
  const [showWc, setShowWc] = useState(false);
  const [relBins, setRelBins] = useState(false);
  const [focusOn, setFocusOn] = useState<number | null>(null);
  const [pulseTab, setPulseTab] = useState<{ q: Question; key: number } | null>(null);
  const [abTops, setAbTops] = useState<Record<string, number>>({});
  const [pickKey, setPickKey] = useState(0);
  // Round 4: the 2D view is at fit or not (focus chip on every tab, R4-FIX1b); what a Flow "show on plan" lit (R4-FIX1c).
  const [atFit, setAtFit] = useState(true);
  const [spotLabel, setSpotLabel] = useState<string | null>(null);
  const drawerUserTab = useRef<Tab | null>(null), drawerProgrammatic = useRef(false);
  const [seeking, setSeeking] = useState(false);
  const drawer = useRef<HTMLDetailsElement>(null), rail = useRef<HTMLDivElement>(null), sticky = useRef<HTMLDivElement>(null);
  const renderers = useRef(new Map<number, PlanRenderer>());
  const activeRun = useRef<{ session: RunSession; set: SeedSet } | null>(null);
  (window as unknown as { __renderers?: Map<number, PlanRenderer> }).__renderers = renderers.current; // console inspection

  const start = (id: string, settings: AppliedSettings = { draft: runDraft, days: nSeeds, deskPolicy, stress: fidelity.stress?.id ?? null }) => {
    const route = new URL(window.location.href);
    route.searchParams.set('scene', id); writeAppliedSettings(route.searchParams, settings);
    window.history.replaceState(window.history.state, '', route);
    appliedSettings.current = settings;
    setRunDraft({ ...settings.draft }); setNSeeds(settings.days); setDeskPolicy(settings.deskPolicy);
    fidelity.setStress(stressById(settings.stress));
    // A run set the A/B comparison reuses is left running for it (R3e); finished gaze runs stay cached.
    session?.dispose(); if (!ab.uses(set)) set?.cancel(); cancelRunningGaze();
    jobs.remove('review'); jobs.remove('replay'); setCancelled(false); setQueued(null);
    const sc = SCENES.find((s) => s.id === id)!, stress = stressById(settings.stress), scene = { ...sc, config: applyStress(withDeskPolicy(workspaceConfig(officeWorkdayConfig(sc.config, sc.plan), settings.draft), settings.deskPolicy), stress) }; // identical office day, replay, set and cache key
    setAppliedDraft({ ...settings.draft });
    const s = browserSession(`app-${id}-${Date.now()}`, ENV, true);
    const ss = new SeedSet(scene.plan, scene.config, seedsFrom(scene.config.run?.seed ?? 1, settings.days), ENV, `set-${id}`);
    activeRun.current = { session: s, set: ss };
    ss.stress = stress?.id ?? null;
    ss.trajectoriesFirst = true; // the time-lapse of day 1, so an A/B that reuses this set (R3e) keeps its time-lapse and trails
    // A new run starts with the people off (R4-FIX1d): only the "show people" box turns them on.
    setSession(s); setSet(ss); setVga(new Map()); setLevelSel('all'); setSelected(null); setFocus(null); setAmenityTag(''); setExtraTag(null); setHiCore(null); setFocusOn(null); setShowPeople(false); setSpotLabel(null);
    setRan({ sceneId: id, nSeeds: settings.days, deskPolicy: settings.deskPolicy, stress: stress?.id ?? null });
    (window as unknown as { __session?: RunSession; __set?: SeedSet }).__session = s; // console inspection
    (window as unknown as { __set?: SeedSet; __SeedSet?: typeof SeedSet }).__set = ss;
    (window as unknown as { __SeedSet?: typeof SeedSet }).__SeedSet = SeedSet; // schedule switch for measuring
    s.run(scene.plan, scene.config).catch(() => { /* shown via session state */ });
    // One job manager (R3a): the replay day and the run set, each with a plain name, progress, ETA and Cancel.
    const people = deskCount(scene.plan), dur = scene.config.run?.duration_s ?? 43200, name = sceneShort(id);
    jobs.add({ id: 'replay', kind: 'replay', name: `Replay day of ${name}`, work: workOf(people, dur, 1),
      progress: () => (s.state.phase === 'done' ? 1 : dur ? (s.state.t_s ?? 0) / dur : 0),
      phase: () => (s.state.phase === 'done' ? 'done' : s.state.phase === 'error' ? 'error' : 'running'), cancel: () => s.dispose() });
    // A finished run set of this plan, config, seeds and build is restored from the cache (R2F8e); else simulated.
    const key = cacheKey(scene.plan, scene.config, ss.seeds, ENV.build_hash);
    void loadCached(key).then((c) => {
      if (activeRun.current?.set !== ss && !ab.uses(ss)) return;
      if (c) { ss.restore(c); toast('✓ Restored from cache: the same plan, settings and build were simulated before'); return; }
      jobs.add({ id: 'review', kind: 'review', name: `Simulating ${ss.seeds.length} day${ss.seeds.length > 1 ? 's' : ''} of ${name}${ss.seeds.length > 1 ? ' in parallel' : ''}`, work: workOf(people, dur, ss.seeds.length), parallel: ss.seeds.length, stage: () => jobStageText(ss.stageK, ss.seeds.length),
        progress: () => ss.state.progress, phase: () => (ss.state.phase === 'done' ? 'done' : ss.state.phase === 'error' ? 'error' : 'running'),
        cancel: () => { if (!ab.uses(ss)) ss.cancel(); setCancelled(true); } });
      void ss.run();
    });
  };
  // Restore saved plans before resolving the URL; otherwise an imported scene reloads as a demo.
  useEffect(() => {
    let cancelled = false;
    void listImported().catch(() => []).then(ps => {
      if (cancelled) return;
      for (const p of ps) {
        const loaded = loadPlan(p.rawPlan);
        if (!Array.isArray(loaded)) addImportedScene(p.hash, p.name, p.rawPlan, loaded.rooms.some(r => r.tag === 'unit'),p.runConfig,p.runLabel);
      }
      const requested = new URLSearchParams(window.location.search).get('scene');
      const chosen = SCENES.some(s => s.id === requested) ? requested! : sceneId;
      setSceneId(chosen); start(chosen);
    });
    return () => {
    cancelled = true;
    const active = activeRun.current; activeRun.current = null;
    active?.session.dispose();
    if (active && !ab.uses(active.set)) active.set.cancel();
    jobs.remove('review'); jobs.remove('replay'); cancelRunningGaze();
  }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  // Own plans (spec §11.3 "Import entry"; owner 2026-10-22, D1–D10, step 1): every plan opened before is back in the
  // picker (IndexedDB, keyed by plan.hash); a newly opened one is stored and run as any plan (geometry answers, quick look).
  const openImported = (p: OpenedPlan) => setPendingImport(p);
  const confirmImported = async (detail: 'low' | 'mid' | 'high') => {
    const p = pendingImport; if (!p) return;
    const reading = suggestPlanDetail(p);
    if (reading.topologyIncomplete) throw new Error(reading.readinessIssues.join(' '));
    const name = p.plan.name ?? p.plan.id;
    const id=await registerImportedPlan(p);
    setSceneId(id); start(id, { draft: {}, days: nSeeds, deskPolicy: 'assigned', stress: null }); setPendingImport(null); setDetailStage(detail); setWorkspace('setup');
    const url = new URL(window.location.href); url.searchParams.set('scene', id); url.searchParams.set('workspace','setup'); url.searchParams.set('detail',detail); window.history.replaceState({},'',url);
    toast(`Opened ${p.file}: ${name}${p.warnings.length ? ` · ${p.warnings.length} loader warning${p.warnings.length > 1 ? 's' : ''}` : ''}`, 5000);
  };
  // A one-time label choice (§11.5): the stated file with the plan-level synonym, opened as its own plan.
  const chooseLabel = (raw: unknown, label: string, tag: string) => {
    const l = loadPlan(raw);
    if (Array.isArray(l)) { toast(`Could not apply "${label}" → ${tag}: ${l.map((e) => e.code).join(', ')}`, 6000); return; }
    openImported({ plan: l, rawPlan: raw, hash: hashOf(l), file: `"${label}" read as ${tag}`, warnings: l.warnings });
  };
  useEffect(() => {
    if (!session) return;
    const a = session.onChange(() => setTick((n) => n + 1));
    let raf = 0;
    const b = session.replay.onChange(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setTick((n) => n + 1)); });
    return () => { a(); b(); cancelAnimationFrame(raf); };
  }, [session]);
  useEffect(() => set?.onChange(() => setTick((n) => n + 1)), [set]);

  // Animated flow (P6 legibility fix): one controller per run; run-set flows when the set is done, the replay seed's
  // cumulative flows, trajectory store and time-lapse clock when the replay run is done.
  const flowCtl = useMemo(() => (session ? new FlowController() : null), [session]);
  // Gaze (owner 2026-10-20; spec §2.7, §11.1): off by default; opening the Gaze tab runs the quick-look seed (the run
  // set's first) once, headless with the gaze pass on; more seeds only on request (GazeRail). Kept across tab switches.
  const gazeRun = useMemo(() => (set ? gazeRunFor(set.rawPlan, set.config, ENV) : null), [set]);
  const gazeOut = useGaze(gazeRun);
  // What-if (owner 2026-10-20, elements; spec §11.2): element edits on the open plan, compared on the base gaze's walks.
  const whatIf = useMemo(() => (set?.plan && gazeRun ? new WhatIfCtl(set.plan, set.rawPlan, set.config, ENV, gazeRun) : null), [set, set?.plan, gazeRun]);
  useEffect(() => () => whatIf?.dispose(), [whatIf]);
  // The What-if variant being edited is autosaved per plan and comes back after a reload (UX loop 1, R3e).
  useEffect(() => { const v = whatIf?.autosaved(); if (whatIf && v && v.edits.length) { whatIf.setVariant(v); toast('What-if: your last variant of this plan was restored'); } }, [whatIf]);
  useEffect(() => { (window as unknown as { __whatIf?: WhatIfCtl | null }).__whatIf = whatIf; }, [whatIf]);
  // Tier 2 (owner 2026-10-22): the App follows the variant (3D of the applied plan, diagnosis statuses of its runs).
  useWhatIf(whatIf);
  useFlowState(flowCtl);
  useEffect(() => { (window as unknown as { __flow?: FlowController | null }).__flow = flowCtl; if (flowCtl) flowCtl.stampScale = true; }, [flowCtl]);
  const setDone = set?.state.phase === 'done';
  // Result tiers (owner decision 2026-10-20): the plan geometry within seconds, then the 1-day quick look, then the
  // N-day set, each replacing the last in place (the plan, tab, zoom and selection stay).
  const shown = set?.shown() ?? null, tier: Tier = shown?.tier ?? 'none';
  const shownFlow = shown?.flow ?? null;
  const flowParked = useRef(false);
  useEffect(() => {
    if (!flowCtl || !set || (tier !== 'quick' && tier !== 'full')) return;
    flowCtl.update({ set: shownFlow, plan: set.plan });
    // Park the clock at the peak once; the quick look → full swap keeps where the user left it (no jump).
    if (shownFlow && !flowCtl.clock.playing && !flowParked.current) { flowCtl.clock.set({ t: shownFlow.peak.t0 + 1800 }); flowParked.current = true; }
  }, [flowCtl, set, tier, shownFlow]);
  useEffect(() => { flowParked.current = false; }, [set]);
  // The quick look → N-day swap says so in a small toast; nothing else moves (owner decision 2026-10-20).
  const prevTier = useRef<Tier>('none');
  useEffect(() => {
    if (prevTier.current === 'quick' && tier === 'full' && set) toast(updatedToast(set.seeds.length), 5000);
    prevTier.current = tier;
  }, [tier, set]);
  // Save a freshly simulated run set (never a restored one) for the next visit (R2F8e).
  useEffect(() => {
    if (!set || !setDone || set.restored || !set.model || !set.summary) return;
    if (set.startedAt) setLastRunMin((Date.now() - set.startedAt) / 60000);
    void saveCached({ key: cacheKey(set.rawPlan, set.config, set.seeds, ENV.build_hash), saved_at: new Date().toISOString(), model: set.model, findings: set.findings, summary: set.summary, flow: set.flow, duration: set.duration });
  }, [set, setDone]);

  // VGA on demand, per level, in the analysis worker.
  useEffect(() => {
    if (layers.field !== 'vga' || view !== 'replay' || !session?.plan) return;
    const missing = session.plan.levels.map((l) => l.id).filter((id) => !vga.has(id));
    if (!missing.length) return;
    setVgaBusy(true);
    Promise.all(missing.map((id) => computeVga(session.rawPlan, id))).then((rs) => {
      setVga((m) => { const n = new Map(m); for (const r of rs) n.set(r.level, r); return n; });
    }).finally(() => setVgaBusy(false));
  }, [layers.field, view, session, vga]);

  const st = session?.state, rec = session?.record ?? null, plan = session?.plan, cfg = session?.resolved;
  const model = shown?.model ?? null, findings = shown?.findings ?? NO_FINDINGS;
  /** Simulated (behaviour) numbers are in: the quick look or the full set. The geometry tier has only the plan routes. */
  const simulated = tier === 'quick' || tier === 'full', geoOnly = tier === 'geometry';
  /** Seeds behind the numbers shown: 0 = geometry only, 1 = the quick look, N = the full set. */
  const shownN = set?.stageK ?? 0;
  const waiting = waitingText(set?.quickLook && !set.quick ? set.quickProgress() : set?.state.progress ?? null, !!set?.quickLook && !set.quick);
  const tierText = tier === 'geometry' ? `Plan geometry · ${GEOMETRY_LABEL}` : tier === 'quick' || tier === 'full' ? `${stageTierText(shownN, set?.seeds.length ?? shownN)}${set?.stress ? ` · ${stressChip(stressById(set.stress)!)}` : ''}` : '';
  const q3Top = findings.find((f) => f.q === 3 && !f.artefact && f.tag && model?.static.amenity.some((a) => a.tag === f.tag));
  const tag = amenityTag || q3Top?.tag || model?.static.amenity[0]?.tag || '';
  const start_s = cfg?.scenario.window.start_s ?? 0, duration = cfg?.run.duration_s ?? 0;
  const t = session?.replay.time() ?? NaN;
  const done = st?.phase === 'done';
  const derived = useMemo(() => {
    if (!session || !done || !plan) return null;
    const ev = session.events;
    // Chart legends in plain names (R5-FIX7): element and door names, never raw ids.
    const named = (s: { times: number[]; series: { name: string; values: number[] }[] }, kind: (id: string) => string) => ({ times: s.times, series: s.series.map((x) => ({ ...x, name: elementName(plan, { id: x.name, kind: kind(x.name), label: x.name }) })) });
    const kindOf = (id: string) => (plan.doors.some((d) => d.id === id) ? "door" : plan.service_points.some((p) => p.id === id) ? "service" : id.includes(":") ? "lift" : "stair");
    return { queues: named(queueSeries(ev, duration, 300), kindOf), doors: named(doorSeries(ev, duration, 1800), () => "door"), enc: encountersPerHour(ev, duration, ['planned', 'chance', 'copresence']), dwell: dwellByTag(ev, plan) };
  }, [session, done, plan, duration]);
  const publicStudyScenario=isPublicStudyScenario(plan,session?.config);
  const isDiag = view === 'diagnosis';
  const q = view === 'replay' || view === 'flow' || view === 'gaze' || view === 'whatif' || view === 'diagnosis' || view === 'plan' ? null : view;
  // Opening Gaze or What-if no longer starts a computation (R3c): the "Compute where people look (≈ N min)" button does.
  const gazeWork = set ? workOf(deskCount(set.rawPlan), set.config.run?.duration_s ?? 43200, 1) : 1;
  const gazeEst = minText(jobs.estimateMin(gazeWork));
  const computeGaze = () => { if (!gazeRun || !set) return; gazeRun.request(set.seeds.slice(0, gazeSeedsFor(set.seeds.length))); trackGaze(gazeRun, 'gaze', `Where people look · ${sceneShort(ran?.sceneId ?? sceneId)}`, gazeWork); };
  // Chart click (R2F7e; R4-FIX1d): seek the Replay clock only and say where it went; the people stay as the box says.
  const seek = (ts: number) => {
    if (!session) return;
    setSeeking(true);
    void session.replay.seek(ts).finally(() => setSeeking(false));
    if (q !== null) toast(`Replay clock moved to ${hhmm(start_s + ts)}${showPeople ? '' : ': tick "show people" to see them on the plan'}`);
  };
  // A scene change resets the people box (R4-FIX1d).
  useEffect(() => { setShowPeople(false); }, [sceneId]);
  /** 2D / 3D switch (R4-FIX1b; R5-FIX4b): back in 2D the plan is fitted fresh (never derived from the 3D camera) and the
   *  focus chip goes, unless a finding is focused, which is framed again. */
  const switchDim = (d: '2d' | '3d') => {
    if (d === dim) return;
    if (d === '2d') {
      if (selected && focus) setFocus({ ...focus, key: Date.now() });
      else { setFocus(null); wholePlan(); setAtFit(true); }
    }
    setDim(d);
  };
  useEffect(() => {
    if (!flowCtl || !session || !done || !session.movement) return;
    const cf = new ClockFlow(session.plan, { movement: session.movement, events: session.events }, session.resolved.run.seed, session.trajectories, session.levels);
    flowCtl.clock.set({ duration: session.resolved.run.duration_s! });
    flowCtl.update({ clockFlow: cf, store: session.trajectories, plan: session.plan });
  }, [flowCtl, session, done]);
  // When the replay run finishes, park the playhead at the busiest moment (most people in the building).
  useEffect(() => {
    if (!session || !done || !session.series.length) return;
    let best = session.series[0];
    for (const p of session.series) if (p.byState.reduce((a, b) => a + b, 0) > best.byState.reduce((a, b) => a + b, 0)) best = p;
    void session.replay.seek(best.t_s);
  }, [session, done]);
  // The level choice is a floor (owner 2026-11-05, "Yes, all tabs"): split levels "L1 - Block x" are one floor drawn on
  // one canvas; `levels` = the level indices of the shown floors (3D, gaze, what-if).
  const floors = plan ? floorGroups(plan) : [];
  const shownFloors = levelSel === 'all' ? floors : floors[levelSel] ? [floors[levelSel]] : floors;
  const levels = shownFloors.flatMap((f) => f.indices);
  // The one floor of the single-floor views (Maps previews, What-if, the quiet plan) while "all levels" is chosen: the
  // street floor, not the lowest level (owner 2026-11-06); a floor the user chose is kept.
  const oneFloor = !plan ? undefined : levelSel === 'all' ? floors[streetFloorIndex(plan)] : shownFloors[0];
  const oneFloorLevels = oneFloor?.indices ?? levels;
  const pickedFloor = levelSel === 'all' ? undefined : levelSel;
  const allGround = !!plan && plan.levels.length > 1 && plan.levels.every((l) => l.kind === 'ground' || l.grade);
  // The 2D canvases: one per shown floor (a split floor composites its members on one view, each room drawn once);
  // an all-ground assembly keeps its composite of the shown levels as before.
  // The corner label is the floor name ("L1", "L3") on a plan with split floors; other plans keep the level id and name.
  const splitFloors = floors.some((f) => f.members.length > 1);
  const canvases: { i: number; composite?: number[]; plan?: Plan; name: string; label?: string }[] = !plan ? []
    : allGround ? levels.map((i) => ({ i, composite: levels, name: plan.levels[i].id }))
    : shownFloors.map((f) => f.indices.length > 1 ? { i: f.indices[0], composite: f.indices, plan: floorPlan(plan, f.members), name: f.name, label: f.name } : { i: f.indices[0], name: plan.levels[f.indices[0]].id, label: splitFloors ? f.name : undefined });
  const setL = (p: Partial<LayerState>) => setLayers((l) => ({ ...l, ...p }));
  // One trail length on Replay and Flow (R3-FIX6a): the Flow clock's trailS.
  const trailSpan = flowCtl?.trailS() ?? 20;
  const effLayers: LayerState = view === 'flow' ? { ...layers, field: 'none', queues: false, livePairs: false, headings: false, doorCounts: false, encounters: false, actors: false }
    : q === null && !isDiag ? { ...layers, trailsS: trailSpan }
    : { ...layers, field: 'none', queues: false, livePairs: false, headings: false, doorCounts: false, encounters: false, actors: showPeople, trails: false, plainPeople: true };
  // Finding pins stay off the Flow tab (they would cover door numbers and ribbons) and are opt-in on Replay (R2F6c).
  const pinsShown = view === 'flow' || (view === 'replay' && (!showPins || dim === '3d')) ? NO_FINDINGS : findings;
  // The Answer of a question tab (R5-FIX2): "Found … → Change …", following the layer drawn (Q3 tag, Q4 kinds).
  // Q2 and Q4 are behaviour (queues, crowds, encounters): no Answer from the geometry alone, they wait for the simulation.
  const behaviourQ = q === 2 || q === 4;
  const answer = useMemo(() => (q !== null && model && !(geoOnly && behaviourQ) ? answerOf(model, q, findings, tag, encKinds) : null), [q, model, findings, tag, encKinds, geoOnly, behaviourQ]);
  // Confidence label of the Answer line (owner decision 2026-10-20).
  const answerConf = useMemo(() => (q !== null && model ? answerConfidence(model, q, answer, findings) : null), [q, model, answer, findings]);
  // A selected card that the next tier no longer has is let go (the plan stays where it is).
  useEffect(() => { if (selected && !findings.some((f) => f.id === selected)) { setSelected(null); setFocusOn(null); } }, [findings, selected]);
  /** The tier line of the Answer box: where the numbers come from, and what still waits for the simulation. */
  const tierNote = !model ? '' : geoOnly
    ? (behaviourQ ? `Needs the simulated day: ${waiting}.` : `${q === 1 ? 'Walk to core and egress' : q === 3 ? 'Walk times' : 'These numbers'} ${GEOMETRY_LABEL}; ${q === 1 ? 'lift waits' : q === 3 ? 'crowding, café occupancy and utilisation' : 'the rest'}: ${waiting}.`)
    : tier === 'quick' ? `${stageTierText(shownN, set?.seeds.length ?? shownN)}; the other ${(set?.seeds.length ?? 1) - shownN} simulated days are still running and replace these numbers in place (${Math.round(100 * (set?.state.progress ?? 0))} %).`
    : '';
  const labelRooms = useMemo(() => answer?.rooms ?? [], [answer]);
  // ---- Plan diagnosis (owner 2026-10-22): one page instead of tabs 1–4; the metric tables stay behind "Details". ----
  const [diagShown, setDiagShown] = useState<'self' | 'other'>('self');
  const [diagDrawing, setDiagDrawing] = useState<'plan' | 'axon'>('plan');
  const [diagLevel, setDiagLevel] = useState<number | null>(null);
  const [diagSel, setDiagSel] = useState<string | null>(null);
  const [whatifNote, setWhatifNote] = useState<string | null>(null);
  const [abTick, setAbTick] = useState(0);
  useEffect(() => ab.onChange(() => setAbTick((n) => n + 1)), [ab]);
  useEffect(() => ab.check?.onResult(() => setAbTick((n) => n + 1)), [ab, ab.check, abTick]);
  useEffect(() => { setDiagShown('self'); setDiagSel(null); }, [set]);
  /** The scene's A/B partner (plan keys), when it has one. */
  const pair = useMemo(() => planPair(ran?.sceneId ?? sceneId), [ran?.sceneId, sceneId]);
  const sceneOf = (id: string) => sceneNameParts(SCENES.find((x) => x.id === id)?.name ?? '');
  const selfName = pair ? shortPlan(pair.a) : sceneOf(ran?.sceneId ?? sceneId).option || sceneOf(ran?.sceneId ?? sceneId).project;
  const otherName = pair ? shortPlan(pair.b) : '';
  type Snaps = { t_s: number; per_space: Record<string, number> }[];
  // The partner's model: the A/B store's run set of it (same seeds), else the run-set cache; never simulated from here.
  const [partner, setPartner] = useState<{ model: DesignModel; snaps: Snaps[]; source: 'ab' | 'cache' } | null>(null);
  useEffect(() => {
    const raw = pair ? PLANS[pair.b]?.json : undefined;
    if (!raw || !set) { setPartner(null); return; }
    const expectedConfig = configHash(resolveConfig(set.config));
    const abSet = ab.sets?.find((x) => x.rawPlan === raw && !!x.model && x.state.phase === 'done' && x.seeds.join() === set.seeds.join() && x.stress === set.stress && configHash(resolveConfig(x.config)) === expectedConfig);
    if (abSet?.model) { setPartner({ model: abSet.model, snaps: abSet.runs.map((r) => r.snapshots), source: 'ab' }); return; }
    const sc = SCENES.find((x) => x.plan === raw && x.abPartner) ?? SCENES.find((x) => x.id === (ran?.sceneId ?? sceneId));
    if (!sc) { setPartner(null); return; }
    let live = true;
    void loadCached(cacheKey(raw, set.config, set.seeds, ENV.build_hash)).then((c) => {
      if (!live) return;
      const pl = c ? loadPlan(raw) : null;
      setPartner(c && configHash(c.model.config) === expectedConfig && pl && !Array.isArray(pl) ? { model: refreshModel({ ...c.model, plan: pl as Plan }), snaps: [], source: 'cache' } : null);
    }).catch(() => { if (live) setPartner(null); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair, set, setDone, abTick, ran?.deskPolicy]);
  // Robustness of the A/B verdicts, when the A/B store holds this pair and its check has run.
  const robust = useMemo(() => {
    const c = ab.check, sets = ab.sets, raws = pair ? [PLANS[pair.a]?.json, PLANS[pair.b]?.json] : [];
    if (!c || !sets || !set || !sets[0].model || !sets[1].model || !raws.length || !raws.every((r) => sets.some((x) => x.rawPlan === r)) || sets.some(s => configHash(resolveConfig(s.config)) !== configHash(resolveConfig(set.config)) || s.seeds.join() !== set.seeds.join())) return null;
    return c.result(scorecardRows(sets[0].model, sets[1].model));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abTick, pair, ab.check?.version, set]);
  const diagData = useMemo((): { self: DiagSide & { model: DesignModel }; other: (DiagSide & { model: DesignModel }) | null } | null => {
    if (!model) return null;
    const curveFor = (m: DesignModel, snaps: Snaps[]) => { const room = m.cafe?.room; return room && snaps.length ? { curve: occupancyCurve(snaps, [room]), seeds: snaps.length } : null; };
    const selfSnaps: Snaps[] = set?.runs.length ? set.runs.map((r) => r.snapshots) : done && session ? [session.snapshots] : [];
    // The comparison waits until both sides rest on the same seeds (a quick look is 1 day, the partner N).
    const om = partner && partner.model.n === model.n && model.n > 0 && configHash(partner.model.config) === configHash(model.config) && partner.model.seeds.join() === model.seeds.join() ? partner.model : null;
    const rowsSelf = om ? scorecardRows(om, model) : null;
    const dSelf: Diagnosis = diagnose({ model, findings, name: selfName, other: om ? { model: om, name: otherName } : null, rows: rowsSelf, robust, cafeCurve: curveFor(model, selfSnaps) });
    if (!om || !rowsSelf) return { self: { key: 'self', name: selfName, diag: dSelf, header: singleHeader(selfName, dSelf), model }, other: null };
    const rowsOther = scorecardRows(model, om);
    const dOther = diagnose({ model: om, name: otherName, other: { model, name: selfName }, rows: rowsOther, robust, cafeCurve: curveFor(om, partner!.snaps) });
    return {
      self: { key: 'self', name: selfName, diag: dSelf, header: abHeader({ model, name: selfName, diag: dSelf }, { model: om, name: otherName, diag: dOther }, rowsSelf, robust), model },
      other: { key: 'other', name: otherName, diag: dOther, header: abHeader({ model: om, name: otherName, diag: dOther }, { model, name: selfName, diag: dSelf }, rowsOther, robust), model: om },
    };
  }, [model, findings, partner, set, done, session, robust, selfName, otherName]);
  const diagSide = diagData ? (diagShown === 'other' && diagData.other ? diagData.other : diagData.self) : null;
  // "Test this →" on the diagnosis (spec §11.2 "Compare on the diagnosis"): the variant's diagnosis re-derived from its
  // own runs; each base card gets base → variant and a status; variant-only cards are listed as new.
  const t2 = whatIf?.lastTier2() ?? null, t2Shown = t2?.set.shown() ?? null, t2Tier = t2Shown?.tier ?? 'none', t2Phase = t2?.set.state.phase;
  const variantCmp = useMemo(() => {
    if (!t2 || !t2Shown || (t2Tier !== 'quick' && t2Tier !== 'full') || !diagData) return null;
    const merged: Record<string, string> = {};
    for (const e of t2.edits as { op: string; kind?: string; ids?: [string, string] }[]) if (e.op === 'merge' && e.kind === 'room' && e.ids) merged[e.ids[1]] = e.ids[0];
    try { return compareDiagnoses({ model: diagData.self.model, name: selfName }, { model: t2Shown.model, name: t2.name }, merged); } catch (e) { console.warn('variant comparison failed', e); return null; }
  }, [t2, t2Tier, t2Phase, diagData, selfName, t2?.set.stageK]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stage history of the variant comparison (fidelity dial, §11.6): the statuses shown at each stage reached, so a card
  // whose direction flips between two stages is flagged "unstable" (sticky for the run set).
  const cmpHist = useRef<{ run: unknown; base: unknown; hist: Map<number, VariantComparison> }>({ run: null, base: null, hist: new Map() });
  const t2K = t2?.set.stageK ?? 0;
  const variantUnstable = useMemo(() => {
    if (!t2 || !variantCmp || !t2K) return undefined;
    if (cmpHist.current.run !== t2 || cmpHist.current.base !== diagData?.self.model) cmpHist.current = { run: t2, base: diagData?.self.model, hist: new Map() };
    const hist = cmpHist.current.hist;
    hist.set(t2K, variantCmp);
    const ks = [...hist.keys()].sort((x, y) => x - y);
    return new Map([...variantCmp.statuses.keys()].map((id) => [id, instability(ks.flatMap((k) => { const c = hist.get(k)!.statuses.get(id); return c ? [{ k, card: c }] : []; }))]));
  }, [t2, variantCmp, t2K, diagData]);
  // The 3D view of the What-if shows the applied plan (plan edits change rooms and doors).
  const variantSession = useMemo(() => {
    if (!session || !whatIf?.ev.applied || !hasPlanEdits(whatIf.variant)) return null;
    const v = Object.create(session) as RunSession;
    Object.defineProperty(v, 'plan', { value: whatIf.ev.applied, writable: true });
    Object.defineProperty(v, 'rawPlan', { value: whatIf.stated(), writable: true });
    return v;
  }, [session, whatIf, whatIf?.ev]); // eslint-disable-line react-hooks/exhaustive-deps
  const diagProblems = useMemo(() => diagSide?.diag.problems ?? [], [diagSide]);
  const diagSelId = diagSel && diagProblems.some((x) => x.id === diagSel) ? diagSel : diagProblems[0]?.id ?? null;
  const layoutRoom = diagShown === 'self' ? diagProblems.find(p => p.id === diagSelId)?.rooms.map(r => plan?.rooms.find(x => x.id === r.id)).find(r => r && layoutKits.some(k => k.tag === r.tag)) : undefined;
  const diagPins = useMemo(() => problemPins(diagProblems), [diagProblems]);
  // Review floors (owner 2026-11-05, "Yes, all tabs"): the floor choice of the Plan tab; a split floor is one drawing.
  const diagFloors = diagSide ? floorGroups(diagSide.model.plan) : [];
  const findingLevel = diagSide ? floorIndexOf(diagSide.model.plan, diagProblems.find(x => x.id === diagSelId)?.level ?? '') : 0;
  const shownDiagLevel = Math.min(Math.max(0, diagFloors.length - 1), diagLevel ?? (findingLevel >= 0 ? findingLevel : diagSide ? streetFloorIndex(diagSide.model.plan) : 0));
  const diagHi = useMemo(() => highlightOf(diagProblems.find((x) => x.id === diagSelId)), [diagProblems, diagSelId]);
  // "Test this →" (owner 2026-10-22): an element move is placed in the What-if variant; any other move opens the What-if
  // with the tier-2 note. A move of the partner plan first opens that plan in Design review (cache restore), then applies.
  const [pendingTest, setPendingTest] = useState<{ raw: unknown; mv: Move; p?: Problem } | null>(null);
  // Suggest layouts (owner 2026-10-22, §11.4): the panel for one space of the base plan; nothing applied until "Use this layout".
  const [suggestSpace, setSuggestSpace] = useState<SpaceRef | null>(null);
  useEffect(() => { if (whatIf) whatIf.onSuggest = (sp) => setSuggestSpace(sp); }, [whatIf]);
  const suggestBase = useMemo(() => (suggestSpace && set?.model && setDone ? seedScoresOf(set.model, selfName, (s) => gazeRun?.outputs.get(s), suggestSpace.id) : null), [suggestSpace, set, setDone, selfName, gazeRun]);
  const suggestConfigHash = useMemo(() => (set ? configHash(resolveConfig(structuredClone(set.config))) : ''), [set]);
  const applyMove = (mv: Move, p?: Problem) => {
    if (mv.action?.kind === 'suggest-layouts') { setSuggestSpace(mv.action.space); return; }
    if (!mv.action) return; // "No change needed" (Move.manual is retired, §11.2 step 3)
    if (mv.action?.kind === 'new-plan') { toast(`“${mv.title}” ${mv.action.note}`, 6000); return; }
    if (!whatIf) { setPendingTest({ raw: set?.rawPlan, mv, p }); toast('What-if opens as soon as the plan has loaded; the move is kept until then'); return; }
    if (mv.action.kind === 'plan-edit') {
      // §11.2 "Preloaded moves": the template's expansion on the open plan's stated file; parameters adjustable.
      try {
        // §11.2 ctx: edgeTraffic / edgeCrossing from the base quick-look seed's chords (the 1 s store), when in hand.
        const ctx = placementCtxFor(mv.action.template, mv.action.params, whatIf.baseRaw, whatIf.base, set?.store);
        whatIf.preload({ problem_id: p?.id ?? '', title: mv.title, template: mv.action.template, params: mv.action.params }, ctx);
        setWhatifNote(`From the Plan diagnosis: “${mv.title}”. Preloaded as ${whatIf.variant.edits.length} plan edit${whatIf.variant.edits.length === 1 ? '' : 's'} (template ${mv.action.template}); adjust the parameters under Plan tools, then Run variant. Its effect is estimated until the variant is simulated.`);
      } catch (e) {
        whatIf.setTool({ kind: 'room' });
        setWhatifNote(`From the Plan diagnosis: “${mv.title}” could not be preloaded (${e instanceof Error ? e.message : String(e)}); draw it with the Plan tools.`);
      }
    } else if (mv.action.kind === 'element') {
      const pr = presetOf(mv.action.preset);
      if (pr) {
        const el = placeSegment(pr, nextElementId([whatIf.base, whatIf.shown], pr.key), mv.action.level, mv.action.segment[0], mv.action.segment[1]);
        whatIf.edit({ op: 'add', element: el });
        setWhatifNote(`From the Plan diagnosis: “${mv.title}”. ${mv.action.note} Its effect is estimated until the variant is simulated.`);
      }
    }
    goPlace({place:'change',change:'draw'});
  };
  const testMove = (p: Problem, mv: Move) => {
    if (diagShown === 'other' && pair) {
      const sc = SCENES.find((x) => x.plan === PLANS[pair.b]?.json && x.abPartner);
      if (sc) { setPendingTest({ raw: sc.plan, mv, p }); setSceneId(sc.id); start(sc.id); toast(`Opening ${otherName} to test “${mv.title}” (restored from the cache when it was simulated before)`, 6000); return; }
    }
    applyMove(mv, p);
  };
  useEffect(() => { if (pendingTest && whatIf && set?.rawPlan === pendingTest.raw) { const { mv, p } = pendingTest; setPendingTest(null); applyMove(mv, p); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [pendingTest, whatIf, set]);
  const overlay: DesignOverlay = useMemo(() => (isDiag
    ? { q: null, model: diagSide?.model ?? model, findings: diagPins, selected: diagSelId, amenityTag: '', encKinds, labelRooms: diagHi?.rooms.map((r) => r.id) ?? [], diagnosis: diagHi }
    : { q, model, findings: pinsShown, selected, amenityTag: tag, encKinds, hiCore, showWc, relBins, labelRooms }), [isDiag, diagSide, diagPins, diagSelId, diagHi, q, model, pinsShown, selected, tag, encKinds, hiCore, showWc, relBins, labelRooms]);
  useEffect(() => { if (flowCtl) flowCtl.update({ dim3d: dim === '3d' }); }, [flowCtl, dim]);
  // Single-plan Flow: the other option's top as a ghost reference when both run sets are loaded (R3-FIX10).
  useEffect(() => {
    if (!flowCtl || !set?.plan) return;
    const other = Object.entries(abTops).find(([id]) => id !== set.plan!.id);
    flowCtl.update({ ghostTop: other ? { label: PLANS[other[0]]?.name.includes(' · ') ? PLANS[other[0]].name.split(' · ').slice(1).join(' · ') : other[0], flowMax: other[1] } : null });
  }, [flowCtl, set, setDone, abTops]);

  /** Tab change (R2F7c, R3-FIX2d): the selected card belongs to its question; the rail goes back to the top; the evidence
   *  drawer closes unless the user opened it on that tab. */
  const goTab = (k: Tab) => {
    if (k !== view) {
      setSelected(null); setFocusOn(null);
      rail.current?.scrollTo({ top: 0 });
      if (drawer.current?.open && drawerUserTab.current !== k) { drawerProgrammatic.current = true; drawer.current.open = false; }
    }
    setView(k);
  };
  /** Go to a place (navigation design 2026-11-03): drives the existing view / tab state and writes `?panel` / `?map` /
   *  `?change`. A place change without a map opens that place's front (the gallery for Maps). */
  const goPlace = (w: Partial<Where>) => {
    routeFocus.current = true;
    setWorkspace(null); setSettingsOpen(false);
    const next: Where = { ...where, ...w };
    if (w.place && w.place !== where.place && w.map === undefined) next.map = null;
    if (next.change === 'compare' && !pair) next.change = 'move';
    setWhere(next);
    const st = placeState(next, !!whatIf);
    setTab(st.tab);
    if (st.tab === 'review') goTab(st.view);
    if (st.field) setL({ field: st.field });
    if (st.peak) seekPeak();
    const url = new URL(window.location.href), qy = placeQuery(next);
    url.searchParams.delete('workspace');
    url.searchParams.set('panel', qy.panel);
    for (const k of ['map', 'change'] as const) { const v = qy[k]; if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); }
    if (url.href !== window.location.href) window.history.pushState({}, '', url);
  };
  // Browser Back/Forward restores navigation without throwing away running workers or studies.
  restoreRoute.current = () => {
      const q = new URLSearchParams(window.location.search);
      if (!q.has('scene') || ['source', 'import', 'connect', 'prepared'].includes(q.get('panel') ?? '')) return;
      const requested = q.get('scene')!;
      const routedSettings = readAppliedSettings(q, initialSettings.days);
      if ((requested !== (ran?.sceneId ?? sceneId) || !sameAppliedSettings(routedSettings, appliedSettings.current)) && SCENES.some(s => s.id === requested)) { setSceneId(requested); start(requested, routedSettings); }
      const ws = q.get('workspace');
      setWorkspace(ws === 'setup' || ws === 'detail' || ws === 'report' ? ws : null);
      const detail = q.get('detail'); if (detail === 'low' || detail === 'mid' || detail === 'high') setDetailStage(detail);
      const next = parsePlace(window.location.search, !!planPair(requested));
      setWhere(next); const state = placeState(next, !!whatIf);
      setTab(state.tab); setView(state.view); if (state.field) setL({ field: state.field });
      if (state.peak) seekPeak();
      routeFocus.current = true;
  };
  useEffect(() => {
    const restore = () => restoreRoute.current();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  useEffect(() => {
    if (!routeFocus.current) return;
    routeFocus.current = false;
    const frame = requestAnimationFrame(() => content.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [workspace, where, tab]);
  /** "Crowded at the busiest hour": the replay clock goes to the moment with most people on the floor. */
  const seekPeak = () => {
    if (!session) return;
    const best = session.series.reduce<readonly [number, number] | null>((b, x) => { const n = x.byState.reduce((p, c) => p + c, 0); return !b || n > b[1] ? [x.t_s, n] : b; }, null);
    if (best) void session.replay.seek(best[0]);
  };
  // A reloaded or shared crowded-map link seeks once its replay day is in.
  const peakDone = useRef(!boot.s.peak);
  useEffect(() => { if (!peakDone.current && session && session.state.phase === 'done') { peakDone.current = true; seekPeak(); } });
  /** Old targets (guide, landing, quiet plan) land in their place through the same aliases as old links. */
  const navigate = (target: GuideTarget | 'plan' | 'flow' | 'gaze' | 'whatif') => goPlace(parsePlace(`?panel=${target}`, !!pair));
  // Try a change opens What-if once it has loaded (an old `?panel=whatif` link arrives before it has).
  useEffect(() => { if (whatIf && tab === 'review' && where.place === 'change' && view !== 'whatif') goTab('whatif'); }, [whatIf]); // eslint-disable-line react-hooks/exhaustive-deps
  const focusProblem = (id: string) => {
    setDiagSel(id); setDiagLevel(null);
    const p = diagPins.find((x) => x.id === id);
    const selectedRooms = diagProblems.find(x => x.id === id)?.rooms.filter(r => r.role === 'selected').map(r => r.id) ?? [];
    const area = diagSide?.model.plan.rooms.filter(r => selectedRooms.includes(r.id)).flatMap(r => r.polygon) ?? [];
    if (p?.pin) setFocus({ level: p.pin.level, point: p.pin.point, extent: area.length ? area : p.extent, key: Date.now() });
  };
  const scrollRailTo = (el: HTMLElement | null) => {
    const col = rail.current;
    if (!el || !col) return;
    const off = (sticky.current?.offsetHeight ?? 0) + 8;
    requestAnimationFrame(() => col.scrollTo({ top: el.getBoundingClientRect().top - col.getBoundingClientRect().top + col.scrollTop - off, behavior: 'smooth' }));
  };
  const pick = (f: Finding) => {
    // A pick that changes the question says so and pulses the tab (R3-FIX2a).
    if (f.q !== view) { toast(`Opened finding ${pinLabel(f, true)} (${shortOf(f)})`); setPulseTab({ q: f.q, key: Date.now() }); rail.current?.scrollTo({ top: 0 }); }
    setView(f.q); setSelected(f.id); setPickKey((k) => k + 1);
    if (f.tag && f.q === 3) {
      setAmenityTag(f.tag);
      // A room kind with no button (private office): a highlighted button for it, and a toast saying what is drawn (R5-FIX2).
      if (model && !model.static.amenity.some((a) => a.tag === f.tag)) {
        setExtraTag({ tag: f.tag, label: `${amenityLabel(f.tag)} (from finding ${pinLabel(f, true)})` });
        toast(`Showing ${amenityLabel(f.tag)}s: outlined, with how full each gets (walk times are computed for shared amenities only)`);
      }
    }
    if (f.pin && plan) {
      const li = floorIndexOf(plan, f.pin.level);
      if (levelSel !== 'all' && li >= 0) setLevelSel(li);
      setFocus({ level: f.pin.level, point: f.pin.point, key: Date.now(), extent: f.extent });
      setFocusOn(f.rank ?? 0);
    }
    if (drawer.current && !drawer.current.open) { drawerProgrammatic.current = true; drawer.current.open = true; }
  };
  // Land on the finding's evidence (R3-FIX2b): after the drawer's content has mounted (its sections have no offset until
  // the frame after it opens), retrying for up to ~1 s; scrolls only the right column, the selected card stays on top.
  useEffect(() => {
    if (!pickKey || !selected) return;
    const f = findings.find((x) => x.id === selected);
    if (!f) return;
    let tries = 0, raf = 0;
    const go = () => {
      const el = document.getElementById(f.evidence);
      if (!el || !drawer.current?.open || el.offsetTop === 0) { if (tries++ < 60) raf = requestAnimationFrame(go); return; }
      requestAnimationFrame(() => scrollRailTo(el));
    };
    raf = requestAnimationFrame(() => requestAnimationFrame(go));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickKey]);
  const wholePlan = () => { setFitKey((k) => k + 1); setFocusOn(null); setSpotLabel(null); if (flowCtl) { flowCtl.spotlight(null); if (flowCtl.ribbonFilter) flowCtl.update({ ribbonFilter: null }); } };
  const pickId = useCallback((id: string) => { const f = findings.find((x) => x.id === id); if (f) pick(f); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [findings, plan, levelSel]);
  /** Flow "show on plan" (R4-FIX1c): frame the spot, light it for 2 s (a halo along the link route, the door, or the desk
   *  zone outline), turn the ribbons on filtered to a zone row's zone → destination, and say so in the focus chip. */
  const showSpot = (s: Spot) => {
    if (!plan) return;
    const li = floorIndexOf(plan, s.level);
    if (levelSel !== 'all' && li >= 0) setLevelSel(li);
    const extent = [...(s.pts ?? []), ...(s.box ? [[s.box[0], s.box[1]], [s.box[2], s.box[3]]] as [number, number][] : [])];
    setFocus({ level: s.level, point: s.point, key: Date.now(), extent });
    if (flowCtl && view === 'flow') {
      flowCtl.spotlight({ level: s.level, pts: s.pts, box: s.box, door: s.door, label: s.label });
      if (s.zone) { flowCtl.setShow({ ribbons: true }); flowCtl.update({ ribbonFilter: { zone: s.zone, dest: s.dest } }); }
      else if (flowCtl.ribbonFilter) flowCtl.update({ ribbonFilter: null });
    }
    setSpotLabel(`showing ${s.label}`);
  };

  // The "+N" legend line fans its chip out on the plan (R5-FIX3).
  const fanOut = () => { const k = legend.clusterKey; if (!k) return; for (const r of renderers.current.values()) { r.expanded.clear(); r.expanded.add(k); r.render(); } };
  const perRunText = model ? perRun(model.config) : '';
  const sel = findings.find((f) => f.id === selected);
  const settingsScene = SCENES.find(s => s.id === sceneId);
  const settingsSource = useMemo(() => settingsScene ? officeWorkdayConfig(settingsScene.config, settingsScene.plan) : { run: { seed: 1 } }, [settingsScene]);
  const settingsChanged = configHash(resolveConfig(workspaceConfig(settingsSource, runDraft))) !== configHash(resolveConfig(workspaceConfig(settingsSource, appliedDraft)));
  const changed = !!ran && (ran.sceneId !== sceneId || ran.nSeeds !== nSeeds || ran.deskPolicy !== deskPolicy || (ran.stress ?? null) !== (fid.stress?.id ?? null) || settingsChanged);
  const busy = !cancelled && (st?.phase === 'running' || set?.state.phase === 'running' || set?.state.phase === 'analysing');
  const failed = st?.phase === 'error' || set?.state.phase === 'error';
  const estMin = lastRunMin && ran ? lastRunMin * (nSeeds / ran.nSeeds) : nSeeds * 1.3;
  // The full progress card covers the plan only until there is something to show: the geometry for a question tab, the
  // first simulated day for Flow; after that progress sits in the tier strip above the plan.
  const needCard = q !== null || isDiag ? !model && set?.state.phase !== 'error' : view === 'flow' ? !simulated && set?.state.phase !== 'error' : view === 'replay' && !done && st?.phase !== 'error';
  const pngReady = view === 'gaze' || view === 'whatif' || isDiag ? false : q !== null ? !!model : view === 'flow' ? simulated : done;
  const summaryReady = view === 'gaze' ? !!gazeOut : view === 'whatif' ? !!whatIf : pngReady;
  const caption = view === 'whatif'
    ? 'What-if: add or change elements (walls, partitions, screens, furniture) on the Variant and compare where eyes land (G) and who is seen (E) with the Base, on one shared scale.'
    : view === 'gaze'
    ? (dim === '3d' ? 'Gaze, first person: the camera at a chosen person\'s eye at the Replay clock; walls shaded by where eyes land at each height.' : 'Gaze: where eyes land (G, floor and walls with their heights) and who is seen by passers (E). Two separate maps, per 100 person-h on the floor.')
    : view === 'diagnosis' ? 'Plan diagnosis: problems ranked by people affected × time lost a day, pinned on the plan at true scale.'
    : view === 'plan' ? ''
    : captionOf(view, flowCtl, t, start_s, cfg?.run.seed, shownN || (set?.seeds.length ?? nSeeds), layers, { dim3d: dim === '3d', encKinds, showWc });
  const sc0 = SCENES.find((x) => x.id === sceneId);
  const estJob = sc0 ? jobs.estimateMin(workOf(deskCount(sc0.plan), sc0.config.run?.duration_s ?? 43200, nSeeds)) : estMin;
  const est = Math.max(1, Math.round(Number.isFinite(estJob) ? estJob : estMin));
  const runLabel = `Run ${sceneShort(sceneId)}${nSeeds !== ran?.nSeeds ? ` · ${nSeeds} simulated day${nSeeds > 1 ? 's' : ''}` : ''} (${minText(est)})`;
  // Run while a run set simulates (R3d): queued with a "stop and run now" option, never a silent no-op.
  const go = () => { if (busy) { setQueued(sceneId); toast(`${sceneShort(sceneId)} queued: starts when ${sceneShort(ran?.sceneId ?? sceneId)} finishes`, 5000); return; } start(sceneId); };
  useEffect(() => { if (queued && !busy) start(queued); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [queued, busy]);
  const reviewEta = jobs.jobs.find((j) => j.id === 'review' && j.state === 'running')?.eta;
  const pngFooter = (li: number): string[] => {
    const key = renderers.current.get(li)?.roomKey ?? [], keyLine = key.length ? [`Rooms: ${key.map((k) => `${k.n} ${k.name}`).join(' · ')}`] : [];
    if (view === 'flow' && flowCtl) { const fa = plan && cfg ? flowAnswer(flowCtl, plan, cfg, start_s) : null; return [...(fa ? [`Found: ${fa.found}. → ${fa.change}.`] : []), ...flowStripText(flowCtl, start_s), ...keyLine]; }
    if (view === 'replay') { const ra = session ? replayAnswer(session, start_s) : ''; return [...(ra ? [`Busiest moment: ${ra}.`] : []), ...keyLine]; }
    if (!model) return keyLine;
    const head = answer ? [answerText(answer)] : [];
    if (q !== 1 && q !== 3) return [...head, ...keyLine];
    const sc = walkScaleFor(walkValues(model, q, tag), q, relBins);
    return [...head, walkBinsText(sc, q === 1 ? 'dot = walk to nearest core' : `dot = walk to nearest ${amenityLabel(tag)}`) + (relBins ? ' (quantiles of this plan)' : ' (fixed bins)'), ...keyLine];
  };
  // Title strip (R4-FIX8c): project · option · level · scenario · window · seeds · build · date, on the canvas, every
  // PNG and the video.
  const sceneParts = sceneNameParts(SCENES.find((s) => s.id === (ran?.sceneId ?? sceneId))?.name ?? '');
  const winText = view === 'flow' && flowCtl ? (flowCtl.mode === 'clock' ? `so far to ${hhmm(start_s + flowCtl.clock.t)}` : flowCtl.mode === 'peak' && set?.flow ? `peak ${hhmm(start_s + set.flow.peak.t0)}–${hhmm(start_s + set.flow.peak.t1)}` : 'whole day per hour')
    : view === 'replay' ? `${Number.isFinite(t) ? hhmm(start_s + t) : '--:--'} (seed ${cfg?.run.seed ?? 1})` : cfg ? `${clock(cfg, 0)}–${clock(cfg, duration)}` : '';
  const nS = set?.seeds.length ?? nSeeds;
  const soFar = view === 'flow' && flowCtl?.mode === 'clock';
  // The title strip (canvas, PNG, video) says which tier the numbers are: geometry, quick look (1 day) or N seeds.
  const seedsText = soFar ? `seed ${flowCtl?.clockFlow?.seed ?? 1} of ${nS}, cumulative ${hhmm(start_s)}–${hhmm(start_s + (flowCtl?.clock.t ?? 0))}`
    : tier === 'geometry' ? 'plan geometry (no simulation)' : tier === 'quick' ? 'provisional · 1 simulated day · no range yet' : `${nS} simulated day${nS > 1 ? 's' : ''}`;
  const splitFloorName = (li: number) => { const f = plan ? floors[floorIndexOf(plan, li)] : undefined; return f && f.members.length > 1 ? f.name : undefined; };
  const titleFor = (li: number) => [sceneParts.project, sceneParts.option, splitFloorName(li) ?? plan?.levels[li]?.name?.replaceAll('::',' · ') ?? plan?.levels[li]?.id ?? '', sceneParts.scenario || 'scenario', soFar ? '' : winText, seedsText, ENV.build_hash === 'dev' ? '' : `build ${ENV.build_hash}`, new Date().toISOString().slice(0, 10)].filter(Boolean);
  /** Export summary (R10b): the current view as one PNG — title, what it answers, the headline text, the drawings, findings. */
  const leftCol = useRef<HTMLDivElement>(null);
  const exportSummary = () => {
    const left = leftCol.current, right = rail.current;
    const viewName = q !== null ? `Q${q} ${QUESTIONS[q].title}` : isDiag ? 'Plan diagnosis' : view === 'flow' ? 'Flow' : view === 'replay' ? 'Replay' : view === 'gaze' ? 'Where people look' : 'What-if';
    const parts = [
      { lines: textsOf(left, '.viewanswers', 1) },
      { heading: 'What it shows', lines: [...textsOf(left, '.answer .answerline, .answerbox p, .whatif-headline', 4), ...textsOf(right, '.gazerail .answerline, .shows .answerline', 4)] },
      { heading: 'Findings', lines: textsOf(right, '.findings ol > li .text', 6).map((t, i) => `${i + 1}. ${t}`) },
      { heading: 'Checks that pass', lines: textsOf(right, '.passes .passchip', 6) },
    ];
    const title = [sceneParts.project, sceneParts.option, viewName, sceneParts.scenario, seedsText].filter(Boolean).join(' · ');
    exportSummaryPng(`${plan?.id ?? 'plan'}-${q ? `q${q}` : view}-summary.png`, title, parts, visibleCanvases(left?.querySelector('.planwrap') ?? left, view === 'whatif' ? 2 : 3));
  };
  const chipText = spotLabel && view === 'flow' ? spotLabel : focusOn !== null && sel ? `zoomed to finding ${pinLabel(sel, true)}` : 'not at whole-plan view';
  // Top-bar views (owner 2026-11-03, "make it more easy to navigate"): every view one click away, in place of the
  // folded "Explore more tools"; the question tables stay reachable as "Details: metric tables" from each open map's numbers fold.
  const onReview = tab === 'review';
  /** Every export, in the Plan & setup menu (navigation design 2026-11-03); acts on the view shown. */
  const jobsLive = useJobs().running().length > 0;
  const exportsNode = session && plan ? (
    <div className="exports" id="exports">
      <button disabled={!model} title={!model ? READY_RUNSET : 'every design-question number with readable labels and units, plus gaze rows when computed'} onClick={() => model && saveText(`${plan.id}-design-metrics.csv`, () => designReportCsv(model, gazeOut, plan))}>design metrics CSV</button>
      <button disabled={!summaryReady} title={!summaryReady ? 'available when the results are in' : 'the current view as one image: the plan, what it shows and the findings'} onClick={() => exportSummary()}>Export summary PNG</button>
      <details className="rawexports"><summary>raw data (exact numbers)</summary>
      <button disabled={!set?.summary} title={!set?.summary ? READY_RUNSET : undefined} onClick={() => set?.summary && saveText(`${plan.id}-runset-${set.seeds.length}days.csv`, () => runSetCsv(set.summary!))}>all simulated days, exact CSV</button>
      <button disabled={!model} title={!model ? READY_RUNSET : undefined} onClick={() => model && saveText(`${plan.id}-design-metrics-exact.csv`, () => designCsv(model))}>design metrics, exact CSV</button>
      <button disabled={!rec} onClick={() => rec && saveText(`${rec.run_id}-summary-metrics.csv`, () => summaryCsv(rec))}>summary metrics CSV</button>
      <button disabled={!rec} onClick={() => rec && saveText(`${rec.run_id}-per-space.csv`, () => perSpaceCsv(rec))}>per-space CSV</button>
      <button disabled={!rec} onClick={() => rec && saveText(`${rec.run_id}-per-role.csv`, () => perRoleCsv(rec))}>per-role CSV</button>
      <button disabled={!rec} onClick={() => rec && saveText(`${rec.run_id}-run-record.json`, () => JSON.stringify(rec, null, 2), 'application/json')}>run record JSON</button>
      <button disabled={!session.record||session.state.phase!=='done'} title="Plan, settings, native connector geometry and original events; restore requires this exact build and identical regenerated evidence" onClick={()=>saveText(`${session.record!.run_id}-replay-evidence.json`,()=>exportReplayArtifact(captureReplayArtifact(session)),'application/json')}>replay evidence JSON</button>
      </details>
      {dim === '2d' && canvases.map(({ i, name }) => <button key={i} disabled={!pngReady} title={!pngReady ? (q !== null || view === 'flow' ? READY_RUNSET : view === 'replay' ? 'available when the replay day finishes simulating' : 'use Export summary on this tab') : undefined} onClick={() => { const r = renderers.current.get(i); if (r) downloadCanvasPng(`${plan.id}-${name}-${q ? `q${q}` : view === 'flow' ? `flow-${flowCtl?.mode ?? ''}` : Number.isFinite(t) ? hhmm(start_s + t).replace(':', '') : 'plan'}.png`, r.canvas, [...pngFooter(i), `nearest standard scale ${standardScale(r.view.scale)} at 96 dpi (screen ${fmt(r.view.scale, 1)} px per m)`]); }}>plan {name} PNG</button>)}
    </div>
  ) : <span className="muted">available when a plan is open</span>;
  // Three places (owner 2026-11-03): the active one follows what is shown, so views reached from inside (a finding's
  // pick, the guide) still light the right tab.
  const activePlace: Place = tab === 'ab' || view === 'whatif' ? 'change' : isDiag ? 'read'
    : view === 'flow' || view === 'gaze' || view === 'replay' || q !== null ? 'maps' : where.place;
  // One model-notes line under the findings: the quiet plan's notes and the findings' artefact notes.
  // Maps: which findings use each card, and the open map's title (a view reached from inside names its own card).
  const mapsUsedBy = Object.fromEntries(MAP_CARDS.map((c) => [c.id, (diagSide?.diag.problems ?? []).filter((p) => mapForProblem(p.kind) === c.id).map((p) => p.rank)])) as Record<MapId, number[]>;
  const openMapId: MapId | null = where.map ?? (view === 'flow' ? 'walk' : view === 'gaze' ? 'see' : view === 'replay' ? 'play' : null);
  const openMapTitle = openMapId ? MAP_CARDS.find((c) => c.id === openMapId)!.title : q !== null ? `${QUESTIONS[q].title}: numbers` : '';
  const recordedNotes = useMemo(() => session && done && plan && cfg ? recordedModelNotes(plan, roster(plan, cfg), indexLog(session.events)) : [], [session, done, plan, cfg]);
  const modelNotes = mergeModelNotes([...quietNotes, ...recordedNotes], findings.filter((f) => f.artefact).map((f) => f.text.split(/[.;:]/)[0].trim()));
  const gridlockCount = session?.record?.warnings.filter(w => w.startsWith('W_GRIDLOCK')).length ?? 0;
  const navTabs: { key: Place; label: ReactNode; title: string; testid: string }[] = [
    { key: 'read', label: 'Results', title: 'Findings, evidence and suggested adjustments', testid: 'tab-read' },
    { key: 'maps', label: <>Maps &amp; replay{gazeRun?.state.phase === 'running' && <span className="badge">{Math.round(100 * gazeRun.state.progress)} %</span>}</>, title: 'Movement, crowding and recorded journeys on the plan', testid: 'tab-maps' },
    { key: 'change', label: <>Try a change{abRunning && <span className="badge">running</span>}</>, title: 'Try a move from a finding, compare with another option, or draw your own change', testid: 'tab-change' },
  ];
  // The numbers behind an open map (navigation design 2026-11-03): its question tables, folded; a table opens in place and
  // the crumb or "back to the map" returns.
  const numberQs: Question[] = q !== null ? [q] : openMapId ? MAP_QUESTIONS[openMapId] : [];
  const detailsTabs = activePlace === 'maps' && numberQs.length > 0 && (
    <details className="numbers" data-testid="numbers-fold" open={q !== null || undefined}>
      <summary>numbers</summary>
      <div className="seg small" role="group" aria-label="metric tables">
        {numberQs.map((k) => { const off = k !== 1 && !model; return <button key={k} aria-pressed={view === k} className={view === k ? 'on' : ''} disabled={off} title={off ? READY_RUNSET : QUESTIONS[k].ask} onClick={() => goTab(k)}>{QUESTIONS[k].title}{off && <span className="why"> (after the simulation)</span>}</button>; })}
        {q !== null && where.map && <button className="ghost" onClick={() => goPlace({ place: 'maps', map: where.map })}>← back to the map</button>}
      </div>
    </details>
  );

  const runControls = (          <div id="studio-settings" className="runbar run-settings" role="region" aria-label="Plan and simulation settings">
            <select aria-label="plan and scenario" value={sceneId} onChange={(e) => setSceneId(e.target.value)}>{SCENES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <OpenPlanButton onOpen={openImported} current={set ? { rawPlan: set.rawPlan, id: plan?.id ?? 'plan' } : undefined} />
            {set && <LabelChoices rawPlan={set.rawPlan} onChoose={chooseLabel} />}
            {/* Fidelity dial (spec §2.8): how much is computed, never how people behave; outside every hash. */}
            <label className="fidelity" title={`Speed ↔ accuracy. ${FIDELITY_LEVELS.map((l) => `${FIDELITY_NAME[l]}: ${LEVEL_HINT[l]}`).join('. ')}. Results show first and refine in place; changing the level never discards days already simulated.`}>Simulation coverage <select aria-label="fidelity" data-testid="fidelity-select" value={levelOfN(nSeeds) ?? 'custom'} onChange={(e) => e.target.value !== 'custom' && chooseLevel(e.target.value as Fidelity)}>
              {FIDELITY_LEVELS.map((l) => <option key={l} value={l}>{FIDELITY_NAME[l]} · {FIDELITY[l].seeds} day{FIDELITY[l].seeds > 1 ? 's' : ''}</option>)}
              {!levelOfN(nSeeds) && <option value="custom">custom · {nSeeds} days</option>}
            </select></label>
            <label className="seeds" title="How many different days to simulate (different arrivals and choices each day); 1 = one day, no range">simulated days <input type="number" min={1} max={20} value={nSeeds} onChange={(e) => setNSeeds(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} /></label>
            <label className="stress" title={`Stress-test scenario (A): a named change of existing settings, its own run set. ${STRESS.map(stressText).join('; ')}.`}>scenario <select aria-label="stress scenario" data-testid="stress-select" value={fid.stress?.id ?? ''} onChange={(e) => { const x = stressById(e.target.value); fidelity.setStress(x); ab.setForm({ stress: x?.id ?? null }); }}>
              <option value="">as set</option>{STRESS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select></label>
            <label>Attendance <select aria-label="Attendance" value={runDraft.occupancy ?? resolveConfig(SCENES.find(s => s.id === sceneId)?.config ?? {run:{seed:1}}).scenario.occupancy_fraction} onChange={e => setRunDraft(d => ({...d,occupancy:Number(e.target.value)}))}>{[1,.75,.5,.25,0,resolveConfig(SCENES.find(s => s.id === sceneId)?.config ?? {run:{seed:1}}).scenario.occupancy_fraction].filter((n,i,a) => a.indexOf(n)===i).sort((a,b)=>b-a).map(n=><option key={n} value={n}>{Math.round(n*100)}%</option>)}</select></label>
            <label>Weekday <select aria-label="Weekday" value={runDraft.weekday ?? resolveConfig(SCENES.find(s => s.id === sceneId)?.config ?? {run:{seed:1}}).scenario.weekday} onChange={e => setRunDraft(d => ({...d,weekday:e.target.value as WorkspaceSettings['weekday']}))}>{[['mon','Monday'],['tue','Tuesday'],['wed','Wednesday'],['thu','Thursday'],['fri','Friday']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
            <DeskPolicySelect value={deskPolicy} onChange={setDeskPolicy} />
            <label>Step-free route share <select aria-label="Step-free route share" aria-describedby="step-free-help" value={settingsSource.population?.actors?.length ? '' : runDraft.stepFree ?? ''} disabled={!!settingsSource.population?.actors?.length} onChange={e => setRunDraft(d => ({ ...d, stepFree: e.target.value === '' ? undefined : Number(e.target.value) }))}>
              <option value="">Use source settings</option>{[0,.05,.1,.2,.5,1,...(runDraft.stepFree === undefined ? [] : [runDraft.stepFree])].filter((n,i,a) => a.indexOf(n) === i).sort((a,b) => a-b).map(n => <option key={n} value={n}>{Number((n*100).toFixed(2))}%</option>)}
            </select></label>
            <p id="step-free-help" style={{ flexBasis: '100%', fontSize: 13, lineHeight: 1.6 }}>{settingsSource.population?.actors?.length ? 'This source supplies individual people and route flags, so this share cannot replace them.' : 'Draft assumption for generated role profiles. Run applies it to replay and results. Flagged people use lifts instead of stairs; 5% or more also changes the doorway-flow assumption.'} Coverage and model limits are listed above.</p>
            {/* Never a disabled primary with only a tooltip (R3-FIX1a): a "results current" chip and an enabled Re-run, or
                the primary Run of what changed. */}
            {changed || failed
              ? <button className="primary" onClick={go}>{changed ? runLabel : `Run ${sceneShort(sceneId)} again (≈ ${est} min)`}</button>
              : <><span className={`chip ${set?.restored ? 'ok' : cancelled ? 'warn' : busy ? 'busy' : 'ok'}`} data-testid="run-chip">{set?.restored ? '✓ restored from cache' : cancelled ? 'cancelled' : busy ? `… simulating${reviewEta !== undefined ? ` · ${minText(reviewEta / 60)} left` : ''}` : '✓ results current'} · {sceneShort(sceneId)} · {ran?.nSeeds ?? nSeeds} simulated day{(ran?.nSeeds ?? nSeeds) > 1 ? 's' : ''}</span>
                <button onClick={go} title={`simulate ${sceneShort(sceneId)} again (${minText(est)}); results of the same plan, settings, days and build come back from the cache`}>{cancelled ? `Run again (${minText(est)})` : 'Re-run'}</button></>}
            {queued && <span className="banner" role="status">{sceneShort(queued)} queued: starts when {sceneShort(ran?.sceneId ?? sceneId)} finishes ({minText((reviewEta ?? NaN) / 60)}). <button onClick={() => { const q = queued; setQueued(null); start(q); }}>Stop it and run {sceneShort(queued)} now</button> <button className="ghost inline" onClick={() => setQueued(null)}>Drop</button></span>}
            {changed && ran && !queued && <span className="banner">Showing {sceneShort(ran.sceneId)} · {ran.nSeeds} simulated day{ran.nSeeds > 1 ? 's' : ''}. Press Run to simulate {sceneShort(sceneId)}{nSeeds !== ran.nSeeds ? ` over ${nSeeds} days` : ''} ({minText(est)}).</span>}
            {!changed && (set?.state.phase === 'error' || st?.phase === 'error') && <span className="status error">
              {set?.state.phase === 'error' && <>simulation error: {set.state.message}</>}
              {st?.phase === 'error' && <> · replay error: {st.message}</>}
            </span>}
          </div>);
  const showChangeStudy = activePlace === 'change' && tab === 'review' && where.change !== 'draw';

  return (
    <div className="app architect-workspace">
      <a className="workspace-skip" href="#workspace-content">Skip to workspace</a>
      <header className="top">
        <button className="studio-brand" onClick={onHome} aria-label="behavior-sim home"><span className="brand-pixel" aria-hidden="true" />behavior-sim<span className="brand-period">.</span></button>
        <div className="workspace-project"><strong>{sceneOf(ran?.sceneId ?? sceneId).project || sceneShort(sceneId)}</strong><span>{changed ? 'Settings changed · apply in Plan & setup' : busy ? 'Simulating your plan…' : `${ran?.nSeeds ?? nSeeds} simulated day${(ran?.nSeeds ?? nSeeds) > 1 ? 's' : ''} requested`}</span></div>
        <span className="headtools"><details className="workspace-utilities"><summary aria-label="More tools"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5h12M4 10h12M4 15h12"/></svg></summary><div><JobsPanel /><GlossaryButton /><LibraryPanel /></div></details></span>
      </header>
      <div className="navigation-shell">
      <aside className="workspace-sidebar"><nav aria-label="Workspace">
        <button aria-current={workspace === 'setup' ? 'page' : undefined} className={workspace === 'setup' ? 'on' : ''} onClick={() => openWorkspace('setup')}><span>01</span><div>Plan &amp; setup<small>Source, spaces, people &amp; day</small></div></button>
        {navTabs.map((t, i) => { const on = t.key === 'change' ? workspace === 'detail' || !workspace && activePlace === t.key : !workspace && activePlace === t.key; return <button key={t.key} aria-current={on ? 'page' : undefined} className={on ? 'on' : ''} title={t.title} data-testid={t.testid} onClick={() => goPlace({ place: t.key, map: null, ...(t.key === 'change' ? {change:'move' as const} : {}) })}><span>0{i + 2}</span><div>{t.label}<small>{t.key === 'read' ? 'Understand what stands out' : t.key === 'maps' ? 'Explore the recorded day' : 'Preview, test and compare'}</small></div></button>; })}
      </nav><div className="workspace-sidebar-bottom"><button aria-current={workspace === 'report' ? 'page' : undefined} className={workspace === 'report' ? 'on' : ''} onClick={() => openWorkspace('report')}>Review sheet &amp; export</button></div></aside>
      <div id="workspace-content" className="workspace-content" ref={content} tabIndex={-1}>
      {pendingImport && <PlanIntakeReview opened={pendingImport} onConfirm={confirmImported} onBack={() => setPendingImport(null)} />}
      {!pendingImport && <>
      <div className="studio-context"><span>{sceneOf(ran?.sceneId ?? sceneId).project || sceneShort(sceneId)} <span className="context-separator">/</span> {cfg ? appliedScenarioLines(cfg, set?.seeds ?? [], shownN)[0] : sceneOf(ran?.sceneId ?? sceneId).scenario}</span><span>{changed ? 'Settings changed · apply in Plan & setup' : busy ? 'Simulating your plan' : `${ran?.nSeeds ?? nSeeds} simulated day${(ran?.nSeeds ?? nSeeds) > 1 ? 's' : ''}`}</span></div>

      {workspace && (!session || !plan) && <p className="workspace-notice" role="status">Loading plan geometry…</p>}
      {workspace === 'setup' && session && plan && <SetupWorkspace session={session} controls={runControls} exports={exportsNode} changed={changed} onRun={go} busy={busy} runSummary={<>{sceneShort(sceneId)} · {nSeeds} simulated day{nSeeds === 1 ? '' : 's'} · {Math.round((runDraft.occupancy ?? resolveConfig(settingsSource).scenario.occupancy_fraction) * 100)}% attendance · {runDraft.weekday ?? resolveConfig(settingsSource).scenario.weekday} · {settingsSource.population?.actors?.length ? 'source individual route flags' : runDraft.stepFree === undefined ? 'source route settings' : `${Number((runDraft.stepFree * 100).toFixed(2))}% step-free route share`}</>} onImport={onImport} onConnect={onConnect} onStudy={() => openWorkspace('detail')} onReport={() => openWorkspace('report')} onClose={() => goPlace({place:'read'})} />}
      {workspace === 'detail' && session && plan && <DetailWorkspace stage={detailStage} onStage={chooseDetail} session={session} ctl={whatIf} baseSet={set} onEditor={() => goPlace({place:'change',change:'draw'})} onResults={() => goPlace({place:'read'})} />}
      {workspace === 'report' && session && plan && <ReviewSheet session={session} baseSet={set} comparisons={studyComparisons} whatIf={whatIf} onClose={() => openWorkspace(null)} />}
      {!workspace && <>
      {tab === 'review' && plan && (layoutNotDrawn(plan) || plan.levels.length > 1) && <details className="plan-caveats"><summary>{layoutNotDrawn(plan) ? 'Layout not drawn · fit-out results have low confidence' : 'Modelled floors and drawing notes'}</summary>{layoutNotDrawn(plan) && <LayoutBanner plan={plan} />}{plan.levels.length > 1 && <p>Stair preference counts the levels represented in this plan. Omitted floors are not inferred.</p>}</details>}
      {suggestSpace && set?.plan && (
        <SuggestPanel space={suggestSpace} plan={set.plan} rawPlan={set.rawPlan} config={set.config} env={ENV} config_hash={suggestConfigHash}
          quick_seed={set.seeds[0]} seeds={set.seeds} baseScores={suggestBase} quick_wall_s={set.timings.quick_seed_s ?? set.timings.quick_s ?? null}
          onClose={() => setSuggestSpace(null)}
          onUse={(v, origin, note) => { setSuggestSpace(null); if (!whatIf) return; whatIf.origin = null; whatIf.setVariant(v); whatIf.suggestOrigin = origin; setWhatifNote(note); goPlace({place:'change',change:'draw'}); }} />
      )}

      {/* Try a change (owner 2026-11-03): three ways in, then the existing What-if or A/B view below. */}
      {activePlace === 'change' && <ChangeChooser mode={tab === 'ab' ? 'compare' : where.change} partner={pair ? otherName : undefined}
        fromFinding={where.change === 'move' ? diagSide?.diag.problems.find((p) => p.id === diagSelId)?.moves[0]?.title : undefined}
        onPick={(m) => goPlace({ place: 'change', change: m })} />}
      {showChangeStudy && session && plan && diagData && !publicStudyScenario && <SuggestedChanges plan={plan} rawPlan={set?.rawPlan} diagnosis={diagData.self.diag} comparisons={studyComparisons} previewStore={set?.store ?? undefined} selectedFinding={diagSelId} onSelectFinding={setDiagSel} onEditor={(problem, move) => { if (problem && move && whatIf && set) { const preview = previewMove(plan, set.rawPlan, move, set.store ?? undefined); if (!preview.plan || !preview.variant) { toast(preview.note || 'This adjustment is not available for the current plan.'); return; } whatIf.origin = null; whatIf.suggestOrigin = null; whatIf.setVariant(preview.variant); if (problem.rooms[0]) whatIf.selectRoom(problem.rooms[0].id); goPlace({place:'change',change:'draw'}); } else { if (problem?.rooms[0] && whatIf) whatIf.selectRoom(problem.rooms[0].id); goPlace({place:'change',change:'draw'}); } }} onSuggestLayouts={setSuggestSpace} onResults={() => goPlace({place:'read'})} onReport={() => openWorkspace('report')} />}
      {activePlace === 'change' && !showChangeStudy && tab === 'review' && view !== 'whatif' && <p className="muted pad" role="status">What-if opens as soon as the plan has loaded.</p>}
      {showChangeStudy && (!diagData || publicStudyScenario) && <section className="workspace"><header className="workspace-intro"><div><h1>Try a change</h1><p>{publicStudyScenario ? 'Suggested office adjustments do not apply to this public building. Use the recorded maps to identify an area, then draw your change.' : 'Suggested adjustments appear when the plan analysis is ready. You can review the maps or start a manual edit.'}</p></div></header><div className="workspace-intro"><button onClick={() => goPlace({place:'maps',map:null})}>View maps &amp; replay</button><button onClick={() => goPlace({place:'change',change:'draw'})}>Open manual editor</button></div></section>}
      {/* One tab's canvases alive at a time (R1b): A/B mounts only on its tab; its comparison lives in the A/B store. */}
      {tab === 'ab' && <AbView env={ENV} reviewScene={sceneId} deskPolicy={deskPolicy} reviewSet={set} guide={<PixelGuide context="compare" onNavigate={navigate} />} />}
      {/* What the plan does (owner 2026-11-03, Option A): the quiet plan with its pencil notes beside the one findings list. */}
      {tab === 'review' && session && plan && activePlace === 'read' && (
        <main className={`run read${publicStudyScenario ? '' : ' results-study'}`} data-testid="read-place">
          {publicStudyScenario && <div className="readplan">
            <QuietPlan session={session} floor={pickedFloor} title={[sceneOf(ran?.sceneId ?? sceneId).project, sceneOf(ran?.sceneId ?? sceneId).option].filter(Boolean).join(' · ')}
              partner={pair ? otherName : undefined} onCompare={pair ? () => goPlace({ place: 'change', change: 'compare' }) : undefined}
              gaze={gazeOut} gazeProgress={gazeRun?.state.phase === 'running' ? gazeRun.state.progress : null} gazeEstimate={gazeEst} onComputeGaze={computeGaze}
              layer="off" notes showLayers={false} showCaveats={false} onNotes={setQuietNotes}
              onNote={(room) => { const id = diagSide ? noteToProblem(room, diagSide.diag.problems) : null; if (id) { setDiagSel(id); setDiagLevel(null); setFocus(null); return true; } return false; }}
              onSee={(ts) => { void session.replay.seek(ts); goPlace({ place: 'maps', map: 'play' }); }}
              onChange={(room) => {
                if (!whatIf) { toast('What-if opens as soon as the plan has loaded'); return; }
                setWhatifNote(`From the plan: ${roomName(plan, room)}. Draw the change with the Plan tools, then Run variant; its effect is estimated until the variant is simulated.`);
                goPlace({ place: 'change', change: 'draw' });
              }} />
          </div>}
          <div className="readcol diagcol" ref={leftCol}>
            {publicStudyScenario ? <section aria-label="Public study assessment"><h2>Customer and staff study</h2><p>Office desk and household recommendations do not assess this public plan. Review the recorded role journeys, venue dwell, door counts, crowding and encounters. Unsupported destinations and cross-grade connections remain source limitations; an independently reachable shop does not establish a connected whole-floor journey.</p><PublicStudyEvidence session={session}/><button onClick={() => goPlace({ place: 'maps', map: 'play' })}>View recorded journeys</button><button onClick={() => goPlace({ place: 'maps', map: 'walk' })}>View circulation evidence</button></section> : <>
            {model && set && <TierStrip set={set} tier={tier} text={tierText} />}
            {diagData && diagSide ? (
              <DiagnosisPage
                mapLink={(p) => { const m = mapForProblem(p.kind); return m && <button className="link" onClick={() => goPlace({ place: 'maps', map: m })}>See it on the map: {MAP_CARDS.find((c) => c.id === m)!.title}<StudyArrow /></button>; }}
                title="Results"
                subtitle={[sceneOf(ran?.sceneId ?? sceneId).project, `${fx(diagSide.diag.capacity.nia_m2)} m² net`, `${sceneOf(ran?.sceneId ?? sceneId).scenario || 'scenario'} ${cfg ? `${clock(cfg, 0)}–${clock(cfg, duration)}` : ''}`].filter(Boolean).join(' · ')}
                sides={{ self: diagData.self, other: diagData.other }} shown={diagShown} setShown={(k) => { setDiagShown(k); setDiagSel(null); setDiagLevel(null); setFocus(null); }}
                selected={diagSelId} onSelect={(id) => { setDiagSel(id); setDiagLevel(null); setFocus(null); setFitKey((k) => k + 1); }} onFocusProblem={focusProblem}

                planHead={`${diagSide.diag.capacity.desks} ${diagSide.diag.capacity.noun} · ${fx(diagSide.diag.capacity.m2PerDesk, 1)} m² per ${anchorOne(diagSide.diag.capacity.noun)} · ${fx(diagSide.diag.capacity.nia_m2)} m² net`}
                rawPlan={diagShown === 'self' ? set?.rawPlan : undefined} previewStore={diagShown === 'self' ? set?.store ?? undefined : undefined}
                comparisons={diagShown === 'self' ? studyComparisons ?? undefined : undefined}
                plan={(preview) => <ResultsDrawing session={session} plan={diagSide.model.plan} floor={shownDiagLevel}
                  proposed={preview.plan} moveTitle={preview.move?.title} previewNote={preview.note} roomIds={preview.roomIds} letter={preview.letter} tested={preview.tested}
                  onFloor={i => { setDiagLevel(i); setFocus(null); }}
                  overlay={{ ...overlay, q: null, model: diagSide.model, findings: diagPins, selected: diagSelId, diagnosis: diagHi }}
                  focus={focus} onFocus={() => { if (diagSelId) focusProblem(diagSelId); }}
                  onWhole={() => { setFocus(null); setFitKey(k => k + 1); }} onFit={() => setFocus(null)} fitKey={fitKey}
                  onPick={focusProblem} partner={diagShown === 'other'} days={shownN} title={diagSide.name} />}
                diagPlan={diagSide.model.plan}
                onSuggestLayouts={layoutRoom ? () => setSuggestSpace({ kind: 'room', id: layoutRoom.id }) : undefined}
                onTest={testMove} onDetails={() => goPlace({ place: 'maps', map: null })} onWhatIf={() => goPlace({ place: 'change', change: 'move' })}
                variant={variantCmp && t2 && diagShown === 'self' ? {
                  name: t2.name, cmp: variantCmp, plan: t2.plan, basePlan: diagData.self.model.plan, pairing: [...t2.pairing.values()],
                  seeds: t2Tier === 'full' ? t2.seeds : t2K > 1 ? t2.set.seeds : [t2.quick_seed], full: t2Tier === 'full', k: t2K, target: t2.set.seeds.length, unstable: variantUnstable,
                  onExport: () => saveText(`${plan.id}-${t2.name.replace(/[^A-Za-z0-9_-]+/g, '-')}.plan.json`, () => canonicalJson(t2.stated)),
                } : undefined}
                partner={pair && !diagData.other ? <p className="dpartner" data-testid="diag-partner">{partner && partner.model.n !== model?.n ? `The comparison with ${otherName} appears when all ${set?.seeds.length ?? nSeeds} simulated days of ${selfName} are in.` : <>The recommendation compares {selfName} with {otherName} once both are simulated with the same days: <button className="ghost inline" onClick={() => setTab('ab')}>Compare with {otherName} (A/B, reuses this run) →</button></>}</p> : undefined}
                start_s={start_s} duration_s={duration || 43200} stage={shownN && set ? { k: shownN, target: set.seeds.length } : undefined}
                foot={`Simulated: ${diagSide.diag.simulated ? `${shownN} simulated day${shownN > 1 ? 's' : ''} per option (seeds ${set?.seeds.slice(0, Math.max(1, shownN)).join(', ') ?? ''})` : 'not yet — plan geometry only'}; geometry numbers are exact. Robustness: ${robust ? 'comparison check of the assumption variants' : 'not checked yet (Compare → Check robustness)'}. “Estimated” effects are not yet simulated — Test this opens them in the What-if.`}
              />
            ) : <p className="muted pad">{set?.state.phase === 'error' ? `Run set error: ${set.state.message}` : `The plan diagnosis appears in a few seconds with the plan geometry (walks, exits); the simulated days follow (${waiting}).`}</p>}
            {needCard && (set || session) && (
              <details className="runcard-corner" open>
                <summary>Simulating · {Math.round(100 * (set?.state.progress ?? 0))} %</summary>
                {set && <RunProgress jobId="review" title={`Simulating ${set.seeds.length} day${set.seeds.length > 1 ? 's' : ''} of ${fmt((duration || set.duration) / 3600, 0)} h${set.seeds.length > 1 ? ' in parallel' : ''}`} sets={[set]}
                  extra={[{ label: `replay day (Replay, time-lapse)`, done, progress: duration ? (st?.t_s ?? 0) / duration : 0 }]} />}
              </details>
            )}
            </>}
            {gridlockCount > 0 && <p className="results-model-limit" role="note">Model limit: {gridlockCount} gridlock escapes in the recorded day. After 30 seconds blocked, the model forces entry into a full cell. Treat stop-time hotspots as diagnostic; their durations are not calibrated real-world waits.</p>}
            {modelNotes.length > 0 && <details className="model-notes" data-testid="model-notes"><summary>Model notes, not about your design ({modelNotes.length})</summary><ul>{modelNotes.map((n) => <li key={n}>{n}</li>)}</ul></details>}
          </div>
        </main>
      )}
      {/* Maps (owner 2026-11-03): the gallery, or the open map under a crumb back to it. */}
      {tab === 'review' && activePlace === 'maps' && (where.map === null && view === 'plan'
        ? session && plan ? <MapsWorkspace session={session} model={model} navigation={mapNavigation} onNavigation={setMapNavigation} days={set?.seeds.length ?? nSeeds} busy={busy} onRun={go} onDetailedMap={m => goPlace({place:'maps',map:m})} onChange={room => { if(whatIf) whatIf.selectRoom(room); goPlace({place:'change',change:'draw'}); }} /> : <p className="workspace-notice" role="status">Preparing the plan and simulation…</p>
        : <div className="mapcrumb"><button className="ghost" onClick={() => goPlace({ place: 'maps', map: null })} data-testid="all-maps">← all maps</button><h2>{openMapTitle}</h2></div>)}
      {tab === 'review' && session && plan && activePlace === 'maps' && view === 'plan' && where.map === 'day' && <PersonaDay key={session.client.runId} session={session} />}
      {tab === 'review' && session && plan && activePlace === 'maps' && view === 'plan' && where.map !== null && where.map !== 'day' && (
        <QuietPlan key={where.map} session={session} floor={pickedFloor} title={[sceneOf(ran?.sceneId ?? sceneId).project, sceneOf(ran?.sceneId ?? sceneId).option].filter(Boolean).join(' · ')}
          gaze={gazeOut} gazeProgress={gazeRun?.state.phase === 'running' ? gazeRun.state.progress : null} gazeEstimate={gazeEst} onComputeGaze={computeGaze}
          layer={mapView(where.map).layer ?? 'off'} showLayers={false} openStory={mapView(where.map).story}
          onSee={(ts) => { void session.replay.seek(ts); goPlace({ place: 'maps', map: 'play' }); }}
          onChange={(room) => {
            if (!whatIf) { toast('What-if opens as soon as the plan has loaded'); return; }
            setWhatifNote(`From the plan: ${roomName(plan, room)}. Draw the change with the Plan tools, then Run variant; its effect is estimated until the variant is simulated.`);
            goPlace({ place: 'change', change: 'draw' });
          }} />
      )}
      {tab === 'review' && session && plan && !isDiag && !showChangeStudy && view !== 'plan' && (
        <main className={`run${view === 'replay' ? ' replay-studio' : ''}`}>
          <div className="left" ref={leftCol}>
            {/* The map title above names this view (navigation design 2026-11-03); Replay's own heading is retired. */}
            <div className="layerbar">
              <div className="seg small" role="tablist" aria-label="2D or 3D">
                <button role="tab" aria-selected={dim === '2d'} className={dim === '2d' ? 'on' : ''} onClick={() => switchDim('2d')} title={VIEW_ANSWERS['2d']}>2D plan</button>
                <button role="tab" aria-selected={dim === '3d'} className={dim === '3d' ? 'on' : ''} onClick={() => switchDim('3d')} title="Levels stacked at true scale; the same evidence draped on the floor">3D</button>
              </div>
              {q !== null && model && <QControls model={model} q={q} amenityTag={tag} setAmenityTag={setAmenityTag} encKinds={encKinds} setEncKinds={setEncKinds} extraTag={extraTag} />}
              {floors.length > 1 && (
                <div className="seg small" aria-label="level">
                  <button aria-pressed={levelSel === 'all'} className={levelSel === 'all' ? 'on' : ''} onClick={() => setLevelSel('all')}>all levels</button>
                  {floors.map((f, i) => plan && f.members.every((m) => isContextLevel(plan, m)) ? null : <button key={f.members[0]} aria-pressed={levelSel === i} className={levelSel === i ? 'on' : ''} title={f.members.length > 1 ? `${f.members.length} split levels drawn as one floor` : undefined} onClick={() => setLevelSel(i)}>{f.name}</button>)}
                </div>
              )}
              {q !== null && <label className="checks"><input type="checkbox" checked={showPeople} onChange={(e) => setShowPeople(e.target.checked)} />show people at {Number.isFinite(t) ? hhmm(start_s + t) : '--:--'} (Replay clock)</label>}
            </div>
            {detailsTabs}
            {view !== 'replay' && <p className="viewanswers" data-testid="view-answers"><b>This view answers:</b> {viewAnswer(view)}{dim === '3d' ? <span className="muted"> · 3D: {VIEW_ANSWERS['3d']}</span> : null}</p>}
            {view === 'whatif' && whatifNote && <div className="banner whatifnote" role="status" data-testid="whatif-note">{whatifNote} <button className="ghost inline" onClick={() => setWhatifNote(null)}>Dismiss</button> <button className="ghost inline" onClick={() => goTab('diagnosis')}>← Plan diagnosis</button></div>}
            {view === 'flow' && flowCtl && <FlowBar c={flowCtl} start_s={start_s} dim3d={dim === '3d'} onNeed2d={() => switchDim('2d')} title={titleFor(levels[0] ?? 0).slice(0, 4).join(' · ')} />}
            {view === 'flow' && flowCtl && <FlowStrip c={flowCtl} start_s={start_s} dim3d={dim === '3d'} />}
            {view === 'replay' && (
              <details className="replay-layers"><summary>Drawing layers · {layers.field === 'none' ? 'people and movement' : layers.field}</summary><div className="layerbar">
                <div className="seg small" role="radiogroup" aria-label="field layer">
                  {FIELDS.map((f) => <button key={f.id} title={f.hint} aria-pressed={layers.field === f.id} className={layers.field === f.id ? 'on' : ''} onClick={() => setL({ field: f.id })}>{f.label}</button>)}
                </div>
                {(layers.field === 'dwell' || layers.field === 'density' || layers.field === 'flow' || layers.doorCounts || layers.encounters) && (
                  <div className="seg small" aria-label="window">
                    <button aria-pressed={layers.window === 'run'} className={layers.window === 'run' ? 'on' : ''} onClick={() => setL({ window: 'run' })}>whole run</button>
                    <button aria-pressed={layers.window === 'hour'} className={layers.window === 'hour' ? 'on' : ''} onClick={() => setL({ window: 'hour' })}>hour at playhead</button>
                  </div>
                )}
                <div className="checks">
                  {layers.field === 'dwell' && <label title="leave out the cells within 0.75 m of each desk, so the colour scale shows where people stay away from their own desk"><input type="checkbox" checked={layers.excludeDesks !== false} onChange={(e) => setL({ excludeDesks: e.target.checked })} />exclude own-desk sitting</label>}
                  {(layers.field === 'density' || layers.field === 'flow') && <label title="Gaussian smoothing, 0.75 m (flow 0.4 m); off = true-scale cells"><input type="checkbox" checked={layers.smooth} onChange={(e) => setL({ smooth: e.target.checked })} />smoothed (display only)</label>}
                  {([['queues', 'queues'], ['doorCounts', 'door counts'], ['encounters', 'encounter spots'], ['livePairs', 'live encounters'], ['headings', 'heading (walking people)'], ['actors', 'people'], ['trails', `walker trails (last ${durText(trailSpan)}, by purpose)`], ['labels', 'labels']] as const).map(([k, label]) => {
                    const only2d = dim === '3d' && (k === 'doorCounts' || k === 'labels' || k === 'trails' || k === 'headings');
                    // Inactive in 3D: the reason on screen; a click switches to 2D and turns the layer on (R3-FIX1b), the
                    // label's own default click no longer unticking it (R4-FIX1a).
                    return <WakeLabel key={k} off={only2d} why=" (2D only)" title={only2d ? 'shown in 2D only: click to switch to 2D' : undefined} checked={!!layers[k]} onChange={(on) => setL({ [k]: on } as Partial<LayerState>)}
                      onWake={() => { switchDim('2d'); setL({ [k]: true } as Partial<LayerState>); toast(`Switched to the 2D plan: ${label} are drawn in 2D only`); }}>{label}</WakeLabel>;
                  })}
                  <WakeLabel off={dim === '3d' || !model} why={dim === '3d' ? ' (2D only)' : ' (after the simulation)'} title={dim === '3d' ? 'shown in 2D only: click to switch to 2D' : !model ? READY_RUNSET : 'ranked design findings as pins on the plan'} checked={showPins} onChange={setShowPins}
                    onWake={dim === '3d' && model ? () => { switchDim('2d'); setShowPins(true); toast('Switched to the 2D plan: finding pins are drawn in 2D only'); } : undefined}>finding pins</WakeLabel>
                </div>
              </div></details>
            )}
            {/* Tier strip (owner decision 2026-10-20): where the numbers come from and how far the simulation is. */}
            {model && set && view !== 'replay' && view !== 'gaze' && view !== 'whatif' && <TierStrip set={set} tier={tier} text={tierText} />}
            {q !== null && publicStudyScenario ? <p className="caption">Public study: office and household recommendations are unavailable. Use Replay and Flow for recorded customer/staff evidence.</p> : q !== null ? <AnswerShows answer={answer} confidence={answerConf} dim3d={dim === '3d'} caption={`${caption}${seeking ? ' · seeking…' : ''}`} tierNote={tierNote} pending={geoOnly && behaviourQ ? `Q${q} ${QUESTIONS[q].title.toLowerCase()} needs the simulated day — ${waiting}.` : undefined} />
              : <p className="caption">{caption}{seeking && <span className="muted"> · seeking…</span>}</p>}
            {(view==='replay'||view==='flow')&&<PublicStudyEvidence session={session}/>}
            <div className="planwrap">
            {geoOnly && behaviourQ && <div className="planhint static waitingsim" role="status">{q === 2 ? 'Queues and crowds' : 'Encounters'}: {waiting}. Walk to core, egress and amenity walks are on tabs 1 and 3 already.</div>}
            {view === 'flow' && flowCtl && dim === '2d' && <FlowClock c={flowCtl} start_s={start_s} />}
            {/* The focus chip on every tab whenever the 2D view is not at fit (R4-FIX1b). */}
            {dim === '2d' && view !== 'gaze' && view !== 'whatif' && (!atFit || (spotLabel && view === 'flow')) && <div className="focuschip" role="status">{chipText} · <button className="ghost inline" onClick={wholePlan}>Esc = whole plan</button></div>}
            {view === 'whatif' && whatIf && dim !== '3d' ? <WhatIfMain ctl={whatIf} levels={oneFloorLevels} height={560} />
            : view === 'gaze' && gazeRun ? <GazeMain run={gazeRun} out={gazeOut} plan={plan} levels={levels} dim={dim} session={session} height={620} onCompute={computeGaze} estimate={gazeEst} />
            : dim === '3d' ? (
              <Suspense fallback={<p className="muted pad">loading 3D view…</p>}>
                <View3D key={view === 'whatif' && variantSession ? `${session.client.runId}-${whatIf?.ev.hash}` : session.client.runId} session={view === 'whatif' && variantSession ? variantSession : session} levels={levels} layers={effLayers} design={overlay} vga={vga} version={vga.size} focus={focus} height={620} onLegend={setLegend} flow={flowCtl ?? undefined} flowOn={view === 'flow'}
                  tabKey={String(view)} cutaway={view !== 'replay'}
                  overlay={view === 'flow' && flowCtl ? <FlowClock c={flowCtl} start_s={start_s} /> : undefined} />
              </Suspense>
            ) : <div className={`plans n${allGround?1:canvases.length}`}>
              {canvases.map(({ i, composite, plan: drawn, label }) => (
                <PlanView key={`${session.client.runId}-${i}`} session={session} level={i} compositeLevels={composite} plan={drawn} label={label} layers={effLayers} highlightRoom={hoverRoom} vga={vga} version={vga.size}
                  height={plan.levels.every(l=>l.kind==='ground'||l.grade)?620:canvases.length > 1 ? 380 : 620} onLegend={i === canvases[0].i ? setLegend : undefined} design={overlay} focus={focus} fitKey={fitKey} onPick={pickId}
                  onCore={(k) => setHiCore((h) => (h === k ? null : k))} onFit={() => { setFocusOn(null); setSpotLabel(null); }} onViewChange={setAtFit} title={titleFor(i)} peopleTicks={q !== null}
                  gutter={canvases.length === 1 &&((view === 'flow' && (flowCtl?.show.doors || flowCtl?.show.ribbons)) || q === 2) ? CALLOUT_GUTTER_PX : 0}
                  register={(lv, r) => { if (r) renderers.current.set(lv, r); else renderers.current.delete(lv); }} flow={flowCtl ?? undefined} flowOn={view === 'flow'} />
              ))}
            </div>}
            {needCard && (set || session) && (
              <details className="runcard-corner" open>
                <summary>Simulating · {Math.round(100 * (set?.state.progress ?? 0))} %</summary>
                {set && <RunProgress jobId="review" title={`Simulating ${set.seeds.length} day${set.seeds.length > 1 ? 's' : ''} of ${fmt((duration || set.duration) / 3600, 0)} h${set.seeds.length > 1 ? ' in parallel' : ''}`} sets={[set]}
                  extra={[{ label: `replay day (Replay, time-lapse)`, done, progress: duration ? (st?.t_s ?? 0) / duration : 0 }]} />}
              </details>
            )}
            {view === 'replay' && layers.field === 'dwell' && legend.scale?.faint && <div className="planhint static">values too small to see at this scale: try density</div>}
            </div>
            {/* The purpose key and the heat ramp live in the legend strip under the plan, not on the canvas (R3-FIX4c). */}
            {q !== null && model && !(geoOnly && behaviourQ) && <DesignLegend model={model} q={q} amenityTag={tag} encKinds={encKinds} encMax={legend.encMax} clusterHint={legend.clusterHint} onFanOut={legend.clusterKey ? fanOut : undefined} waiting={geoOnly ? waiting : undefined}
              relBins={relBins} setRelBins={setRelBins} hiCore={hiCore} setHiCore={setHiCore} showWc={showWc} setShowWc={setShowWc} dim3d={dim === '3d'}
              people={showPeople ? `people at ${Number.isFinite(t) ? hhmm(start_s + t) : '--:--'} (replay day), drawn as small dark ticks` : undefined} />}
            {view === 'flow' && flowCtl && <FlowLegend c={flowCtl} start_s={start_s} dim3d={dim === '3d'} />}
            {view === 'replay' && <LegendBar legend={legend} layers={layers} vgaBusy={vgaBusy} start_s={start_s} seed={cfg?.run.seed} pins={showPins && dim === '2d'} trailSpan={trailSpan} />}
            {dim === '3d' ? <p className="sub navhint">{view === 'gaze' ? 'First person: pick a person from the list or click one in the plan inset; the Replay clock below sets the moment' : '3D: orbit / pan / zoom; click in 2D for numbers'}</p>
              : <p className="sub navhint">plan: drag = pan · Ctrl + wheel = zoom · double-click, Esc or <button className="ghost inline" onClick={wholePlan}>Fit plan</button> = fit · click a pin, door, circle or room for details</p>}
            {(view === 'replay' || (q !== null && showPeople) || (view === 'gaze' && dim === '3d')) && <Timeline replay={session.replay} duration_s={duration} start_s={start_s} snapshots={session.snapshots.map((s) => s.t_s)} disabled={!done} />}
          </div>
          <div className="right" ref={rail}>
            {view === 'replay' && <PixelGuide context="replay" onNavigate={navigate} />}
            {sel && q !== null && <div className="sticky-sel" ref={sticky}><button className="ghost back" onClick={wholePlan} title="fit the whole plan (Esc)">← whole plan</button><ol><FindingCard f={sel} selected={selected} onSelect={pick} byQuestion total={findings.length} model={model ?? undefined} /></ol></div>}
            {view === 'flow' && flowCtl && cfg && <FlowShows c={flowCtl} plan={plan} cfg={cfg} onShow={showSpot} start_s={start_s} />}
            {view === 'replay' && <ReplayShows session={session} start_s={start_s} />}
            {view === 'gaze' && gazeRun && <GazeRail run={gazeRun} out={gazeOut} plan={plan} levels={levels} runSetSeeds={set?.seeds ?? []} />}
            {view === 'whatif' && whatIf && <WhatIfRail ctl={whatIf} runSetSeeds={set?.seeds ?? []} onComputeBase={computeGaze} estimate={gazeEst}
              baseSet={set?.seeds.length ? { seeds: set.seeds, quick_seed: set.seeds[0] } : null} onDiagnosis={() => goTab('diagnosis')} baseRecords={set?.model?.records ?? []} />}
            {model && !publicStudyScenario && <FindingsPanel model={model} findings={findings} selected={selected} onSelect={pick} q={q} collapsed={q === null} tier={tier} waiting={waiting} heading={activePlace === 'maps' ? 'What this map shows' : undefined} />}
            {model && q !== null && <QuestionPanel model={model} q={q} tier={tier} waiting={waiting} />}
            {!model && <p className="muted pad">{set?.state.phase === 'error' ? `Run set error: ${set.state.message}` : `The plan-geometry answers (walk to core, egress, amenity walks) appear in a few seconds; ${set?.quickLook ? 'the 1-day quick look and then' : ''} the ${set?.seeds.length ?? nSeeds} simulated days follow.`}</p>}
            <details className="drawer" ref={drawer} onToggle={(e) => {
              const open = (e.target as HTMLDetailsElement).open;
              // A user toggle remembers its tab (R3-FIX2d); a programmatic open (finding pick) does not scroll to the top.
              if (drawerProgrammatic.current) { drawerProgrammatic.current = false; return; }
              drawerUserTab.current = open ? view : null;
              if (open) scrollRailTo(drawer.current);
            }}>
              <summary>Evidence drawer — detailed charts{done ? ' (the replay day unless marked)' : ''}</summary>
              {done && rec && derived ? (
                <>
                  <section id="ev-general"><h4>Headline numbers</h4><MetricTiles record={rec} summary={set?.summary} end={cfg ? clock(cfg, duration) : undefined} /><ActivityChart series={session.series} start_s={start_s} playhead={t} onSeek={seek} /></section>
                  <section id="ev-core"><h4>Q1 · core & vertical — walk to the nearest core per desk</h4>
                    {model && <div className="table-wrap"><table><thead><tr><th>desk</th><th>room</th><th>stair</th><th>lift</th><th>nearest core</th></tr></thead><tbody>
                      {[...model.static.core.rows].sort((a, b) => (b.core?.s ?? 0) - (a.core?.s ?? 0)).map((r) => <tr key={r.anchor} {...rowLink(r.level, r.point, deskLabel(model.plan, r.anchor))} title={r.anchor}><td>{deskLabel(model.plan, r.anchor)}</td><td>{roomName(model.plan, r.room)}</td><td>{r.stair ? `${fmt(r.stair.s, 1)} s · ${fmt(r.stair.m, 1)} m` : '—'}</td><td>{r.lift ? `${fmt(r.lift.s, 1)} s · ${fmt(r.lift.m, 1)} m` : '—'}</td><td>{r.core ? `${verticalName(model.plan, r.core.ref, r.level)}${r.crosses_plate ? ' (crosses plate)' : ''}` : '—'}</td></tr>)}
                    </tbody></table></div>}
                  </section>
                  <section id="ev-circulation"><h4>Q2 · circulation</h4>
                    {model?.metrics.queue_delay_worst_run_ps && <p className="sub">Time lost at the worst element in each run (varies by seed, so not one element): {formatMeanCI(model.metrics.queue_delay_worst_run_ps, 'person-seconds')} {perRunText}. The Q2 Answer, table and pin Q2-1 use the one element with the highest mean instead.</p>}
                    <LineChart title="Queue length" subtitle="most people waiting at once at each door, stair, lift stop or service point, per 5 min" fileName="queues" unit="waiting" step
                      times={derived.queues.times} series={topSeries(derived.queues.series)} start_s={start_s} playhead={t} onSeek={seek} empty="nobody queued in this run" />
                    <LineChart title="Door use" subtitle="crossings per 30 min per door (both directions)" fileName="door-crossings" unit="crossings"
                      times={derived.doors.times} series={topSeries(derived.doors.series)} start_s={start_s} playhead={t} onSeek={seek} />
                  </section>
                  <section id="ev-amenity"><h4>Q3 · amenity & programme</h4>
                    <SpaceChart record={rec} plan={plan} onHover={setHoverRoom} />
                    <DwellChart stats={derived.dwell} />
                  </section>
                  <section id="ev-collab"><h4>Q4 · collaboration</h4>
                    <EncounterChart times={derived.enc.times} counts={derived.enc.counts} start_s={start_s} onSeek={seek} />
                    <ObserverChart snapshots={session.snapshots} start_s={start_s} t1_s={duration} onSeek={seek} />
                  </section>
                  {rec.warnings.length > 0 && <details className="warnings"><summary>{warningsLine(rec.warnings)} · details</summary><ul>{rec.warnings.slice(0, 200).map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
                </>
              ) : <p className="muted pad">Charts appear when the replay run is done ({st?.message}).</p>}
            </details>
          </div>
        </main>
      )}
      </>}
      </>}
      </div></div>
      <Toasts />
    </div>
  );
}

function LegendBar({ legend, layers, vgaBusy, start_s, seed, pins, trailSpan }: { legend: Legend; layers: LayerState; vgaBusy: boolean; start_s: number; seed?: number; pins: boolean; trailSpan: number }) {
  const ramp = (r: string[]) => `linear-gradient(90deg, ${r.join(',')})`;
  const win = legend.window && layers.window === 'hour' ? ` · ${hhmm(start_s + legend.window[0])}–${hhmm(start_s + legend.window[1])}` : layers.window === 'run' ? ' · whole run' : '';
  const sc = legend.scale;
  return (
    <div className="legendbar">
      {layers.actors && <span className="lg">{STATE_GROUPS.map((g) => <span key={g.name}><i className="dot" style={{ background: g.colour }} />{g.name}</span>)}{layers.field !== 'none' && <span className="muted">(people faded over the field)</span>}</span>}
      {(layers.field === 'dwell' || layers.field === 'density' || layers.field === 'flow') && sc && (
        <span className="lg"><span>0</span><i className="ramp" style={{ background: ramp(sc.ramp) }} /><span>≥ {fmt(sc.max)} {sc.unit}{win} · replay day</span>
          {sc.hot && <b>hottest: {fmt(sc.hot.value, sc.hot.value < 0.1 ? 3 : 1)} {layers.field === 'dwell' ? 'h/m²' : sc.unit} in {sc.hot.where}</b>}
          <span className="muted">{layers.field === 'dwell' ? 'read: darker = people spend more time there' : layers.field === 'density' ? 'read: darker = more crowded on average' : 'read: darker = more people walk through'}</span></span>
      )}
      {layers.field === 'flow' && !sc && <span className="lg muted">no flow data yet</span>}
      {layers.field === 'los' && <span className="lg">how crowded now (A = free … F = jammed){Object.keys(LOS_COLOUR).map((k) => <span key={k}><i className="sw" style={{ background: LOS_COLOUR[k] }} />{k}{legend.los?.[k] ? ` (${legend.los[k]})` : ''}</span>)}<span className="muted">read: A = free walking … F = jammed; only where someone stands</span></span>}
      {layers.field === 'vga' && (vgaBusy ? <span className="lg muted">computing how visible each spot is…</span> : legend.vga && Number.isFinite(legend.vga.min) && (
        <span className="lg"><span>less visible</span><i className="ramp" style={{ background: ramp(RAMPS.visibility) }} /><span>more of the floor visible from here</span></span>
      ))}
      {layers.trails && <span className="lg">trails (last {durText(trailSpan)}){PURPOSE_KEYS.map((p) => <span key={p.p}><i className="dot" style={{ background: p.colour }} />{p.label}</span>)}<span className="muted">each coloured line is one person's last {durText(trailSpan)} of walking, coloured by where they are going</span></span>}
      {(layers.encounters || layers.livePairs) && <span className="lg">encounters{['planned', 'chance', 'copresence'].map((k) => <span key={k}><i className="encl" style={{ borderTopStyle: ENCOUNTER_STYLE[k].dash.length ? (k === 'copresence' ? 'dotted' : 'dashed') : 'solid', borderTopColor: ENCOUNTER_STYLE[k].ink, borderTopWidth: Math.max(1, Math.round(ENCOUNTER_STYLE[k].width)) }} />{k === 'copresence' ? 'sitting near each other' : k}</span>)}<span className="muted">rings = where they started, lines = pairs now</span></span>}
      {pins && legend.clusterHint && <span className="lg muted">{legend.clusterHint}</span>}
      {layers.doorCounts && <span className="lg muted">numbers on doors: door totals, {layers.window === 'hour' ? 'the hour at the playhead' : 'whole run'} (both directions)</span>}
      {layers.field !== 'none' && (
        <details className="how"><summary>how computed</summary>
          <p>{sc?.note ?? ''}{layers.field === 'los' ? 'Fruin walkway bands of the run config, from the space per person in the 3 × 3 m block around each standing person, live at the playhead.' : ''}{layers.field === 'vga' && legend.vga ? `VGA integration [HH] ${fmt(legend.vga.min)}–${fmt(legend.vga.max)} on a 1 m grid (plausibility only).` : ''}</p>
        </details>
      )}
    </div>
  );
}


/**
 * Tier strip above the plan (owner decision 2026-10-20): which tier the numbers on screen are — plan geometry, quick look
 * (1 simulated day, no ± yet) or the N-day set (mean ± 95 % CI) — and, while the simulation runs, how far the next tier
 * is. Time left: the quick-look seed from its own progress; the rest of the set from the remaining seeds' progress since
 * they started (with the 'alone' schedule they start when the quick-look seed is done).
 */
function TierStrip({ set, tier, text }: { set: SeedSet; tier: Tier; text: string }) {
  const [, tick] = useState(0);
  const running = set.state.phase === 'running' || set.state.phase === 'analysing';
  useEffect(() => { if (!running) return; const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, [running]);
  const n = set.seeds.length, now = Date.now();
  const left = (eta: number) => (Number.isFinite(eta) ? ` · about ${eta < 1 ? '< 1' : Math.round(eta)} min left` : ' · estimating time left…');
  let next = '', prog = 0;
  if (running && set.quickLook && !set.quick) {
    prog = set.quickProgress();
    next = `simulating the quick look (1 day): ${Math.round(100 * prog)} %${left(etaMin(now - set.startedAt, prog))} · then ${n - 1} more days`;
  } else if (running) {
    const rest = set.quickLook ? set.seeds.slice(1) : set.seeds;
    prog = rest.reduce((s, x) => s + (set.seedProgress.get(x) ?? 0), 0) / Math.max(1, rest.length);
    const from = set.quickLook && SeedSet.schedule === 'alone' && set.timings.quick_seed_s !== undefined ? set.startedAt + 1000 * set.timings.quick_seed_s : set.startedAt;
    next = set.state.phase === 'analysing' ? `${n} simulated days: design analysis…` : `${n} simulated days running in the background: ${Math.round(100 * prog)} %${left(etaMin(now - from, 0.97 * prog))}`;
  }
  return (
    <div className={`tierstrip t-${tier}`} role="status" aria-live="polite" data-tier={tier}>
      <b>{text}</b>
      {next && <span className="muted">{next}</span>}
      {running && <progress max={100} value={Math.round(100 * (set.state.phase === 'analysing' ? 1 : prog))} aria-label="progress of the next tier" />}
      {tier === 'full' && set.restored && <span className="muted">restored from cache</span>}
      {set.state.phase === 'error' && <span className="flag">simulation error: {set.state.message}</span>}
    </div>
  );
}

/** "lift bank", "Coffee Bar": a short name of a finding for the toast (R3-FIX2a). */
function shortOf(f: Finding): string {
  const t = f.text.split(/[,.;:(]/)[0].trim();
  return t.length > 36 ? `${t.slice(0, 34)}…` : t;
}
