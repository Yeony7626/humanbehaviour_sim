import {expect,it} from 'vitest';
import {suggestFloorAccess} from '../src/import/pdf/accessSuggestions';
import type {ReviewRoom} from '../src/import/pdf/RoomCorrections';
import type {TextBox} from '../src/import/pdf/pdfDocument';
const room=(id:string,x:number,name:string):ReviewRoom=>({id,name,tag:'other',points:[[x,0],[x+100,0],[x+100,100],[x,100]],labelPoint:[x+50,75]});
const text=(value:string,x:number,y=20):TextBox=>({text:value,x,y,width:10,height:8,source:'pdf'});
it('suggests stairs from paired UP/DN labels and a lift arrival on its common-area landing',()=>{
 const rooms=[room('s1',0,'dn'),room('s2',100,'Stair 2'),room('l',200,'COMMON AREA')];
 const result=suggestFloorAccess(rooms,[text('up',20),text('dn',60),text('ELEVATOR',220)]);
 expect(result.map(r=>[r.roomId,r.kind])).toEqual([['s1','stair'],['s2','stair'],['l','elevator']]);
 expect(result[2].point).toEqual([250,75]);
});
it('does not turn isolated direction labels, equipment notes or lift shafts into arrivals',()=>{
 expect(suggestFloorAccess([room('a',0,'AREA'),room('shaft',100,'ELEVATOR SHAFT')],[text('dn',20),text('ELEVATOR',120)])).toEqual([]);
 expect(suggestFloorAccess([room('a',0,'AREA')],[text('up',20),{...text('dn',60),source:'ocr',confidence:20}])).toEqual([]);
});
