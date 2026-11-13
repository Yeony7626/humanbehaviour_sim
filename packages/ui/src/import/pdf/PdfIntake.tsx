import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { pointInPolygon, polygonEdges, distPointSeg, type ProgrammeTag } from '@behavior-sim/sim-core';
import {roomUseSelection,type ServiceUse} from './serviceUses';
import {suggestFloorAccess} from './accessSuggestions';
import { importPlanText } from '../importPlan';
import type { OpenedPlan } from '../OpenPlan';
import type { LoadedPdf, TextBox, PdfRegion } from './pdfDocument';
import { buildPdfPlan, type DraftRoom, type DraftOpening, type DraftAccess, type DraftFurniture, type Point } from './pdfDraft';
import { mergeRooms, moveSharedVertex, splitRoom } from './editRooms';
import { RoomCorrections, RoomUseOptions, applyUseToUnspecifiedRooms, confirmAssignedRoomUses, isUnspecifiedRoomUse, roomUseLabel, type ReviewRoom } from './RoomCorrections';
import type { DetectionResult } from './detectRooms';
import { analyseDrawing } from './analysisWorker';
import { assignRoomLabels, type RoomLabelSuggestion } from './roomLabels';
import type { PlanRegion } from './sheetRegions';
import type { PdfLayer } from './pdfLayers';
import { FurniturePanel } from './FurniturePanel';
import { reviewDetection } from './reviewDetection';
import { reviewFurniture } from './reviewFurniture';
import { reviewVectorRoomLabels, sharedDoorThresholds, type VectorPlanResult } from './vectorPlan';
import { interiorLabelPoint, makeReviewIssues, openingDescription, type ReviewIssue, type ReviewTarget } from './importReview';
import './pdf-intake.css';

type Tool = 'select' | 'split' | 'merge' | 'rectangle' | 'polygon' | 'door' | 'entrance' | 'stair' | 'elevator' | 'furniture-outline';
type Stage = 'page' | 'scale' | 'trace' | 'review';
type Inspector = 'rooms' | 'access' | 'furniture';
const labels: Record<Tool, string> = { select: 'Edit rooms', split: 'Split room', merge: 'Merge rooms', rectangle: 'Add rectangle', polygon: 'Add outline', door: 'Internal door', entrance: 'Street entrance', stair: 'Stair access', elevator: 'Lift access', 'furniture-outline': 'Add furniture outline' };
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const linePoints = (pts: Point[]) => pts.map(p => p.join(',')).join(' ');
const defaultFurnitureSources = (layers: PdfLayer[]) => layers.filter(layer => layer.visible && (layer.kind === 'furniture' || layer.kind === 'fixture' || /^objects?$/i.test(layer.name.trim()))).map(layer => layer.id);
type LabelledDetection = Omit<DetectionResult, 'rooms'> & { rooms: (DetectionResult['rooms'][number] & RoomLabelSuggestion)[] };

function RoomLabel({ points, name, preferred, markSize }: { points: Point[]; name: string; preferred?: Point; markSize: number }) {
  const point = interiorLabelPoint(points, preferred);
  return point && <text className="trace-label" data-room-label={name} style={{ fontSize: 12 * markSize }} x={point[0]} y={point[1]}>{name.slice(0, 28)}<title>{name}</title></text>;
}

/** Snap to existing vertices/edges so neighbouring rooms share actual geometry. */
export function snapPdfPoint(point: Point, rooms: DraftRoom[], radius: number): Point {
  let result = point, best = radius;
  for (const room of rooms) for (const p of room.points) { const d = distance(point, p); if (d < best) { best = d; result = [...p]; } }
  if (result !== point) return result;
  for (const room of rooms) for (let i = 0; i < room.points.length; i++) {
    const a = room.points[i], b = room.points[(i + 1) % room.points.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], dd = dx * dx + dy * dy;
    if (!dd) continue;
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / dd));
    const p: Point = [a[0] + t * dx, a[1] + t * dy], d = distance(point, p);
    if (d < best) { best = d; result = p; }
  }
  return result;
}

