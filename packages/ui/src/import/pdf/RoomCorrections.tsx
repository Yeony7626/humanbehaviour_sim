import { PROGRAMME_TAGS, type ProgrammeTag } from '@behavior-sim/sim-core';
import type { DraftRoom, Point } from './pdfDraft';

export type ReviewRoom = DraftRoom & { suggested?: boolean; programmeReviewed?: boolean; programmeSuggested?: boolean; labelSource?: 'pdf' | 'ocr'; labelPoint?: Point };
export const isUnspecifiedRoomUse = (room: ReviewRoom): boolean => !!room.suggested && !room.programmeReviewed && !room.programmeSuggested;
export function applyUseToUnspecifiedRooms(rooms: ReviewRoom[], selected: ReviewRoom): ReviewRoom[] {
  return rooms.map(room => isUnspecifiedRoomUse(room) ? { ...room, tag: selected.tag, programmeReviewed: true,
    ...(selected.tag === 'unit' ? { bedrooms: selected.bedrooms ?? 1 } : {}) } : room);
}

export function RoomCorrections({ room, unassigned, onChange, onRemove, onSplit, onMerge, onAssignAll }: {
  room: ReviewRoom | undefined; unassigned: number;
  onChange: (update: Partial<ReviewRoom>) => void; onRemove: () => void;
  onSplit: () => void; onMerge: () => void; onAssignAll: () => void;
}) {
  if (!room) return <p>Choose a room on the drawing or in the list to check its outline and use.</p>;
  return <div className="room-corrections">
    <h2>Edit this room</h2>
    <label>Selected room name<input value={room.name} onChange={e => onChange({ name: e.target.value })} /></label>
    {room.labelSource && <small>{room.labelSource === 'pdf' ? 'Name read from PDF text.' : 'Name read from the scanned drawing.'} Check the spelling and room match.</small>}
    <label>Room use<select aria-label="Room use" value={room.suggested && !room.programmeReviewed && !room.programmeSuggested ? '' : room.tag} onChange={e => onChange({ tag: e.target.value as ProgrammeTag, programmeReviewed: true, ...(e.target.value === 'unit' ? { bedrooms: room.bedrooms ?? 1 } : {}) })}>
      <option value="" disabled>Choose a programme</option>{PROGRAMME_TAGS.map(tag => <option key={tag} value={tag}>{tag.replaceAll('-', ' ')}</option>)}
    </select></label>
    {room.programmeSuggested && !room.programmeReviewed && <button onClick={() => onChange({ programmeReviewed: true, ...(room.tag === 'unit' ? { bedrooms: room.bedrooms ?? 1 } : {}) })}>Confirm suggested {room.tag.replaceAll('-', ' ')}</button>}
    {room.tag === 'unit' && <label>Bedrooms<input type="number" min={0} max={20} value={room.bedrooms ?? 1} onChange={e => onChange({ bedrooms: Number(e.target.value) })} /></label>}
    {unassigned > 0 && room.programmeReviewed && <button onClick={onAssignAll}>Use {room.tag.replaceAll('-', ' ')} for {unassigned} rooms without a use</button>}
    <small>Room use sets activities and destinations. Drag corners to adjust the boundary; shared corners move together.</small>
    <div className="intake-toolset"><button onClick={onSplit}>Split room</button><button onClick={onMerge}>Merge with neighbour</button></div>
    <button className="room-remove" onClick={onRemove}>Remove this room</button>
  </div>;
}
