/** Named CAD layers are evidence, not a guarantee about every object they contain. */
export type PdfLayerKind = 'structure' | 'furniture' | 'fixture' | 'hatch' | 'annotation' | 'other';
export interface AnalysisLayers { used: boolean; kept: string[]; hidden: string[] }
export interface PdfLayer { id: string; name: string; kind: PdfLayerKind; visible: boolean }
export interface FurnitureLayers { used: boolean; selected: string[] }
interface Layer { name?: unknown; visible?: boolean }
interface LayerConfig extends Iterable<[string, Layer]> { setVisibility(id: string, visible: boolean, preserveRB?: boolean): void }

export function listPageLayers(config: LayerConfig, usedOnPage: ReadonlySet<string>): PdfLayer[] {
  return [...config].filter(([id, layer]) => usedOnPage.has(id) && typeof layer.name === 'string')
    .map(([id, layer]) => ({ id, name: layer.name as string, kind: classifyPdfLayer(layer.name as string), visible: layer.visible !== false }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function classifyPdfLayer(name: string): PdfLayerKind {
  const words = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (/\b(?:furniture|furnishings?|furn|furnit|furnish|ff\s*e)\b/.test(words)) return 'furniture';
  if (/\b(?:sanitari|sanitary|fixtures?|plumbing|equipment|appliances?)\b/.test(words)) return 'fixture';
  if (/\b(?:hatch(?:es|ing)?|patterns?|poche)\b/.test(words)) return 'hatch';
  if (/\b(?:dimensions?|dim|dims|annotations?|annot|notes?|text|labels?|legends?|schedules?|grids?|axis|axes|title\s*blocks?|titleblock|borders?)\b/.test(words)) return 'annotation';
  if (/\b(?:walls?|partitions?|doors?|windows?|columns?|structural|structure|bearing|stairs?|slabs?)\b/.test(words)) return 'structure';
  return 'other';
}

/** OCGs referenced by this page, including optional-content membership expressions. */
export function pageLayerIds(fnArray: number[], argsArray: unknown[][], beginMarkedContentProps: number): Set<string> {
  const ids = new Set<string>();
  const expression = (value: unknown): void => {
    if (typeof value === 'string' && !['And', 'Or', 'Not'].includes(value)) ids.add(value);
    else if (Array.isArray(value)) value.forEach(expression);
  };
  for (let i = 0; i < fnArray.length; i++) {
    if (fnArray[i] !== beginMarkedContentProps || argsArray[i]?.[0] !== 'OC') continue;
    const value = argsArray[i][1];
    if (!value || typeof value !== 'object') continue;
    const group = value as { type?: string; id?: unknown; ids?: unknown; expression?: unknown };
    if (group.type === 'OCG' && typeof group.id === 'string') ids.add(group.id);
    else if (group.type === 'OCMD') { expression(group.ids); expression(group.expression); }
  }
  return ids;
}

/** Mutates only the fresh analysis config supplied by the caller; never enables a hidden layer. */
export function filterAnalysisLayers(config: LayerConfig, usedOnPage: ReadonlySet<string>, additionallyHidden: ReadonlySet<string> = new Set()): AnalysisLayers {
  const kept: string[] = [], hidden: string[] = [];
  for (const [id, layer] of config) {
    if (!usedOnPage.has(id) || typeof layer.name !== 'string' || layer.visible === false) continue;
    const kind = classifyPdfLayer(layer.name);
    if (!additionallyHidden.has(id) && (kind === 'structure' || kind === 'other')) kept.push(layer.name);
    else { config.setVisibility(id, false, false); hidden.push(layer.name); }
  }
  return { used: hidden.length > 0, kept: [...new Set(kept)].sort(), hidden: [...new Set(hidden)].sort() };
}

/** Paint membership is tracked separately so unlayered title blocks never enter furniture output. */
export function selectedLayerPaintMask(fnArray: number[], argsArray: unknown[][], selected: ReadonlySet<string>, ops: {
  beginMarkedContent: number; beginMarkedContentProps: number; endMarkedContent: number;
}): boolean[] {
  const stack: boolean[] = [], mask: boolean[] = [];
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i];
    if (fn === ops.beginMarkedContentProps) {
      const ids = pageLayerIds([fn], [args], ops.beginMarkedContentProps);
      stack.push([...ids].some(id => selected.has(id)));
    } else if (fn === ops.beginMarkedContent) stack.push(false);
    else if (fn === ops.endMarkedContent) stack.pop();
    mask.push(stack.some(Boolean));
  }
  return mask;
}
