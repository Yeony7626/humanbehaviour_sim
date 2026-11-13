import type {ProgrammeTag} from '@behavior-sim/sim-core';
export const SERVICE_USES = {mechanical:'Mechanical / maintenance',electrical:'Electrical / services'} as const;
export type ServiceUse = keyof typeof SERVICE_USES;
export function serviceUseFromName(label:string):ServiceUse|undefined{
 const text=label.trim().toLowerCase().replace(/\s+/g,' ').replace(/\s+\d+[a-z]?$/,'');
 if(/^(?:mech(?:anical)?|maintenance|plant|m\s*&\s*e)(?:[. ]*(?:room|rm))?\.?$/.test(text))return 'mechanical';
 if(/^(?:elec(?:trical)?)(?:[. ]*(?:room|rm))?\.?$/.test(text))return 'electrical';
}
export function roomUseSelection(value:string):{tag:ProgrammeTag;serviceUse:ServiceUse|undefined}{
 return value==='mechanical'||value==='electrical'?{tag:'other',serviceUse:value}:{tag:value as ProgrammeTag,serviceUse:undefined};
}
