import {expect,it} from 'vitest';
import {rampReplayPoint} from '../src/view3d/rampReplay';
it('interpolates native path in slope arclength and reverses traversal without floor jumps',()=>{const link={id:'r',type:'ramp',stops:[{level:'a'},{level:'b'}],ramp:{path:[[0,0,-1],[3,0,-1],[3,4,2]]}};const event={kind:'ramp_traversal',link:'r',actor:7,from_level:'a',to_level:'b',t0:10,t1:18};expect(rampReplayPoint([link],[event],7,13)).toEqual([3,0,-1]);expect(rampReplayPoint([link],[{...event,from_level:'b',to_level:'a'}],7,15)).toEqual([3,0,-1]);expect(rampReplayPoint([link],[event],7,19)).toBeNull();});
import {STATE_NAME,STATE_GROUPS,STATE_COLOUR} from '../src/view/theme';
it('gives cross-level ramps a distinct readable playback state',()=>{expect(STATE_NAME[8]).toBe('ramp');expect(STATE_GROUPS.find(g=>g.states.includes(8))?.name).toBe('ramp');expect(STATE_COLOUR[8]).toBeDefined();});