export function PdfIntake({ onOpen, onCancel }: { onOpen: (plan: OpenedPlan) => void | Promise<void>; onCancel: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null), request = useRef(0), id = useRef(0);
  const errorPanel = useRef<HTMLElement>(null);
  const areaController = useRef<AbortController | null>(null), cropClaimed = useRef(false);
  const detector = useRef<AbortController | null>(null), detectionRun = useRef(0), ocrController = useRef<AbortController | null>(null);
  const [suggestions, setSuggestions] = useState<LabelledDetection | null>(null), [gap, setGap] = useState(1.2);
  const [vectorEvidence, setVectorEvidence] = useState<VectorPlanResult | null>(null), [detectionMethod, setDetectionMethod] = useState<'vector' | 'image' | null>(null);
  const [unresolvedEnclosures, setUnresolvedEnclosures] = useState<DetectionResult['rooms']>([]);
  const [suggestedDoorIds, setSuggestedDoorIds] = useState<string[]>([]);
  const [textBoxes, setTextBoxes] = useState<TextBox[]>([]), [regions, setRegions] = useState<PlanRegion[]>([]);
  const [crop, setCrop] = useState<PdfRegion | null>(null), [choosingCrop, setChoosingCrop] = useState(false), [cropPoints, setCropPoints] = useState<Point[]>([]);
  const [findingAreas, setFindingAreas] = useState(false), [wholeSheet, setWholeSheet] = useState(true);
  const [inspector, setInspector] = useState<Inspector>('rooms');
  const [showPdf, setShowPdf] = useState(true), [showRooms, setShowRooms] = useState(true), [showFurniture, setShowFurniture] = useState(true), [showAccess, setShowAccess] = useState(true), [showWalls, setShowWalls] = useState(true);
  const [readingLabels, setReadingLabels] = useState(false);
  const [layers, setLayers] = useState<PdfLayer[]>([]), [furnitureSources, setFurnitureSources] = useState<string[]>([]);
  const [furniture, setFurniture] = useState<DraftFurniture[]>([]), [selectedFurniture, setSelectedFurniture] = useState<string | null>(null);
  const [furnitureHistory, setFurnitureHistory] = useState<DraftFurniture[][]>([]), [furnitureNotes, setFurnitureNotes] = useState<string[]>([]);
  const furnitureDrag = useRef<{ id: string; vertex: number; before: DraftFurniture[] } | null>(null);
  const furniturePixelSize = useRef(1);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null), [history, setHistory] = useState<ReviewRoom[][]>([]);
  const [selectedOpening, setSelectedOpening] = useState<string | null>(null), [selectedAccess, setSelectedAccess] = useState<string | null>(null);
  const drag = useRef<{ room: string; vertex: number; before: ReviewRoom[] } | null>(null);
  const [sheetWidth, setSheetWidth] = useState(900), sheet = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLElement>(null);
  const [pdf, setPdf] = useState<LoadedPdf | null>(null), [filename, setFilename] = useState('');
  const [page, setPage] = useState(1), [stage, setStage] = useState<Stage>('page');
  const [image, setImage] = useState<{ src: string; width: number; height: number } | null>(null);
  const [busy, setBusy] = useState(''), [errors, setErrors] = useState<string[]>([]);
  const [validationIssues, setValidationIssues] = useState<ReviewIssue[]>([]);
  const [scalePoints, setScalePoints] = useState<Point[]>([]), [known, setKnown] = useState('10'), [unit, setUnit] = useState('m');
  const [metresPerPixel, setMetresPerPixel] = useState(0), [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<Tool>('rectangle'), [pending, setPending] = useState<Point[]>([]);
  const [rooms, setRooms] = useState<ReviewRoom[]>([]), [openings, setOpenings] = useState<DraftOpening[]>([]), [access, setAccess] = useState<DraftAccess[]>([]);
  const [roomName, setRoomName] = useState(''), [tag, setTag] = useState<ProgrammeTag>('open-plan'), [bedrooms, setBedrooms] = useState(1);
  const [serviceUse,setServiceUse]=useState<ServiceUse|undefined>();
  const [floor, setFloor] = useState<'' | 'ground' | 'upper'>('');
  const [stairWidth, setStairWidth] = useState(1.2), [rise, setRise] = useState(3.6), [carCapacity, setCarCapacity] = useState(8);
  const [cursor, setCursor] = useState<Point>([50, 50]), [keyboard, setKeyboard] = useState(false);
  const [accessCursor, setAccessCursor] = useState<Point | null>(null);
  const [prepared, setPrepared] = useState<OpenedPlan | null>(null), [confirmed, setConfirmed] = useState(false);
  const selected = rooms.find(room => room.id === selectedRoom);
  const unassigned = rooms.filter(room => room.suggested && !room.programmeReviewed).length;
  const unspecified = rooms.filter(isUnspecifiedRoomUse).length;
  const assignedSuggestions = unassigned - unspecified;
  const unreviewedDoors = openings.filter(opening => suggestedDoorIds.includes(opening.id));
  const hasEntry = floor === 'ground' ? openings.some(opening => opening.kind === 'entrance') : floor === 'upper' && access.length > 0;
  const visible = image ? stage !== 'page' && !(stage === 'scale' && wholeSheet) && crop ? crop : { x: 0, y: 0, width: image.width, height: image.height } : null;
  const markSize = visible ? visible.width / sheetWidth : 2;
  const accessProposals = useMemo(() => suggestFloorAccess(rooms, textBoxes), [rooms, textBoxes]);
  const showAccessProposals = floor !== 'ground' && !access.length && !!accessProposals.length;
  const placingAccess = stage === 'trace' && !busy && !suggestions && (tool === 'stair' || tool === 'elevator');
  const previewAccess = placingAccess ? (keyboard ? cursor : accessCursor) : null;
  const arrivalRoom = (point: Point) => {
    const containing = rooms.filter(room => pointInPolygon(point, room.points));
    return containing.length === 1 && !rooms.some(room => polygonEdges(room.points).some(edge => distPointSeg(point, edge) * metresPerPixel <= .01)) ? containing[0] : undefined;
  };
  useEffect(() => {
    if (!placingAccess) return;
    setAccessCursor(null);
    sheet.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    sheet.current?.querySelector('svg')?.focus({ preventScroll: true });
  }, [placingAccess, tool]);
  useEffect(() => {
    if (!sheet.current) return;
    const observer = new ResizeObserver(entries => setSheetWidth(entries[0].contentRect.width || 900));
    observer.observe(sheet.current); return () => observer.disconnect();
  }, [image]);
  useEffect(() => () => { detector.current?.abort(); ocrController.current?.abort(); areaController.current?.abort(); detectionRun.current++; }, []);
  useEffect(() => { if (errors.length || validationIssues.length) errorPanel.current?.scrollIntoView({ block: 'nearest' }); }, [errors, validationIssues]);
  useEffect(() => {
    const selectedId = selectedFurniture ?? selectedRoom ?? selectedOpening ?? selectedAccess;
    if (!selectedId) return;
    const element = [...(sheet.current?.querySelectorAll<SVGElement>('[data-review-target]') ?? [])].find(node => node.dataset.reviewTarget === selectedId);
    element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedRoom, selectedFurniture, selectedOpening, selectedAccess]);
  useEffect(() => { document.title = 'Open your plan · behavior-sim'; }, []);
  useEffect(() => {
    if (inspector !== 'rooms' || !controls.current) return;
    controls.current.scrollTop = 0;
    if (selectedRoom && window.matchMedia?.('(max-width: 700px)').matches) {
      controls.current.querySelector('.room-use-review > label')?.scrollIntoView({block:'start'});
    }
  }, [selectedRoom, inspector]);
  useEffect(() => () => { request.current++; }, []);
  useEffect(() => () => { void pdf?.dispose(); }, [pdf]);
  useEffect(() => {
    if (!pdf) return;
    let cancelled = false; const controller = new AbortController(); areaController.current = controller; cropClaimed.current = false;
    setBusy('Opening the drawing…'); setImage(null); setErrors([]);
    void (async () => {
      const result = await pdf.renderPage(page);
      if (cancelled) return;
      setImage({ src: result.canvas.toDataURL('image/png'), width: result.width, height: result.height });
      setCursor([result.width / 2, result.height / 2]);
      const full = { x: 0, y: 0, width: result.width, height: result.height }; setCrop(full);
      setBusy(''); setFindingAreas(true);
      const texts = await pdf.getText(page, result.width).catch(() => []);
      if (cancelled) return;
      setTextBoxes(texts);
      const pageLayers = await pdf.getLayers(page).catch(() => []);
      if (cancelled) return;
      setLayers(pageLayers);
      setFurnitureSources(defaultFurnitureSources(pageLayers));
      try {
        if (controller.signal.aborted) return;
        const analysis = await pdf.renderPage(page, 1200, true);
        if (cancelled || controller.signal.aborted) return;
        const pixels = analysis.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, analysis.canvas.width, analysis.canvas.height);
        const ratio = result.width / analysis.width;
        const found = await analyseDrawing({ kind: 'regions', image: { width: pixels.width, height: pixels.height, data: pixels.data }, texts: texts.map(box => ({ ...box, x: box.x / ratio, y: box.y / ratio, width: box.width / ratio, height: box.height / ratio })) }, controller.signal);
        if (cancelled || controller.signal.aborted) return;
        const areas = found.regions.map(region => ({ ...region, x: region.x * ratio, y: region.y * ratio, width: Math.min(region.width * ratio, result.width - region.x * ratio), height: Math.min(region.height * ratio, result.height - region.y * ratio) }));
        setRegions(areas); if (!cropClaimed.current) setCrop(areas[0] ?? full);
      } catch (error) { if (cancelled || (error instanceof Error && error.name === 'AbortError')) return; setRegions([]); }
    })().catch(error => { if (!cancelled && error?.name !== 'AbortError') { setBusy(''); setErrors([error instanceof Error ? error.message : 'This page could not be opened. Try another PDF.']); } })
      .finally(() => { if (!cancelled) setFindingAreas(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [pdf, page]);

  const openFile = async (file?: File) => {
    if (!file) return;
    resetFurniture(); setLayers([]); setFurnitureSources([]);
    detector.current?.abort(); ocrController.current?.abort(); detectionRun.current++; setSuggestions(null); setHistory([]); setSelectedRoom(null); setRegions([]); setTextBoxes([]); setCrop(null); setChoosingCrop(false); setCropPoints([]);
    setVectorEvidence(null); setUnresolvedEnclosures([]); setDetectionMethod(null); setSuggestedDoorIds([]);
    const token = ++request.current;
    setErrors([]); setValidationIssues([]); setBusy('Opening your plan…');
    try {
      if (/\.json$/i.test(file.name)) {
        if (file.size > 50 * 1024 * 1024) throw new Error('Choose a plan file smaller than 50 MB.');
        const imported = importPlanText(await file.text());
        if (token !== request.current) return;
        if (!imported.ok) { setErrors(imported.errors.map(e => `${e.path ? `${e.path}: ` : ''}${e.message}`)); return; }
        await onOpen({ plan: imported.plan, rawPlan: imported.rawPlan, hash: imported.hash, file: file.name, warnings: imported.warnings }); return;
      }
      const { loadPdf } = await import('./pdfDocument');
      const doc = await loadPdf(file);
      if (token !== request.current) { void doc.dispose(); return; }
      setFilename(file.name); setPdf(doc); setPage(1); setStage('page'); setZoom(1);
      setFloor(''); setInspector('rooms'); setShowPdf(true); setWholeSheet(true);
      setRooms([]); setOpenings([]); setAccess([]); setScalePoints([]); setMetresPerPixel(0); setPending([]); setPrepared(null); setConfirmed(false);
    } catch (error) { if (token === request.current) setErrors([error instanceof Error ? error.message : 'The file could not be opened. Please try again.']); }
    finally { if (token === request.current) setBusy(''); }
  };
  const changeRooms = (next: ReviewRoom[]) => {
    setHistory(prev => [...prev.slice(-19), rooms]); setRooms(next); setPrepared(null); setErrors([]);
  };
  const undoRooms = () => {
    const previous = history.at(-1); if (!previous) return;
    setRooms(previous); setHistory(prev => prev.slice(0, -1)); setSelectedRoom(null); setPending([]); setErrors([]);
  };
  const changeFurniture = (next: DraftFurniture[]) => {
    setFurnitureHistory(prev => [...prev.slice(-19), furniture]); setFurniture(next); setPrepared(null); setErrors([]);
  };
  const resetFurniture = () => { setFurniture([]); setSelectedFurniture(null); setFurnitureHistory([]); setFurnitureNotes([]); };
  const readFurniture = async (scale = metresPerPixel, controller?: AbortController, run = detectionRun.current, sources = furnitureSources): Promise<DraftFurniture[]> => {
    if (!pdf || !image || !crop || !sources.length) return [];
    const signal = controller?.signal ?? new AbortController().signal;
    const raster = await pdf.renderFurnitureRegion(page, crop, image.width, 1800, sources);
    if (run !== detectionRun.current) return [];
    const pixels = raster.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, raster.canvas.width, raster.canvas.height);
    const ratio = crop.width / raster.width;
    furniturePixelSize.current = ratio * Math.max(1, Math.max(raster.width, raster.height) / 1800);
    const found = await analyseDrawing({ kind: 'furniture', image: pixels, options: { metresPerPixel: scale * ratio } }, signal);
    if (run !== detectionRun.current) return [];
    const items: DraftFurniture[] = found.items.map((item, index) => ({ id: `furniture-${++id.current}`, name: `Object ${index + 1}`, category: 'furniture', height_m: .75, points: item.points.map(([x, y]) => [crop.x + x * ratio, crop.y + y * ratio]) }));
    setFurniture(items); setFurnitureNotes(found.notes); setFurnitureHistory([]); setSelectedFurniture(null);
    return items;
  };
  const reviewFreshFurniture = (items: DraftFurniture[], outlines: { points: Point[] }[], evidence: VectorPlanResult, scale: number) => {
    const reviewed = reviewFurniture(items, outlines, [...evidence.walls, ...evidence.doors], { metresPerPixel: scale, analysisPixelSize: furniturePixelSize.current });
    if (reviewed.withheld.length || reviewed.adjusted.length) {
      setFurniture(reviewed.items); setFurnitureHistory([items]);
      setFurnitureNotes(previous => [...previous, ...reviewed.notes, 'Undo furniture changes restores the original suggestions.']);
    }
    return reviewed.items;
  };
  const findFurniture = async () => {
    detector.current?.abort(); ocrController.current?.abort(); const run = ++detectionRun.current;
    const controller = new AbortController(); detector.current = controller;
    setBusy('Reading furniture footprints…'); setErrors([]);
    try {
      const items = await readFurniture(metresPerPixel, controller, run);
      if (run === detectionRun.current && vectorEvidence) reviewFreshFurniture(items, rooms.length ? rooms : suggestions?.rooms ?? [], vectorEvidence, metresPerPixel);
    }
    catch (error) { if (run === detectionRun.current && (error as Error).name !== 'AbortError') setErrors(['Furniture could not be read. Check the selected layers and try again.']); }
    finally { if (run === detectionRun.current) setBusy(''); }
  };
  const findRooms = async (scale = metresPerPixel) => {
    if (!pdf || !image || !crop || !(scale > 0)) return;
    const run = ++detectionRun.current;
    detector.current?.abort(); ocrController.current?.abort();
    const controller = new AbortController(); detector.current = controller;
    setSuggestions(null); setVectorEvidence(null); setUnresolvedEnclosures([]); setDetectionMethod(null); setBusy('Reading walls and openings…'); setErrors([]); setPending([]);
    try {
      const notes: string[] = [];
      let vector: VectorPlanResult | null = null;
      try {
        const paths = await pdf.getVectors(page, image.width);
        if (run !== detectionRun.current) return;
        notes.push(...paths.notes);
        if (paths.paths.length) {
          const candidate = await analyseDrawing({ kind: 'vector-plan', paths: paths.paths, options: { crop, metresPerPixel: scale } }, controller.signal);
          if (run !== detectionRun.current) return;
          if (candidate.walls.length >= 3 && candidate.rooms.length) vector = candidate;
          else notes.push('The drawing geometry did not provide complete room enclosures. Image-based suggestions need close review.');
        } else notes.push('No usable drawing geometry was found. Image-based suggestions need close review.');
      } catch (error) {
        if (controller.signal.aborted || (error as Error).name === 'AbortError') throw error;
        notes.push('Drawing geometry could not be read. Image-based suggestions need close review.');
      }
      setBusy(vector ? 'Reading furniture separately…' : 'Checking the drawing image…');
      // A user may continue as soon as the preview appears, before layer metadata finishes.
      const currentLayers = layers.length ? layers : await pdf.getLayers(page).catch(() => []);
      if (run !== detectionRun.current) return;
      const sources = layers.length ? furnitureSources : defaultFurnitureSources(currentLayers);
      if (!layers.length) { setLayers(currentLayers); setFurnitureSources(sources); }
      const freshFurniture = !furniture.length;
      let objects = freshFurniture ? await readFurniture(scale, controller, run, sources) : furniture;
      if (run !== detectionRun.current) return;
      let result: DetectionResult;
      if (vector) result = vector;
      else {
        const analysis = await pdf.renderAnalysisRegion(page, crop, image.width, 1200, sources);
        if (run !== detectionRun.current) return;
        const ctx = analysis.canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('The drawing could not be read. Use the manual drawing tools.');
        const pixels = ctx.getImageData(0, 0, analysis.canvas.width, analysis.canvas.height), ratio = crop.width / analysis.width;
        const raster = await analyseDrawing({ kind: 'rooms', image: { width: pixels.width, height: pixels.height, data: pixels.data }, options: { metresPerPixel: scale * ratio, doorGapM: gap, minimumRoomAreaM2: 2 } }, controller.signal);
        if (run !== detectionRun.current) return;
        const toPage = (point: Point): Point => [Math.min(image.width, crop.x + point[0] * ratio), Math.min(image.height, crop.y + point[1] * ratio)];
        result = { ...raster, rooms: raster.rooms.map(room => ({ ...room, points: room.points.map(toPage) })), walls: [] };
        if (analysis.analysisLayers?.used) notes.push('Excluded drawing layers: ' + analysis.analysisLayers.hidden.join(', ') + '. Mixed layers can still contain non-wall outlines.');
      }
      const currentText = textBoxes.length ? textBoxes : await pdf.getText(page, image.width).catch(() => []);
      if (run !== detectionRun.current) return;
      const reviewedVector = vector ? reviewVectorRoomLabels(result, currentText) : null;
      const detected = reviewedVector?.rooms ?? result.rooms;
      if (vector && freshFurniture) objects = reviewFreshFurniture(objects, detected, vector, scale);
      setUnresolvedEnclosures(reviewedVector?.unresolvedEnclosures ?? []);
      notes.push(...(reviewedVector?.notes ?? []));
      let readLabels = assignRoomLabels(detected, currentText);
      notes.push(...result.notes);
      if (objects.length) notes.push(objects.length + ' separate furniture/object footprints were read. Review these before running.');
      if (detected.length && readLabels.some(label => !label.name)) {
        setReadingLabels(true); setBusy('Reading room names from the drawing…');
        const ocr = new AbortController(); ocrController.current = ocr;
        const stopOcr = () => ocr.abort(); controller.signal.addEventListener('abort', stopOcr, { once: true });
        try {
          const raster = await pdf.renderRegion(page, crop, image.width, 2400, false);
          if (run !== detectionRun.current) return;
          const { recognizePlanText } = await import('./ocr');
          const boxes = await recognizePlanText(raster.canvas, { signal: ocr.signal, onProgress: progress => { if (run === detectionRun.current) setBusy('Reading room names · ' + Math.round(progress * 100) + '%'); } });
          if (run !== detectionRun.current) return;
          const ocrRatio = crop.width / raster.width;
          const positioned = boxes.map(box => ({ ...box, x: crop.x + box.x * ocrRatio, y: crop.y + box.y * ocrRatio, width: box.width * ocrRatio, height: box.height * ocrRatio }));
          setTextBoxes([...currentText, ...positioned]);
          readLabels = assignRoomLabels(detected, [...currentText, ...positioned]);
        } catch (error) {
          notes.push(error instanceof Error && error.name === 'AbortError' ? 'Reading labels was skipped. You can enter room names yourself.' : 'Some room labels could not be read. Review the names or enter them yourself.');
        } finally { controller.signal.removeEventListener('abort', stopOcr); if (run === detectionRun.current) setReadingLabels(false); }
      }
      if (run !== detectionRun.current) return;
      const labelled = detected.map((room, index) => ({ ...room, ...readLabels[index] }));
      const screened = vector ? { rooms: labelled, notes: [] } : reviewDetection(labelled, objects, currentText, scale, currentLayers.length > 0);
      setVectorEvidence(vector); setDetectionMethod(vector ? 'vector' : 'image');
      setSuggestions({ ...result, notes: [...screened.notes, ...notes], rooms: screened.rooms });
    } catch (error) { if (run === detectionRun.current && !(error instanceof Error && error.name === 'AbortError')) setErrors([error instanceof Error ? error.message : 'Detection could not finish. Add rooms manually.']); }
    finally { if (run === detectionRun.current) { setBusy(''); setReadingLabels(false); } }
  };
  const acceptSuggestions = () => {
    if (!suggestions?.rooms.length) return;
    const next: ReviewRoom[] = suggestions.rooms.map((room, i) => ({ id: `room-${++id.current}`, name: room.name ?? `Room ${i + 1}`, tag: room.tag ?? 'other', serviceUse:room.serviceUse, points: room.points, suggested: true, programmeReviewed: false, labelSource: room.source, programmeSuggested: !!room.tag,
      ...(room.label ? { labelPoint: [room.label.x + room.label.width / 2, room.label.y + room.label.height / 2] as Point } : {}) }));
    const inferred: DraftOpening[] = vectorEvidence ? sharedDoorThresholds(vectorEvidence.doors, next, metresPerPixel).map(points => ({ id: `opening-${++id.current}`, kind: 'door', points })) : [];
    setOpenings(inferred); setSuggestedDoorIds(inferred.map(door => door.id)); setAccess([]);
    changeRooms(next); setSuggestions(null); setSelectedRoom((next.find(isUnspecifiedRoomUse) ?? next[0]).id); setTool('select');
  };
  const chooseTool = (next: Tool) => { setTool(next); setPending([]); setErrors([]); if (next !== 'select') { setSelectedOpening(null); setSelectedAccess(null); } };
  const chooseInspector = (next: Inspector) => {
    setInspector(next); chooseTool('select');
    if (next === 'furniture') { setSelectedRoom(null); setShowFurniture(true); }
    else { setSelectedFurniture(null); if (next === 'rooms') setShowRooms(true); else setShowAccess(true); }
    if (next !== 'access') { setSelectedOpening(null); setSelectedAccess(null); }
  };
  const selectOpening = (openingId: string) => { chooseInspector('access'); setSelectedOpening(openingId); setSelectedAccess(null); setSelectedRoom(null); };
  const selectAccess = (accessId: string) => { chooseInspector('access'); setSelectedAccess(accessId); setSelectedOpening(null); setSelectedRoom(null); };
  const acceptAccessProposals = () => {
    setFloor('upper'); setOpenings(previous => previous.filter(opening => opening.kind !== 'entrance'));
    setAccess(accessProposals.map(({id,point,kind}) => ({id,point,kind,...(kind === 'stair' ? {width_m:stairWidth,rise_m:rise} : {car_capacity:carCapacity})})));
    changeRooms(rooms.map(room => accessProposals.some(a => a.roomId === room.id && a.kind === 'stair') && isUnspecifiedRoomUse(room) ? {...room,tag:'stair',programmeSuggested:true} : room));
    setPrepared(null); setValidationIssues([]); chooseInspector('access'); chooseTool('select');
  };
  const goToIssue = (target: ReviewTarget) => {
    setStage('trace');
    if (target.kind === 'furniture') { chooseInspector('furniture'); setSelectedFurniture(target.id); }
    else if (target.kind === 'opening') selectOpening(target.id);
    else if (target.kind === 'access') selectAccess(target.id);
    else if (target.kind === 'floor') { chooseInspector('access'); if (showAccessProposals) sheet.current?.scrollIntoView({block:'center',behavior:'smooth'}); else if (floor && !hasEntry && !suggestions && !showAccessProposals) chooseTool(floor === 'ground' ? 'entrance' : 'stair'); }
    else { chooseInspector('rooms'); setSelectedRoom(target.kind === 'room' ? target.id : (rooms.find(isUnspecifiedRoomUse) ?? rooms.find(room => room.suggested && !room.programmeReviewed) ?? rooms[0])?.id ?? null); }
  };
  const selectOrMerge = (room: ReviewRoom | undefined) => {
    setSelectedFurniture(null);
    if (tool === 'merge' && selected && room && room.id !== selected.id) {
      const points = mergeRooms(selected, room);
      if (!points) { setErrors(['Choose a neighbouring room that shares a wall. Separate rooms or rooms surrounding a hole cannot be merged.']); return; }
      changeRooms(rooms.filter(candidate => candidate.id !== room.id).map(candidate => candidate.id === selected.id ? { ...candidate, points } : candidate)); setTool('select');
    } else { setSelectedRoom(room?.id ?? null); if (tool !== 'merge') chooseTool('select'); }
  };
  const nextMissingUse = () => {
    const index = rooms.findIndex(room => room.id === selectedRoom);
    const next = [...rooms.slice(index + 1), ...rooms.slice(0, index + 1)].find(isUnspecifiedRoomUse);
    if (next) { setSelectedRoom(next.id); chooseTool('select'); }
  };
  const addRoom = (points: Point[]) => {
    if (points.length < 3) { setErrors(['A room needs at least three corners.']); return; }
    changeRooms([...rooms, { id: `room-${++id.current}`, name: roomName.trim() || `Room ${rooms.length + 1}`, tag, serviceUse, points, programmeReviewed: true, ...(tag === 'unit' ? { bedrooms } : {}) }]);
    setPending([]); setRoomName(''); setErrors([]);
  };
  const addPoint = (raw: Point) => {
    if (busy || (suggestions && inspector !== 'furniture' && stage === 'trace')) return;
    if (stage === 'page' && choosingCrop && image) {
      const points = [...cropPoints, raw];
      if (points.length === 2) {
        const [a, b] = points, width = Math.abs(a[0] - b[0]), height = Math.abs(a[1] - b[1]);
        if (width < 30 || height < 30) { setErrors(['Choose two opposite corners around the floor plan, leaving some space around its outside walls.']); setCropPoints([]); return; }
        chooseCrop({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width, height });
      } else setCropPoints(points);
      return;
    }
    if (stage === 'scale') { setScalePoints(prev => prev.length === 2 ? [raw] : [...prev, raw]); return; }
    if (stage !== 'trace') return;
    if (tool === 'select' || tool === 'merge') {
      if (tool === 'select' && inspector === 'furniture' && showFurniture) { const object = furniture.find(item => pointInPolygon(raw, item.points)); if (object) { setSelectedFurniture(object.id); setSelectedRoom(null); return; } }
      if (inspector !== 'rooms') return;
      setSelectedFurniture(null);
      const hit = rooms.find(room => pointInPolygon(raw, room.points));
      selectOrMerge(hit);
      return;
    }
    const p = tool === 'furniture-outline' ? raw : snapPdfPoint(raw, rooms, 10 / zoom);
    if (tool === 'stair' || tool === 'elevator') {
      if (!arrivalRoom(raw)) { setErrors(['Click inside one outlined stairwell or lift landing, away from the walls. No arrival marker was placed.']); return; }
      const accessId = `access-${++id.current}`;
      setAccess(prev => [...prev, { id: accessId, point: raw, kind: tool, ...(tool === 'stair' ? { width_m: stairWidth, rise_m: rise } : { car_capacity: carCapacity }) }]);
      setSelectedAccess(accessId); setPrepared(null); chooseTool('select'); setAccessCursor(null);
      setValidationIssues(previous => previous.filter(issue => !/^Mark at least one stair or lift access point/.test(issue.message))); return;
    }
    const next = [...pending, p];
    if (tool === 'split' && selected && next.length === 2) {
      const pieces = splitRoom(selected, [next[0], next[1]]);
      if (!pieces) { setErrors(['Choose two points on this room’s boundary. The dividing wall must stay inside the room.']); setPending([]); return; }
      changeRooms(rooms.flatMap(room => room.id === selected.id ? pieces.map((points, i) => ({ ...room, id: i === 0 ? room.id : `room-${++id.current}`, name: i === 0 ? room.name : `${room.name} (2)`, points })) : [room])); setTool('select'); setPending([]);
    } else if (tool === 'rectangle' && next.length === 2) {
      const [a, b] = next;
      if (Math.abs(a[0] - b[0]) < 2 || Math.abs(a[1] - b[1]) < 2) { setErrors(['Choose two opposite corners with some space between them.']); return; }
      addRoom([[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])], [Math.min(a[0], b[0]), Math.max(a[1], b[1])]]);
    } else if ((tool === 'door' || tool === 'entrance') && next.length === 2) {
      if (distance(next[0], next[1]) < 2) { setErrors(['Mark both ends of the opening.']); return; }
      setOpenings(prev => [...prev, { id: `opening-${++id.current}`, kind: tool, points: [next[0], next[1]] }]); setPending([]); setErrors([]);
    } else setPending(next);
  };
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    if (!image || e.button !== 0) return;
    addPoint(eventPoint(e));
  };
  const eventPoint = (e: PointerEvent<SVGElement>): Point => {
    const svg = e.currentTarget instanceof SVGSVGElement ? e.currentTarget : e.currentTarget.ownerSVGElement!;
    const box = svg.getBoundingClientRect();
    const view = svg.viewBox.baseVal;
    return [Math.max(view.x, Math.min(view.x + view.width, view.x + (e.clientX - box.left) / box.width * view.width)), Math.max(view.y, Math.min(view.y + view.height, view.y + (e.clientY - box.top) / box.height * view.height))];
  };
  const moveCorner = (e: PointerEvent<SVGSVGElement>) => {
    if (placingAccess) { setKeyboard(false); setAccessCursor(eventPoint(e)); }
    if (furnitureDrag.current) {
      const { id: objectId, vertex, before } = furnitureDrag.current;
      const point = eventPoint(e); setFurniture(before.map(item => item.id === objectId ? { ...item, points: item.points.map((p, i) => i === vertex ? point : p) } : item)); return;
    }
    if (!drag.current || !image) return;
    const { room, vertex, before } = drag.current;
    setRooms(moveSharedVertex(before, room, vertex, eventPoint(e)) as ReviewRoom[]);
  };
  const keys = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!image) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key.startsWith('Arrow')) { e.preventDefault(); setKeyboard(true); setCursor(([x, y]) => [Math.max(visible!.x, Math.min(visible!.x + visible!.width, x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0))), Math.max(visible!.y, Math.min(visible!.y + visible!.height, y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0)))]); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addPoint(cursor); }
    else if (e.key === 'Escape') { setPending([]); setScalePoints(prev => stage === 'scale' ? [] : prev); if (placingAccess) { chooseTool('select'); setAccessCursor(null); } }
  };
  const applyScale = () => {
    const real = Number(known) * (unit === 'ft' ? .3048 : 1), pixels = scalePoints.length === 2 ? distance(scalePoints[0], scalePoints[1]) : 0;
    if (!(real > 0 && Number.isFinite(real) && pixels > 1)) { setErrors(['Mark two ends of a known dimension and enter its length.']); return; }
    if (image && Math.max(image.width, image.height) * real / pixels > 2000) { setErrors(['This scale makes the sheet more than 2,000 metres across. Check the length and units.']); return; }
    setMetresPerPixel(real / pixels); setStage('trace'); setErrors([]);
    if (!rooms.length) void findRooms(real / pixels);
  };
  const review = () => {
    if (!image) return;
    setErrors([]);
    const issues = (messages: string[]) => setValidationIssues(makeReviewIssues(messages, { rooms, furniture, openings, access }));
    if (!floor) { chooseInspector('access'); issues(['Choose how people reach this floor: directly from the street, or through stairs and lifts.']); return; }
    if (unassigned) { issues([unspecified ? `Choose a room use for ${unspecified} room${unspecified > 1 ? 's' : ''} without a clear use, then confirm the assigned uses.` : 'Review the prefilled room uses and confirm them together.']); setInspector('rooms'); setTool('select'); return; }
    const result = buildPdfPlan({ name: filename.replace(/\.pdf$/i, '') + ` · page ${page}`, width: image.width, height: image.height, metresPerPixel, rooms, openings, access, floor, furniture });
    if (!result.ok) { issues(result.errors); return; }
    setPrepared({ ...result.opened, file: `${filename} · page ${page} · manually reviewed trace` }); setConfirmed(false); setStage('review'); setValidationIssues([]);
  };
  const instructions = tool === 'rectangle' ? 'Click two opposite room corners. Trace corridors too. Use the same boundary line for shared walls; points snap to existing outlines.' : tool === 'polygon' ? 'Click each corner, then Finish room. Use the same boundary line for shared walls; points snap to existing outlines.' : tool === 'door' ? 'Mark the two ends of an opening on a shared boundary between two rooms.' : tool === 'entrance' ? 'Mark the two ends of a street entrance on the outside boundary of a room.' : 'Click inside the room containing this stair or lift. This connects the floor to the rest of the building.';
  const enterStudio = async () => {
    if (!prepared) return;
    setBusy('Opening your plan in the studio…');
    try { await onOpen(prepared); }
    catch { setErrors(['Your plan could not be opened. Download the prepared plan below to keep your work, then try again.']); }
    finally { setBusy(''); }
  };
  const changePage = (next: number) => {
    setValidationIssues([]); setSelectedOpening(null); setSelectedAccess(null);
    resetFurniture(); setLayers([]); setFurnitureSources([]);
    detector.current?.abort(); ocrController.current?.abort(); detectionRun.current++; setSuggestions(null); setHistory([]); setSelectedRoom(null); setRegions([]); setTextBoxes([]); setCrop(null); setChoosingCrop(false); setCropPoints([]);
    setVectorEvidence(null); setUnresolvedEnclosures([]); setDetectionMethod(null); setSuggestedDoorIds([]);
    setPage(next); setRooms([]); setOpenings([]); setAccess([]); setScalePoints([]); setMetresPerPixel(0); setPending([]); setPrepared(null); setConfirmed(false); setZoom(1);
    setFloor(''); setInspector('rooms'); setWholeSheet(true);
  };
  const stopAreaSuggestions = () => { cropClaimed.current = true; areaController.current?.abort(); setFindingAreas(false); };
  const chooseCrop = (region: PdfRegion) => {
    setValidationIssues([]); setSelectedOpening(null); setSelectedAccess(null);
    stopAreaSuggestions();
    resetFurniture();
    detector.current?.abort(); ocrController.current?.abort(); detectionRun.current++;
    setCrop(region); setChoosingCrop(false); setCropPoints([]); setRooms([]); setOpenings([]); setAccess([]); setHistory([]); setSuggestions(null); setScalePoints([]); setMetresPerPixel(0); setPrepared(null); setPending([]); setErrors([]); setSelectedRoom(null);
    setVectorEvidence(null); setUnresolvedEnclosures([]); setDetectionMethod(null); setSuggestedDoorIds([]);
    setCursor([region.x + region.width / 2, region.y + region.height / 2]);
  };
  const download = () => {
    if (!prepared) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(prepared.rawPlan, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${filename.replace(/\.pdf$/i, '')}.plan.json`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <main className="pdf-intake">
    <header className="intake-header"><button className="intake-brand" onClick={onCancel}>behavior-sim<span>.</span></button><button onClick={onCancel}>Back</button></header>
    {!pdf ? <section className="intake-start"><h1>Bring in a plan. Confirm what it means.</h1><p>Open a PDF drawing or a prepared plan.json. Check its interpretation before accepting a model or trusting results.</p>
      <div className="intake-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void openFile(e.dataTransfer.files[0]); }}><svg viewBox="0 0 40 48" aria-hidden="true"><path d="M7 2h18l8 8v36H7zM25 2v10h8M13 24h14M13 31h14M13 38h8" /></svg><h2>Drop your floor plan here</h2><button className="primary" disabled={!!busy} onClick={() => fileInput.current?.click()}>Choose a PDF or plan.json</button><p>PDF · JSON · up to 50 MB</p></div>
      <div className="intake-explainer"><p><strong>Exported or scanned?</strong> Both work. Focus on the floor-plan area, set the scale, then review suggested rooms and their names.</p><p>Titles, schedules and notes can stay outside your chosen plan area. PDF text and English scanned labels are read locally. You check the names, uses and connections.</p></div>
    </section> : <>
      <div className="intake-heading"><div><h1>{stage === 'page' ? 'Choose your floor.' : stage === 'scale' ? 'Set a real dimension.' : stage === 'trace' ? 'Confirm the model interpretation.' : 'Check it before you run.'}</h1><p>{filename} · page {page} of {pdf.pageCount}</p></div><ol className="intake-steps" aria-label="Import progress">{(['page', 'scale', 'trace', 'review'] as Stage[]).map((s, i) => <li key={s} aria-current={stage === s ? 'step' : undefined}><span>{i + 1}</span> {s === 'trace' ? 'Rooms & access' : s[0].toUpperCase() + s.slice(1)}</li>)}</ol></div>
      {stage === 'trace' && <div className="intake-reviewbar" aria-label="Plan readiness">
        <div className="intake-readiness"><button onClick={() => { chooseInspector('rooms'); const next = rooms.find(isUnspecifiedRoomUse) ?? rooms.find(room => room.suggested && !room.programmeReviewed); if (next) setSelectedRoom(next.id); }}>{suggestions ? 'Check suggested rooms' : !rooms.length ? 'Add room outlines' : unassigned ? `Confirm ${unassigned} room uses` : `${rooms.length} room uses set`}</button>
          <button onClick={() => { chooseInspector('access'); if (floor && !hasEntry && !suggestions && !showAccessProposals) chooseTool(floor === 'ground' ? 'entrance' : 'stair'); }}>{!floor ? 'Choose floor access' : !hasEntry ? floor === 'ground' ? 'Add a street entrance' : 'Add a stair or lift' : 'Review connections'}</button>
          {!!validationIssues.length && <button className="intake-issue-link" onClick={() => errorPanel.current?.scrollIntoView({ block: 'start' })}>{validationIssues.length} issue{validationIssues.length === 1 ? '' : 's'} to resolve</button>}</div>
        <button className="primary" disabled={!rooms.length || !!suggestions || !!pending.length || !!busy} onClick={review}>Check this plan</button>
      </div>}
      <div className={'intake-workspace' + (stage === 'trace' ? ' is-reviewing' : '')}><section className="intake-sheet-area" aria-label="PDF drawing"><div className="intake-drawing-tools"><label>Zoom <select value={zoom} onChange={e => setZoom(Number(e.target.value))}><option value={1}>{stage === 'page' || stage === 'scale' && wholeSheet ? 'Fit sheet' : 'Fit plan'}</option><option value={1.5}>150%</option><option value={2}>200%</option><option value={3}>300%</option></select></label><span>{metresPerPixel > 0 ? `${known} ${unit} reference` : 'Scale not set'}</span></div>
        {stage === 'scale' && <label className="intake-view-choice"><input type="checkbox" checked={wholeSheet} onChange={e => { setWholeSheet(e.target.checked); setZoom(1); }} />Show whole sheet, including dimensions</label>}
        {(stage === 'trace' || stage === 'review') && <div className="intake-layers" role="group" aria-label="Drawing visibility">
          <label><input type="checkbox" checked={showPdf} onChange={e => setShowPdf(e.target.checked)} />Original PDF</label>
          <label className="legend-walls"><input type="checkbox" checked={showWalls} onChange={e => setShowWalls(e.target.checked)} />Wall evidence</label>
          <label className="legend-rooms"><input type="checkbox" checked={showRooms} onChange={e => setShowRooms(e.target.checked)} />Rooms</label>
          <label className="legend-furniture"><input type="checkbox" checked={showFurniture} onChange={e => setShowFurniture(e.target.checked)} />Furniture</label>
          <label className="legend-access"><input type="checkbox" checked={showAccess} onChange={e => setShowAccess(e.target.checked)} />Access</label>
        </div>}
        {placingAccess && <div className="arrival-placement" role="status" aria-label="Place arrival on drawing"><div><strong>Place {tool === 'stair' ? 'stair' : 'lift'} arrival</strong><p>{tool === 'stair' ? 'Click once inside the stairwell' : 'Click once inside the lift landing'}. The marker follows your pointer. Press Esc to cancel.</p></div><button onClick={() => chooseTool(tool === 'stair' ? 'elevator' : 'stair')}>{tool === 'stair' ? 'Use lift marker' : 'Use stair marker'}</button><button onClick={() => chooseTool('select')}>Cancel placement</button></div>}
        <div className="intake-scroll">{image && <div ref={sheet} className="intake-sheet" style={{ width: zoom === 1 ? `min(100%, calc(var(--drawing-height) * ${visible!.width / visible!.height}))` : `${zoom * 100}%`, aspectRatio: `${visible!.width} / ${visible!.height}` }}>{(showPdf || stage === 'page' || stage === 'scale') && <img style={{ position: 'absolute', width: (image.width / visible!.width * 100) + '%', height: (image.height / visible!.height * 100) + '%', left: (-visible!.x / visible!.width * 100) + '%', top: (-visible!.y / visible!.height * 100) + '%' }} src={image.src} alt={`Page ${page} of ${filename}`} draggable={false} />}<svg viewBox={[visible!.x, visible!.y, visible!.width, visible!.height].join(' ')} role="application" className={placingAccess ? 'placing-arrival' : undefined} onPointerLeave={() => setAccessCursor(null)} tabIndex={stage === 'scale' || stage === 'trace' || choosingCrop ? 0 : -1} aria-label="Plan tracing canvas. Arrow keys move the cursor, Shift moves faster, Enter adds a point, Escape clears the current outline." onPointerDown={pick} onPointerMove={moveCorner} onPointerUp={() => { drag.current = null; furnitureDrag.current = null; }} onPointerCancel={() => { if (drag.current) setRooms(drag.current.before); if (furnitureDrag.current) setFurniture(furnitureDrag.current.before); drag.current = null; furnitureDrag.current = null; }} onKeyDown={keys} onFocus={e => setKeyboard(e.target === e.currentTarget)} onBlur={() => setKeyboard(false)}>
          {stage === 'page' && crop && <>
            <path className="outside-plan-area" fillRule="evenodd" d={'M0 0H' + image.width + 'V' + image.height + 'H0Z M' + crop.x + ' ' + crop.y + 'h' + crop.width + 'v' + crop.height + 'h-' + crop.width + 'Z'} />
            {regions.map((region, index) => <rect key={index} x={region.x} y={region.y} width={region.width} height={region.height} className="plan-area-alternative" onPointerDown={e => { if (!choosingCrop && !busy) { e.stopPropagation(); chooseCrop(region); } }} />)}
            <rect x={crop.x} y={crop.y} width={crop.width} height={crop.height} className="chosen-plan-area" />
            {cropPoints.map((point, index) => <circle key={index} cx={point[0]} cy={point[1]} r={5 * markSize} className="scale-point" />)}
          </>}
          {showWalls && (vectorEvidence?.walls ?? suggestions?.walls)?.map((wall, i) => <line key={i} x1={wall.a[0]} y1={wall.a[1]} x2={wall.b[0]} y2={wall.b[1]} className="suggested-wall" />)}
          {showWalls && vectorEvidence?.columns.map((column, i) => <polygon key={'column-' + i} points={linePoints(column.points)} className="suggested-column" />)}
          {showRooms && unresolvedEnclosures.map((enclosure, i) => <polygon key={'unresolved-' + i} points={linePoints(enclosure.points)} className="unresolved-enclosure"><title>Unresolved enclosure. Check whether people can enter.</title></polygon>)}
          {showRooms && suggestions?.rooms.map((room, i) => <g key={i}><polygon points={linePoints(room.points)} className="suggested-room" />{room.name && <RoomLabel points={room.points} name={room.name} preferred={room.label ? [room.label.x + room.label.width / 2, room.label.y + room.label.height / 2] : undefined} markSize={markSize} />}</g>)}
          {showRooms && rooms.map((r, i) => <g key={r.id}><polygon data-review-target={r.id} points={linePoints(r.points)} className={`traced-room${inspector === 'rooms' && isUnspecifiedRoomUse(r) ? ' room-needs-use' : ''}${selectedRoom === r.id ? ' selected-room' : ''}`} /><RoomLabel points={r.points} name={inspector === 'rooms' ? `${i + 1}. ${r.name}` : r.name} preferred={r.labelPoint} markSize={markSize} /></g>)}
          {showFurniture && furniture.map(item => <polygon key={item.id} data-review-target={item.id} points={linePoints(item.points)} className={selectedFurniture === item.id ? 'traced-furniture selected-furniture' : 'traced-furniture'} onPointerDown={e => { if (stage !== 'trace' || busy || tool !== 'select' || inspector !== 'furniture') return; e.stopPropagation(); setSelectedFurniture(item.id); setSelectedRoom(null); }}><title>{item.name}</title></polygon>)}
          {showFurniture && stage === 'trace' && inspector === 'furniture' && tool === 'select' && furniture.find(item => item.id === selectedFurniture)?.points.map((point, index) => <circle key={'f-' + index} cx={point[0]} cy={point[1]} r={4 * markSize} className="furniture-corner" role="button" tabIndex={0} aria-label={'Furniture corner ' + (index + 1)}
            onPointerDown={e => { if (e.button !== 0 || busy) return; e.stopPropagation(); e.preventDefault(); setFurnitureHistory(prev => [...prev.slice(-19), furniture]); furnitureDrag.current = { id: selectedFurniture!, vertex: index, before: furniture }; e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId); }}
            onKeyDown={e => { e.stopPropagation(); if (!e.key.startsWith('Arrow')) return; e.preventDefault(); const step = (e.shiftKey ? 10 : 1) * markSize; changeFurniture(furniture.map(item => item.id === selectedFurniture ? { ...item, points: item.points.map((p, i) => i === index ? [Math.max(0, Math.min(image.width, p[0] + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0))), Math.max(0, Math.min(image.height, p[1] + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0)))] : p) } : item)); }} />)}
          {showRooms && selected && tool === 'select' && inspector === 'rooms' && stage === 'trace' && selected.points.map((point, index) => <circle key={index} cx={point[0]} cy={point[1]} r={5 * markSize} className="room-corner" tabIndex={0} role="button" aria-label={'Corner ' + (index + 1) + ' of ' + selected.name}
            onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); e.preventDefault(); setHistory(prev => [...prev.slice(-19), rooms]); drag.current = { room: selected.id, vertex: index, before: rooms }; e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId); }}
            onKeyDown={e => { e.stopPropagation(); if (!e.key.startsWith('Arrow')) return; e.preventDefault(); const step = e.shiftKey ? 10 : 1; const next: Point = [Math.max(0, Math.min(image.width, point[0] + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0))), Math.max(0, Math.min(image.height, point[1] + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0)))]; changeRooms(moveSharedVertex(rooms, selected.id, index, next) as ReviewRoom[]); }} />)}
          {showAccess && openings.map(o => <g key={o.id}><line data-review-target={o.id} x1={o.points[0][0]} y1={o.points[0][1]} x2={o.points[1][0]} y2={o.points[1][1]} className={(o.kind === 'entrance' ? 'traced-entrance' : 'traced-door') + (selectedOpening === o.id ? ' selected-opening' : '')} />
            {stage === 'trace' && tool === 'select' && <line x1={o.points[0][0]} y1={o.points[0][1]} x2={o.points[1][0]} y2={o.points[1][1]} className="opening-hit-target" tabIndex={0} role="button" aria-label={'Select connection: ' + openingDescription(o, rooms, metresPerPixel)} onPointerDown={e => { e.stopPropagation(); if (!busy) selectOpening(o.id); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectOpening(o.id); } }} />}</g>)}
          {showAccess && access.map(a => <g key={a.id}><circle data-review-target={a.id} cx={a.point[0]} cy={a.point[1]} r={12 * markSize} className={'traced-access' + (selectedAccess === a.id ? ' selected-opening' : '')} /><text x={a.point[0]} y={a.point[1]} style={{fontSize:12 * markSize}} className="trace-label">{a.kind === 'stair' ? 'S' : 'L'}</text></g>)}
          {showAccess && showAccessProposals && accessProposals.map((a,i) => <g key={a.id} className="suggested-arrival" aria-label={`Suggested ${a.kind === 'stair' ? 'stair' : 'lift'} arrival ${i+1}`}><circle cx={a.point[0]} cy={a.point[1]} r={15 * markSize}/><text x={a.point[0]} y={a.point[1]} style={{fontSize:12 * markSize}} className="trace-label">{a.kind === 'stair' ? 'S' : 'L'}{i+1}</text><title>{a.evidence}</title></g>)}
          {previewAccess && <g className={'arrival-preview' + (arrivalRoom(previewAccess) ? '' : ' invalid')}><circle cx={previewAccess[0]} cy={previewAccess[1]} r={14 * markSize}/><text x={previewAccess[0]} y={previewAccess[1]} className="trace-label" style={{fontSize:12 * markSize}}>{tool === 'stair' ? 'S' : 'L'}</text></g>}
          {stage === 'scale' && <>{scalePoints.length > 0 && <polyline points={linePoints(scalePoints)} className="scale-line" />}{scalePoints.map((p, i) => <circle key={`scale-${i}`} cx={p[0]} cy={p[1]} r={5} className="scale-point" />)}</>}
          {pending.length > 0 && <polyline points={linePoints(pending)} className="pending-line" />}{pending.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={4} className="pending-point" />)}
          {keyboard && (stage === 'trace' || stage === 'scale') && <g className="trace-cursor"><path d={`M${cursor[0] - 10} ${cursor[1]}h20M${cursor[0]} ${cursor[1] - 10}v20`} /></g>}
        </svg></div>}</div>
        <p className="intake-drawing-note">Rooms and furniture define the model. Blue wall lines are detection evidence.</p>
      </section><aside className="intake-controls" ref={controls}>
        {stage === 'page' && <>
          <h2>Focus on the floor plan.</h2><p>Keep the whole floor and a little space around its walls. Leave schedules, legends and other drawings outside the box.</p>
          <label>PDF page <select value={page} onChange={e => changePage(Number(e.target.value))}>{Array.from({ length: pdf.pageCount }, (_, i) => <option value={i + 1} key={i}>Page {i + 1}</option>)}</select></label>
          {busy && <p role="status">{busy}</p>}
          {findingAreas && <div className="intake-area-progress"><p role="status">Suggesting floor-plan areas… You can choose an area now.</p><button onClick={stopAreaSuggestions}>Skip area suggestions</button></div>}
          {!busy && regions.length > 0 && <div className="plan-area-options" role="group" aria-label="Suggested plan areas">{regions.map((region, index) => <button key={index} aria-pressed={crop?.x === region.x && crop?.y === region.y && crop?.width === region.width} onClick={() => chooseCrop(region)}>Plan area {index + 1}</button>)}</div>}
          {choosingCrop ? <p className="intake-status">Click two opposite corners around the floor plan. {cropPoints.length} of 2 marked.</p> : <small>{regions.length ? 'Suggested area: check that the whole floor is inside.' : 'Choose a plan area if the sheet contains other information.'}</small>}
          <button disabled={!image || !!busy} onClick={() => { stopAreaSuggestions(); setChoosingCrop(!choosingCrop); setCropPoints([]); }}>{choosingCrop ? 'Cancel area selection' : 'Adjust plan area'}</button>
          <button disabled={!image || !!busy} onClick={() => { if (image) chooseCrop({ x: 0, y: 0, width: image.width, height: image.height }); }}>Use whole sheet</button>
          <button className="primary" disabled={!image || !!busy || choosingCrop} onClick={() => { stopAreaSuggestions(); if (crop) setCursor([crop.x + crop.width / 2, crop.y + crop.height / 2]); setWholeSheet(true); setStage('scale'); setErrors([]); }}>Use this page</button>
          <button onClick={() => fileInput.current?.click()}>Choose another file</button><small>Changing the page or plan area clears the current room edits.</small>
        </>}
        {stage === 'scale' && <><h2>Mark a known length.</h2><p>Click both ends of a dimension on the drawing. Use a long dimension for a more accurate trace.</p><p className="intake-status">{scalePoints.length} of 2 points marked</p><div className="intake-length"><label>Actual length<input type="number" min="0.001" step="any" value={known} onChange={e => setKnown(e.target.value)} /></label><label>Unit<select value={unit} onChange={e => setUnit(e.target.value)}><option value="m">metres</option><option value="ft">feet</option></select></label></div><button className="primary" disabled={scalePoints.length !== 2} onClick={applyScale}>Set scale & find rooms</button><button onClick={() => { setScalePoints([]); setStage('page'); }}>Back to pages</button></>}
        {stage === 'trace' && <>
          <div className="intake-inspector-tabs" role="group" aria-label="Review category">{(['rooms', 'access', 'furniture'] as Inspector[]).map(mode => <button key={mode} aria-pressed={inspector === mode} onClick={() => chooseInspector(mode)}>{mode[0].toUpperCase() + mode.slice(1)}</button>)}</div>
          {inspector === 'rooms' && (busy || suggestions || !rooms.length) && <section className="intake-detection" aria-label="Automatic room detection">
            {busy ? <><p role="status">{busy}</p>{readingLabels && <button onClick={() => ocrController.current?.abort()}>Skip reading labels</button>}</> : <>
              <h2>{suggestions ? suggestions.rooms.length ? suggestions.rooms.length + ' room outlines found.' : 'No clear rooms found.' : 'Let’s find the rooms.'}</h2>
              {suggestions && <p className="intake-evidence">{detectionMethod === 'vector' ? 'From drawing geometry. Check for missing rooms and openings.' : 'Image-based suggestions. Check every outline.'}</p>}
              <p>{suggestions?.rooms.length ? 'Check the wall outlines and room names against the drawing. Names are matched by their position inside each room.' : 'Find enclosed rooms from the wall lines, or add an outline yourself.'}</p>
              {!!suggestions?.rooms.length && <button className="primary" onClick={acceptSuggestions}>Use these room outlines</button>}
              {suggestions?.notes.filter(note => /withheld/.test(note)).map((note, i) => <p className="intake-caution" key={i}>{note}</p>)}
              {suggestions && furniture.length > 0 && <button onClick={() => chooseInspector('furniture')}>Review {furniture.length} furniture objects</button>}
              <details><summary>Detection settings & limits</summary>{detectionMethod !== 'vector' && <label>Image method: bridge door gaps up to (m)<input type="number" min={0} max={3} step={0.1} value={gap} onChange={e => setGap(Number(e.target.value))} /></label>}<p>{detectionMethod === 'vector' ? 'Rooms use supported wall faces, glazing and door-swing evidence. Missing or unsupported boundaries need correction.' : 'Mostly horizontal and vertical walls. Small spaces under 2 m² are omitted. Labels and furniture can cause false outlines.'} Room names and uses still need confirmation.</p>{suggestions?.notes.map((note, i) => <p key={i}>{note}</p>)}</details>
              <button onClick={() => void findRooms()}>{suggestions ? 'Try detection again' : 'Find rooms automatically'}</button>
              {suggestions && <button onClick={() => { setSuggestions(null); chooseTool('rectangle'); }}>Draw rooms manually</button>}
            </>}
          </section>}
          {!busy && <>
          {inspector === 'rooms' && !suggestions && <>
            {!!rooms.length && <section className="room-use-review" aria-label="Assign room uses">
            <div className="room-use-progress" role="status"><h2>{unspecified ? `${unspecified} room${unspecified === 1 ? '' : 's'} need a use` : 'Every room has a use'}</h2><p>{unspecified ? 'Amber outlines need a use. Click a room or choose below.' : assignedSuggestions ? 'Confirm the uses read from room names below.' : 'Room uses are ready. Continue with Access.'}</p></div>
            <label>Selected room<select aria-label="Selected room" value={selectedRoom ?? ''} onChange={e => { setSelectedRoom(e.target.value); chooseTool('select'); }}><option value="" disabled>Choose a room</option>{[true,false].map(missing => <optgroup key={String(missing)} label={missing ? 'Needs a use' : 'Use assigned'}>{rooms.map((room,i) => isUnspecifiedRoomUse(room) === missing ? <option key={room.id} value={room.id}>{i + 1}. {room.name}{missing ? ' — needs a use' : ` — ${roomUseLabel(room.tag,room.serviceUse)}`}</option> : null)}</optgroup>)}</select></label>
            {tool === 'select' && <RoomCorrections room={selected} unassigned={unspecified} onNext={nextMissingUse} onChange={update => changeRooms(rooms.map(room => room.id === selectedRoom ? { ...room, ...update } : room))} onRemove={() => { const remaining = rooms.filter(room => room.id !== selectedRoom); changeRooms(remaining); setSelectedRoom((remaining.find(isUnspecifiedRoomUse) ?? remaining[0])?.id ?? null); }} onSplit={() => chooseTool('split')} onMerge={() => chooseTool('merge')} onAssignAll={() => { if (selected) changeRooms(applyUseToUnspecifiedRooms(rooms, selected)); }} />}
            </section>}
            {!!assignedSuggestions && <div className="room-assigned-review"><h3>Assigned from room names</h3><p>{assignedSuggestions} prefilled uses to confirm. You can adjust any room above.</p><button onClick={() => changeRooms(confirmAssignedRoomUses(rooms))}>Confirm assigned room uses</button></div>}
            <details className="room-more" open={tool !== 'select'}><summary>Add or edit room outlines</summary><div className="intake-toolset" role="group" aria-label="Room tools">{(['select', 'rectangle', 'polygon'] as Tool[]).map(t => <button key={t} aria-pressed={tool === t} onClick={() => chooseTool(t)}>{labels[t]}</button>)}</div></details>
            {unresolvedEnclosures.length > 0 && <p className="intake-unresolved">{unresolvedEnclosures.length} dashed enclosure{unresolvedEnclosures.length === 1 ? ' is' : 's are'} unresolved. Check for shafts or service spaces; add a room only where people can enter.</p>}
            {tool !== 'select' && <p>{tool === 'merge' ? 'Click the neighbouring room to remove the wall between them.' : tool === 'split' ? 'Click two points on the selected room boundary to add a dividing wall.' : instructions}</p>}
          </>}
          {inspector === 'access' && <><h2>Connect this floor</h2><p>Entrances, doors and stairs determine which routes people can take.</p>
            {showAccessProposals && <section className="intake-door-review" aria-label="Detected arrival locations"><h3>Found {accessProposals.filter(a=>a.kind==='stair').length} stairs and {accessProposals.filter(a=>a.kind==='elevator').length} lifts</h3><p>The dashed S / L markers show suggested arrival locations from the drawing. Confirm the routes people use to enter this floor.</p><ul>{accessProposals.map((a,i)=><li key={a.id}>{a.kind==='stair'?'Stair':'Lift'} {i+1} — {a.evidence}</li>)}</ul><button className="primary" onClick={acceptAccessProposals}>Use these arrival points</button><small>Stair width {stairWidth} m, rise {rise} m; lift capacity {carCapacity}. These are editable starting assumptions, not measurements read from the drawing.</small></section>}
            <label>Floor access<select value={floor} onChange={e => { const next = e.target.value as 'ground' | 'upper'; setFloor(next); setOpenings(prev => prev.filter(o => o.kind !== 'entrance')); setAccess([]); setPending([]); setPrepared(null); chooseTool(next === 'ground' ? 'entrance' : accessProposals.length ? 'select' : 'stair'); }}><option value="" disabled>Choose how people arrive</option><option value="ground">Street / ground floor</option><option value="upper">Upper floor via stairs or lifts</option></select></label>
            {!floor && <p>Choose the route people use to reach the space shown on this drawing. Then mark where they arrive.</p>}
            {floor && !suggestions && <section className="intake-door-review" aria-label="Arrival location" aria-live="polite">
              <h3>{hasEntry ? 'Arrival location added' : tool === 'door' || tool === 'select' ? 'Choose an arrival tool below' : floor === 'ground' ? 'Next: mark both ends of the street entrance' : tool === 'elevator' ? 'Next: click inside the lift landing on the drawing' : 'Next: click inside a stairwell on the drawing'}</h3>
              <p>{hasEntry ? 'Check the marker on the plan. Continue to review; any remaining room or connection issues will be shown.' : floor === 'ground' ? `Click the two ends of the doorway on the outside room boundary. ${pending.length === 1 ? 'First end marked — click the other end.' : 'An internal door is not a street entrance.'}` : 'Click once inside the outlined stairwell or lift landing, away from walls. An S or L marker will show where people enter this floor.'}</p>
              {hasEntry && <button className="primary" onClick={review}>Check access & continue</button>}
            </section>}
            {suggestions ? <p>Use or correct the suggested rooms before placing connections.</p> : floor && <><div className="intake-toolset" role="group" aria-label="Access tools">{(['door', ...(floor === 'ground' ? ['entrance'] : ['stair', 'elevator'])] as Tool[]).map(t => <button key={t} aria-pressed={tool === t} onClick={() => chooseTool(t)}>{labels[t]}</button>)}</div><p>{tool === 'select' ? 'Choose a connection to place on the plan.' : instructions}</p></>}
            {!!unreviewedDoors.length && <div className="intake-door-review"><p>{unreviewedDoors.length} internal doors were suggested. Check their position and the rooms they connect.</p><button onClick={() => setSuggestedDoorIds([])}>I checked these door suggestions</button></div>}
          </>}
          {inspector === 'furniture' && <><FurniturePanel layers={layers} sourceIds={furnitureSources} onSources={setFurnitureSources} items={furniture} selected={furniture.find(item => item.id === selectedFurniture)} onSelect={objectId => { setSelectedFurniture(objectId); setSelectedRoom(null); chooseTool('select'); }} onChange={update => changeFurniture(furniture.map(item => item.id === update.id ? update : item))} onRemove={() => { changeFurniture(furniture.filter(item => item.id !== selectedFurniture)); setSelectedFurniture(null); }} onRead={() => void findFurniture()} onAdd={() => chooseTool('furniture-outline')} busy={!!busy} scale={metresPerPixel} notes={furnitureNotes} canUndo={furnitureHistory.length > 0} onUndo={() => { const before = furnitureHistory.at(-1); if (before) { setFurniture(before); setFurnitureHistory(prev => prev.slice(0, -1)); setSelectedFurniture(null); } }} />{suggestions && <button onClick={() => chooseInspector('rooms')}>Back to room suggestions</button>}</>}
          {inspector === 'rooms' && history.length > 0 && <button onClick={undoRooms}>Undo room edit</button>}
          {tool === 'furniture-outline' && <><p>Click around the furniture footprint, then finish the outline.</p><button disabled={pending.length < 3} onClick={() => { const object: DraftFurniture = { id: `furniture-${++id.current}`, name: `Object ${furniture.length + 1}`, category: 'furniture', height_m: .75, points: pending }; changeFurniture([...furniture, object]); setSelectedFurniture(object.id); setSelectedRoom(null); chooseTool('select'); }}>Finish furniture outline</button></>}
          {!suggestions && inspector === 'rooms' && (tool === 'rectangle' || tool === 'polygon') && <><label>Room name<input value={roomName} placeholder={`Room ${rooms.length + 1}`} onChange={e => setRoomName(e.target.value)} /></label><label>Programme<select aria-label="Programme" value={serviceUse ?? tag} onChange={e => { const next=roomUseSelection(e.target.value); setTag(next.tag); setServiceUse(next.serviceUse); }}><RoomUseOptions/></select></label>{tag === 'unit' && <label>Bedrooms<input type="number" min={0} max={20} value={bedrooms} onChange={e => setBedrooms(Number(e.target.value))} /></label>}</>}
          {tool === 'stair' && <div className="intake-length"><label>Clear width (m)<input type="number" min="0.1" step="0.1" value={stairWidth} onChange={e => setStairWidth(Number(e.target.value))} /></label><label>Rise to next floor (m)<input type="number" min="0.1" step="0.1" value={rise} onChange={e => setRise(Number(e.target.value))} /></label></div>}
          {tool === 'elevator' && <label>People per lift car<input type="number" min={1} max={100} value={carCapacity} onChange={e => setCarCapacity(Number(e.target.value))} /></label>}
          {(tool === 'stair' || tool === 'elevator') && <small>Starting values are assumptions. Adjust them to your building before placing access.</small>}
          {tool === 'polygon' && <button disabled={pending.length < 3} onClick={() => addRoom(pending)}>Finish room</button>}{pending.length > 0 && <button onClick={() => setPending(prev => prev.slice(0, -1))}>Undo last point</button>}
          {inspector === 'rooms' && !!rooms.length && <details className="intake-inventory"><summary>Room list · {rooms.length} rooms</summary><ul>{rooms.map((r, i) => <li key={r.id}><button className="room-list-name" aria-pressed={selectedRoom === r.id} onClick={() => selectOrMerge(r)}>{i + 1}. {r.name}<small>{r.suggested && !r.programmeReviewed ? r.programmeSuggested ? roomUseLabel(r.tag,r.serviceUse) + ' · assigned' : 'Choose a room use' : roomUseLabel(r.tag,r.serviceUse)}</small></button><button onClick={() => changeRooms(rooms.filter(x => x.id !== r.id))} aria-label={`Remove ${r.name}`}>Remove</button></li>)}</ul></details>}
          {inspector === 'access' && <div className="intake-inventory"><h2 className="intake-inventory-title">{openings.length} openings · {access.length} stair / lift connections</h2>{!openings.length && !access.length && <p>No connections placed yet.</p>}<ul>{openings.map(o => <li key={o.id}><button className="connection-list-name" aria-pressed={selectedOpening === o.id} onClick={() => selectOpening(o.id)}>{openingDescription(o, rooms, metresPerPixel)}<small>{suggestedDoorIds.includes(o.id) ? 'Suggested door · check against PDF' : o.kind === 'entrance' ? 'Street entrance' : 'Internal door'}</small></button><button aria-label={'Remove connection: ' + openingDescription(o, rooms, metresPerPixel)} onClick={() => { setOpenings(prev => prev.filter(x => x.id !== o.id)); setSelectedOpening(null); }}>Remove</button></li>)}{access.map((a, i) => <li key={a.id}><button className="connection-list-name" aria-pressed={selectedAccess === a.id} onClick={() => selectAccess(a.id)}>{a.kind === 'stair' ? 'Stair' : 'Lift'} {i + 1}<small>{rooms.find(room => pointInPolygon(a.point, room.points))?.name ?? 'Check room connection'}</small></button><button onClick={() => { setAccess(prev => prev.filter(x => x.id !== a.id)); setSelectedAccess(null); }}>Remove</button></li>)}</ul><small>Select a connection to highlight it on the plan. Check doors after changing room boundaries.</small></div>}
          <details className="intake-adjustments"><summary>Scale & plan area</summary><button onClick={() => { setWholeSheet(true); setStage('scale'); setPending([]); }}>Adjust scale</button><button onClick={() => { setStage('page'); setPending([]); }}>Adjust plan area</button><small>A new plan area clears room and furniture edits.</small></details>
          </>}
        </>}
        {stage === 'review' && prepared && <><h2>Your plan is ready to review.</h2><p>{rooms.length} rooms · {openings.length} openings · {floor === 'ground' ? 'street-access floor' : `${access.length} stair / lift connections`}.</p><p>Scale comes from your {known} {unit} dimension. Room boundaries, programmes and access come from your reviewed drawing.</p><p className="intake-caution">{furniture.length ? furniture.length + ' furniture/object footprints will be reproduced in plan and 3D. Heights are your reviewed assumptions; detection may be incomplete.' : 'No furniture footprints are included.'} Desk positions and occupancy remain programme estimates, not recognized seats.</p>{prepared.warnings.length > 0 && <details><summary>{prepared.warnings.length} plan notes</summary><ul>{prepared.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>}<label className="intake-confirm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />I checked the scale, rooms, access and any imported furniture footprints and heights.</label><button className="primary" disabled={!confirmed || !!busy} onClick={() => void enterStudio()}>Open my plan in the studio</button><button onClick={download}>Download prepared plan.json</button><button onClick={() => { setStage('trace'); setPrepared(null); }}>Back to drawing</button></>}
      </aside></div>
    </>}
    <input ref={fileInput} type="file" accept=".pdf,application/pdf,.json,application/json" hidden data-testid="plan-intake-file" onChange={e => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
    {busy && <p className="intake-busy" role="status">{busy}</p>}{(errors.length > 0 || validationIssues.length > 0) && <section ref={errorPanel} className="intake-errors" role="alert"><h2>Check these before continuing</h2>
      {!!validationIssues.length && <p>From your last check. Select an item to inspect it, then check again after editing.</p>}
      <ul>{validationIssues.map((issue, i) => <li key={'validation-' + i}><p>{issue.message}</p><div className="intake-issue-actions">{issue.targets.map((target, j) => <button key={j} onClick={() => goToIssue(target)}>{target.kind === 'floor' && floor && !hasEntry ? showAccessProposals ? 'Review detected arrivals' : 'Mark arrival on drawing' : 'Show ' + target.label}</button>)}</div></li>)}{errors.map((e, i) => <li key={'message-' + i}>{e}</li>)}</ul>
      {!!validationIssues.length && <button onClick={review} disabled={!!busy || !!pending.length}>Check again</button>}{!!errors.length && <button onClick={() => setErrors([])}>Dismiss message</button>}
    </section>}
  </main>;
}

