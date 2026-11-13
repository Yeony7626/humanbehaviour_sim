import {pointInPolygon} from '@behavior-sim/sim-core';
import {interiorLabelPoint} from './importReview';
import type {ReviewRoom} from './RoomCorrections';
import type {TextBox} from './pdfDocument';
import type {DraftAccess} from './pdfDraft';
export interface AccessSuggestion extends DraftAccess {roomId:string;evidence:string}
/** Drawing evidence suggests locations, never confirms which arrivals are used. */
export function suggestFloorAccess(rooms:ReviewRoom[],texts:TextBox[]):AccessSuggestion[]{
 const result:AccessSuggestion[]=[];
 const labels=texts.filter(t=>t.source!=='ocr'||(t.confidence??0)>=55);
 for(const room of rooms){
  const inside=labels.filter(t=>pointInPolygon([t.x+t.width/2,t.y+t.height/2],room.points)).map(t=>t.text.trim().toLowerCase());
  const namedStair=/^stair(?:s|case|well)?(?:\s|\d|$)/i.test(room.name)||room.tag==='stair';
  const directions=inside.some(t=>/^(up|u p)$/.test(t))&&inside.some(t=>/^(dn|down|d n)$/.test(t));
  const lift=inside.some(t=>/^(?:elevator|lift)(?:\s+\d+)?$/i.test(t));
  const landing=/\b(lobby|corridor|hall|common area)\b/i.test(room.name)||['elevator-lobby','lobby','corridor'].includes(room.tag);
  const point=interiorLabelPoint(room.points,room.labelPoint);
  if(!point)continue;
  if(namedStair||directions)result.push({id:`suggested-stair-${room.id}`,roomId:room.id,point,kind:'stair',evidence:namedStair?'Stair room label':'UP and DN labels inside the same enclosure'});
  if(lift&&landing)result.push({id:`suggested-lift-${room.id}`,roomId:room.id,point,kind:'elevator',evidence:'Lift label adjoining this shared landing; arrival placed in the landing'});
 }
 return result;
}
