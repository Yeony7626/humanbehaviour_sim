import type { ReactNode } from 'react';
import { MAP_CARDS, type MapId } from './places';

/** Maps (navigation design 2026-11-03): every map of the plan, named by the question it answers, with the findings that
 *  use it. Each card shows a small live preview of its map, drawn by the host (owner 2026-11-03: "I dont see the preview"). */
export function MapsGallery(p: { ready: boolean; gazeReady: boolean; usedBy: Record<MapId, number[]>; onOpen: (id: MapId) => void; preview?: (id: MapId) => ReactNode }) {
  return (
    <section className="mapsgallery" aria-label="Maps" data-testid="maps-gallery">
      <p className="intro">Every map of this plan, named by the question it answers. Open one to see it full size on the plan.</p>
      <div className="mapgrid">
        {MAP_CARDS.map((c) => {
          const wait = c.needs === 'run' && !p.ready, used = p.usedBy[c.id] ?? [];
          return (
            <div key={c.id} role="button" tabIndex={wait ? -1 : 0} className="mapcard" data-map={c.id} aria-disabled={wait || undefined}
              onClick={() => { if (!wait) p.onOpen(c.id); }} onKeyDown={(e) => { if (!wait && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); p.onOpen(c.id); } }}>
              {!wait && p.preview && <span className="mapthumb" aria-hidden="true">{p.preview(c.id)}</span>}
              <b>{c.title}</b>
              <span>{c.line}</span>
              <i>{wait ? 'available when the day is simulated'
                : c.needs === 'gaze' && !p.gazeReady ? 'takes its own pass over the day'
                : used.length ? `used by finding${used.length > 1 ? 's' : ''} ${used.join(', ')}` : ' '}</i>
            </div>
          );
        })}
      </div>
    </section>
  );
}
