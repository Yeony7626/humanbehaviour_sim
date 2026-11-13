import { PROGRAMME_TAGS, type ProgrammeTag } from '@behavior-sim/sim-core';
import type { DraftRoom, Point } from './pdfDraft';
import {SERVICE_USES,roomUseSelection,type ServiceUse} from './serviceUses';

export type ReviewRoom = DraftRoom & { suggested?: boolean; programmeReviewed?: boolean; programmeSuggested?: boolean; labelSource?: 'pdf' | 'ocr'; labelPoint?: Point };
export const roomUseLabel = (tag: ProgrammeTag, serviceUse?:ServiceUse) => serviceUse ? SERVICE_USES[serviceUse] : tag === 'cellular' ? 'Enclosed office' : tag.replaceAll('-', ' ');
export function RoomUseOptions(){return <><option value="" disabled>Choose a room use</option>{PROGRAMME_TAGS.map(tag=><option key={tag} value={tag}>{roomUseLabel(tag)}</option>)}<optgroup label="Service rooms">{Object.entries(SERVICE_USES).map(([value,label])=><option key={value} value={value}>{label}</option>)}</optgroup></>;}
export const isUnspecifiedRoomUse = (room: ReviewRoom): boolean => !!room.suggested && !room.programmeReviewed && !room.programmeSuggested;
export function applyUseToUnspecifiedRooms(rooms: ReviewRoom[], selected: ReviewRoom): ReviewRoom[] {
  return rooms.map(room => isUnspecifiedRoomUse(room) ? { ...room, tag: selected.tag, serviceUse:selected.serviceUse, programmeReviewed: true,
    ...(selected.tag === 'unit' ? { bedrooms: selected.bedrooms ?? 1 } : {}) } : room);
}
export function confirmAssignedRoomUses(rooms: ReviewRoom[]): ReviewRoom[] {
  return rooms.map(room => room.suggested && room.programmeSuggested && !room.programmeReviewed
    ? { ...room, programmeReviewed: true, ...(room.tag === 'unit' ? { bedrooms: room.bedrooms ?? 1 } : {}) } : room);
}

export function RoomCorrections({ room, unassigned, onChange, onRemove, onSplit, onMerge, onAssignAll, onNext }: {
  room: ReviewRoom | undefined; unassigned: number;
  onChange: (update: Partial<ReviewRoom>) => void; onRemove: () => void;
  onSplit: () => void; onMerge: () => void; onAssignAll: () => void;
  onNext: () => void;
}) {
  if (!room) return <p>Choose a room on the drawing or in the list to check its outline and use.</p>;
  return <div className="room-corrections">
    <label>Room use<select aria-label="Room use" value={room.suggested && !room.programmeReviewed && !room.programmeSuggested ? '' : room.serviceUse ?? room.tag} onChange={e => onChange({ ...roomUseSelection(e.target.value), programmeReviewed: true, ...(e.target.value === 'unit' ? { bedrooms: room.bedrooms ?? 1 } : {}) })}>
      <RoomUseOptions/>
    </select></label>
    <small role="status">{isUnspecifiedRoomUse(room) ? 'Choose a use for the highlighted room.' : room.programmeSuggested && !room.programmeReviewed ? 'Assigned from the room name. Adjust if needed.' : 'Use saved. You can change it at any time.'}</small>
    {room.tag === 'unit' && <label>Bedrooms<input type="number" min={0} max={20} value={room.bedrooms ?? 1} onChange={e => onChange({ bedrooms: Number(e.target.value) })} /></label>}
    {unassigned > 0 && <button className="primary" onClick={onNext} disabled={unassigned === 1 && isUnspecifiedRoomUse(room)}>Next room needing a use</button>}
    <details className="room-more"><summary>Name & boundary tools</summary>
    <label>Selected room name<input value={room.name} onChange={e => onChange({ name: e.target.value })} /></label>
    {room.labelSource && <small>{room.labelSource === 'pdf' ? 'Name read from PDF text.' : 'Name read from the scanned drawing.'} Check the spelling and room match.</small>}
    <small>Drag corners to adjust the boundary; shared corners move together.</small>
    <div className="intake-toolset"><button onClick={onSplit}>Split room</button><button onClick={onMerge}>Merge with neighbour</button></div>
    <button className="room-remove" onClick={onRemove}>Remove this room</button>
    </details>
    {unassigned > 0 && room.programmeReviewed && <details className="room-more"><summary>Apply this use to other rooms</summary><p>This will assign {roomUseLabel(room.tag,room.serviceUse)} to all {unassigned} rooms still without a use.</p><button onClick={onAssignAll}>Use {roomUseLabel(room.tag,room.serviceUse)} for {unassigned} rooms without a use</button></details>}
  </div>;
}
