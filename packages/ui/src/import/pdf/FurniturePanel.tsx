import type { DraftFurniture, Point } from './pdfDraft';
import type { PdfLayer } from './pdfLayers';

interface Props {
  layers: PdfLayer[]; sourceIds: string[]; onSources: (ids: string[]) => void;
  items: DraftFurniture[]; selected?: DraftFurniture; onSelect: (id: string) => void;
  onChange: (item: DraftFurniture) => void; onRemove: () => void; onRead: () => void;
  onAdd: () => void;
  onUndo: () => void; canUndo: boolean; busy: boolean; notes: string[]; scale: number;
}

export function FurniturePanel(p: Props) {
  const item = p.selected;
  const move = (dx: number, dy: number) => {
    if (item) p.onChange({ ...item, points: item.points.map(([x, y]) => [x + dx / p.scale, y + dy / p.scale] as Point) });
  };
  return <section className="furniture-panel" aria-label="PDF furniture">
    <h2>Furniture & objects</h2>
    <p>Footprints affect movement. Activities and seat destinations come from room use.</p>
    <details className="furniture-sources"><summary>Source layers · {p.sourceIds.length} selected</summary>
      <p>Choose layers containing furniture. Mixed object layers may also contain symbols; remove those from the results.</p>
      {!p.layers.length && <p>This page has no named drawing layers. Automatic furniture extraction is unavailable for this PDF.</p>}
      {p.layers.map(layer => <label key={layer.id}><input type="checkbox" checked={p.sourceIds.includes(layer.id)} onChange={e => p.onSources(e.target.checked ? [...p.sourceIds, layer.id] : p.sourceIds.filter(id => id !== layer.id))} />{layer.name}</label>)}
    </details>
    <button disabled={p.busy || !p.sourceIds.length} onClick={p.onRead}>{p.items.length ? 'Re-read furniture' : 'Read furniture'}</button>
    <button disabled={p.busy} onClick={p.onAdd}>Add furniture outline</button>
    {!!p.items.length && <><label>Selected object<select aria-label="Selected furniture" value={item?.id ?? ''} onChange={e => p.onSelect(e.target.value)}><option value="" disabled>Choose an object</option>{p.items.map((f, i) => <option key={f.id} value={f.id}>{i + 1}. {f.name}</option>)}</select></label>
      {item && <>
        <label>Object name<input value={item.name} onChange={e => p.onChange({ ...item, name: e.target.value })} /></label>
        <div className="intake-length"><label>Object type<select value={item.category ?? 'furniture'} onChange={e => p.onChange({ ...item, category: e.target.value })}>{['furniture', 'desk', 'chair', 'table', 'storage', 'cabinet', 'column', 'other'].map(t => <option key={t}>{t}</option>)}</select></label>
          <label>Height (m)<input type="number" min="0.01" step="0.05" value={item.height_m} onChange={e => p.onChange({ ...item, height_m: Number(e.target.value) })} /></label></div>
        <small>Check the footprint and height. The starting height of 0.75 m is an assumption.</small>
        <details><summary>Adjust position</summary><div className="intake-toolset" role="group" aria-label="Move furniture by 10 centimetres"><button onClick={() => move(-.1, 0)}>Move left</button><button onClick={() => move(.1, 0)}>Move right</button><button onClick={() => move(0, -.1)}>Move up</button><button onClick={() => move(0, .1)}>Move down</button></div><small>Each move is 10 cm. Drag corner handles to correct the shape.</small></details>
        <button className="room-remove" onClick={p.onRemove}>Remove this object</button>
      </>}
      {p.canUndo && <button onClick={p.onUndo}>Undo furniture edit</button>}
      <small>{p.items.length} footprints to check against the PDF. Detection may be incomplete.</small>
    </>}
    {!!p.notes.length && <details><summary>Furniture detection notes</summary>{p.notes.map((note, i) => <p key={i}>{note}</p>)}</details>}
  </section>;
}
