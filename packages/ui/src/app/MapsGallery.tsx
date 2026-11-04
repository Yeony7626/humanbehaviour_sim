import { MAP_CARDS, type MapId } from './places';

/** Maps (navigation design 2026-11-03): every map of the plan, named by the question it answers, with the findings that
 *  use it. Text cards (no live thumbnails in v1). */
export function MapsGallery(p: { ready: boolean; gazeReady: boolean; usedBy: Record<MapId, number[]>; onOpen: (id: MapId) => void }) {
  return (
    <section className="mapsgallery" aria-label="Maps" data-testid="maps-gallery">
      <p className="intro">Every map of this plan, named by the question it answers. Open one to see it full size on the plan.</p>
      <div className="mapgrid">
        {MAP_CARDS.map((c) => {
          const wait = c.needs === 'run' && !p.ready, used = p.usedBy[c.id] ?? [];
          return (
            <button key={c.id} className="mapcard" data-map={c.id} aria-disabled={wait || undefined} onClick={() => { if (!wait) p.onOpen(c.id); }}>
              <b>{c.title}</b>
              <span>{c.line}</span>
              <i>{wait ? 'available when the day is simulated'
                : c.needs === 'gaze' && !p.gazeReady ? 'takes its own pass over the day'
                : used.length ? `used by finding${used.length > 1 ? 's' : ''} ${used.join(', ')}` : ' '}</i>
            </button>
          );
        })}
      </div>
    </section>
  );
}
