// Public API (spec §6). Phase 1: loadPlan, buildSpatial, staticMetrics. Phase 2: createSim, config, protocol, rng.
export * from './plan/schema';
export { loadPlan, isLoaderError } from './plan/loader';
export { matchLabel, PRESET_SYNONYMS } from './plan/synonyms';
export { staticMetrics, type StaticMetrics } from './metrics/static';
export { buildGrid, findPath, lineOfSight, reachable, cellOf, centre, polylineLength, DIRS, type WalkGrid } from './spatial/grid';
export { buildSpatial, type SpatialConfig } from './spatial/spatial';
export type { RoomGraph, GraphEdge, GraphNode } from './spatial/graph';
export type { VerticalLinks } from './spatial/vertical';

export { createSim, type Sim, type Snapshot, type Accumulators } from './sim';
export { defaultConfig, resolveConfig, configHash, type RunConfig, type PartialRunConfig, type ScriptedActor, type Goal, type Preset } from './config';
export { hashOf, sha256Hex, canonicalJson } from './hash';
export { createStreams, splitmix32, Xoshiro128, STREAMS, type Streams, type StreamName } from './rng';
export { stepsOf, timeAt, DT_DEFAULT_S } from './clock';
export { STATE, isTransit, isDwelling, type Actor } from './actor/fsm';
export { Router, type Route, type Leg, type Place } from './actor/route';
export type { EventRecord } from './record/events';
export type { RunRecord } from './record/runRecord';
export { FrameLog } from './record/log';
export * as protocol from './protocol';
export { encodeFrame, decodeFrame, frameStride, batchFrames, type ToWorker, type FromWorker, type LevelMeta, type SimEnv, type ActorFrame } from './protocol';
