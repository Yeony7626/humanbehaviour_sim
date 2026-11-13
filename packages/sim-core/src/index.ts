// Public API (spec §6). Phase 1: loadPlan, buildSpatial, staticMetrics. Phase 2: createSim, config, protocol, rng.
export * from './plan/schema';
export { loadPlan, isLoaderError, type LoadOptions } from './plan/loader';
export { matchLabel, PRESET_SYNONYMS } from './plan/synonyms';
export { staticMetrics, type StaticMetrics } from './metrics/static';
export { centroid, area as polygonArea, type Pt, type Seg } from './geom';
export { buildGrid, findPath, lineOfSight, reachable, cellOf, centre, polylineLength, DIRS, type WalkGrid } from './spatial/grid';
export { buildSpatial, type SpatialConfig } from './spatial/spatial';
export type { RoomGraph, GraphEdge, GraphNode } from './spatial/graph';
export type { VerticalLinks } from './spatial/vertical';

export { createSim, type Sim, type Snapshot, type Accumulators } from './sim';
export { defaultConfig, resolveConfig, configHash, type RunConfig, type PartialRunConfig, type ScriptedActor, type Goal, type Preset, type Profile, type DeskPolicy, DESK_POLICIES, publicSpaceDefaults, type PublicConfig, type OutdoorDiningConfig, type OpenSpaceConfig } from './config';
export { hashOf, sha256Hex, canonicalJson } from './hash';
export { createStreams, splitmix32, Xoshiro128, STREAMS, type Streams, type StreamName } from './rng';
export { stepsOf, timeAt, DT_DEFAULT_S } from './clock';
export { STATE, isTransit, isDwelling, type Actor } from './actor/fsm';
export { Router, accessRank, type Route, type Leg, type Place, type RouteOpts } from './actor/route';
// Phase 3: population & events.
export { generatePopulation, presentAt, VISIT_DWELL_S, type Population } from './population/generator';
export { officeDaySchedule, isBoundedOfficeEmployee, type OfficeDaySchedule } from './population/officeDay';
export type { OfficeDayConfig } from './config';
export { resolveScenario, arrivalShares, clockToSim, hourToSim, type Scenario } from './population/scenario';
export { anchorPopulation, expectedOccupancy, ceilingCapacity, littleOccupancy, isAnchor, isOfficeAnchor, dayMultiplier, kMeas, CEILING_M2_PER_PERSON } from './population/occupancy';
export { fraction, NECB, SCHEDULE_OF_TAG, type Schedule, type DayType } from './population/schedules';
export { PRESET_PROFILES, OFFICE_PROFILES, RESIDENTIAL_PROFILES, splitPromotedShares, STAIR_SHARE_PLUS_ONE } from './population/presets';
export { EventManager } from './events/manager';
export { createScheduler } from './events/scheduler';
export { EVENT_KINDS, PRIORITY, CHAT_DURATION_S, V2NotBuilt, type EventKind, type PlannedEvent, type SpawnRequest, type SimEvent, type SpaceQuery } from './events/types';
export type { EventRecord } from './record/events';
export type { RunRecord } from './record/runRecord';
export { FrameLog } from './record/log';
export * as protocol from './protocol';
export { encodeFrame, decodeFrame, frameStride, batchFrames, type ToWorker, type FromWorker, type LevelMeta, type SimEnv, type ActorFrame } from './protocol';
// Phase 4: crowd & vertical movement, encounter detector, observer codes.
export { Movement, walkAlong, counted, GRIDLOCK_S, type Mover } from './movement/steering';
export { buildDensity, blockRho, dcell, cellCap, kladekFactor, losClass, losClassGrid, stairLosFactor, type DensityGrid } from './movement/density';
export { Doors, doorRate } from './movement/doors';
export { Stairs, stairFreeSpeed } from './movement/stairs';
export { Elevators, type Stop } from './movement/elevator';
export { Service, QUEUE_SPACING_M } from './movement/service';
export { Q } from './movement/queue';
export { KEYFRAME_VERSION } from './record/keyframe';
export { EncounterDetector, type EncActor, type EncParams, type EncKind } from './encounter/detector';
export { observerCodes, CODE, type ObserverCodes } from './encounter/codes';
// Phase 5: metrics and space syntax.
export { utilisation, copresence, copresenceAt, roomAt, queueWait, type Utilisation, type CopresenceRow } from './metrics/simulated';
export { liftAwt, liftStopKeys } from './metrics/residential';
export { vga } from './syntax/vga';
export { graphDepth } from './syntax/graphDepth';
// Phase 6 rework: design-question metrics (core, circulation, amenity, collaboration).
export { designSpatial, anchorsOf, tripOf, distOf, plateLength, coreAccess, amenityAccess, crowding, elementOf, elementDelays, verticalUse, roomCategory, locatedEncounters, designStatic, designRun, arrivedDistinct, exitDoors, exitPoints, egressPlaces, AMENITY_TAGS, ENCOUNTER_KINDS, type DesignSpatial, type Anchor, type Trip, type Dist, type CoreRow, type CoreLevel, type CoreAccess, type AmenityRow, type AmenityTag, type ElementKind, type ElementDelay, type VerticalUse, type RoomCategory, type EncounterKind, type EncounterCell, type LocatedEncounters, type DesignStatic, type DesignRun, type EgressPlace } from './metrics/design';
// P6 legibility fix (animated flow): trip purpose, directional flow grid, trips, ribbons, trajectory store.
export { PURPOSES, PURPOSE, PURPOSE_LABEL, purposeOf, purposeOfTag, purposeOfEvent, type Purpose } from './metrics/purpose';
export { MovementRecorder, movementBuffers, binsOf, peakWindow, sectorCounts, sectorOf, doorFlows, deskZones, zoneTile, ribbons, ribbonIndex, FLOW_CELL_M, FLOW_BIN_S, SECTORS, type FlowLevel, type TripLog, type MovementRecord, type DeskZone, type Ribbon, type RibbonIndex } from './metrics/flow';
export { HeldRecorder, heldBuffers, heldByRoom, HELD_BIN_S, type HeldRecord, type HeldLevel, type HeldRun } from './metrics/held';
export { TrajectoryRecorder, trajectoryBuffers, sampleAt, rowOf, frameAt, purposeAt, trailsAt, presenceGrids, TRAJ_SAMPLE_S, type TrajectoryStore, type Trail, type PresenceGrid } from './record/trajectory';
// Phase 6 gaze scope addition (owner 2026-10-20; spec §2.7, §6, §11.1): G / E maps, read-only pass.
export { createGaze, gazeSamples, encodeGaze, gazeBuffers, gazePeakBand, gazeSignage, gazeFaceElement, gazeFaceSpan, gazeFaceArea, isMoverRoom, isMoverRole, GAZE_MOVERS, GAZE_KINDS, GAZE_BUCKETS, type Gaze, type GazeSample, type GazeOutput, type GazeLevel, type GazeG, type GazeE, type GazeFace, type GazeCheck, type GazeKind, type GazeBucket, type ExposurePair, type ExposureEntry } from './metrics/gaze';
export { defaultGaze, type GazeConfig, type GazeKernel } from './metrics/gazeConfig';
// Phase 6 element library (owner 2026-10-20, elements; spec §1.2, §1.3 rules 10–11, §6, §11.2): elements, variants, sample store.
export { resolveElement, isBlocking, isTransparent, tauAt, minTau, checkElements, FURNITURE_TOP_M, SEGMENT_THICKNESS_M, PASSABLE_CLEAR_M, type ResolvedElement } from './plan/elements';
export { applyVariant, classifyVariant, walkHash, variantHash, TIER_TEXT, type Variant, type VariantEdit, type VariantClass } from './plan/variant';
export { encodeSampleStore, decodeSampleStore, createSampleStoreWriter, storedEvent, STORE_VERSION, type SampleStore, type SampleStoreHeader, type SampleStoreHeaderIn, type SampleTick, type SampleStoreWriter } from './metrics/gazeStore';
// Tier 2 plan edits (owner 2026-10-22, tier 2; spec §1.3 rule 12, §6, §11.2): edits on the stated file, population identity.
export { applyEditsStated, applyPlanEdits, isPlanEdit, ROOM_SETTABLE, DOOR_SETTABLE, COUNT_LINE_SETTABLE, type PlanEdit, type AnyEdit, type EntityKind, type Dropped, type PlanEditResult } from './plan/planEdits';
export { droppedOf } from './plan/variant';
export { type ElementEdit } from './plan/elementEdits';
export { isSimplePolygon, polygonDifference, polygonUnion, splitPolygon, overlapArea, sharedBoundary, dropCollinear, signedArea, pointInPolygon, distPointSeg, edges as polygonEdges } from './geom';
export { populationHash, type PopulationHash } from './population/populationHash';
// Step 1 (owner 2026-10-22, D1–D10; spec §1.2, §1.3 rule 13, §6, §11): thresholds, grade levels, exits, counting lines.
export { resolveThreshold, thresholdElement, isGrade, isExit, isPassable, isDoorKind, thresholdKind, checkThreshold, PASSABLE_KINDS, KIND_FIELDS, KIND_ONLY_FIELDS, THRESHOLD_NOUN, HALF_HEIGHT_M, RAMP_SPEED_FACTOR, type Threshold } from './plan/thresholds';
export { createCountLines, countLineBuffers, crossing as countLineCrossing, COUNT_BIN_S, type CountLines, type CountLineOutput, type CountLineResult } from './metrics/countLines';
export { isCrossLeg, type CrossLeg } from './actor/route';
// Step 2 (owner 2026-10-22, D1–D10; spec §6, §11.5): the programme library (pure data), its validator and the
// context-aware label resolver. `LIBRARY_HASH` is outside config.hash, plan.hash, walkHash and the run record (§2.6).
export { LIBRARY, LIBRARY_HASH, THRESHOLD_RECORDS, type ThresholdKey as LibraryThresholdKey } from './programmes/library';
export { validateLibrary } from './programmes/validate';
export { resolveLabel, labelReport, programmesOf, sensesOf, legacyList, legacyMatch, collisionText, choiceEntry, type LabelContext } from './programmes/labels';
export { tagDefaults, ceilings, scheduleLetters, entryOf, activityOf, paramOf, num as valNum, pair as valPair } from './programmes/views';
export { ENTRY_IDS, type ProgrammeLibrary, type ProgrammeEntry, type Val, type Prov, type Reader, type Rec, type EntryId, type SpaceRecord, type ActivityRecord, type PopulationRecord, type MoveRecord, type ThresholdRecord, type VariantRecord, type PresetRecord, type Judge, type LibraryError, type Sense, type LabelRule, type LabelResolution, type SynonymAmbiguous, type SourceRef } from './programmes/types';
// Suggest layouts (owner 2026-10-22; spec §6 "layout generator", §11.4): the pure, rule-based layout generator.
export { generateLayouts, furnishBaseline, layoutNotDrawn, elementInRoom, DEFAULT_MAX_CANDIDATES, LAYOUT_ASSUMED, type SpaceRef, type LayoutCandidate, type LayoutResult, type LayoutOpts, type LayoutRect, type LayoutKeepClear } from './layout/generate';
export { layoutKits, LAYOUT_CLEAR, KIT_KINDS, type Kit, type KitKind } from './layout/kits';
// Step 3, housing (owner 2026-10-22, D1–D10, step 3; spec §1.2 zones / places, §1.4 access groups, §2.3 `residential`, §9):
// access groups, programme zones as destinations, places of a destination space, residential generation.
export { admits, roomGroups, populationGroups, groupMask, roomMask, roomRank, type AccessActor } from './plan/access';
export { placesOf, LATTICE_TAGS, type PlaceOf, type SpaceRef as PlaceSpaceRef } from './plan/places';
export { resolveZone, programmeZones, type ResolvedZone } from './plan/zones';
export { generateResidential, destinationTag, residentialStream, type ResidentialReport } from './population/residential';
export { residentialBlock, residentialActivities, placeM2, enclosedTags } from './programmes/views';
export { residentialStatic, residentialRun, populationsOf, RES_DEST_TAGS, type ResidentialStatic, type ResidentialRun, type ResSpace, type ResFarRow, type ResThrough, type ResExposed, type ResSpaceRun, type ResLiftRow } from './metrics/residentialDesign';
export { residentialOrigins, SHARED_EGRESS_TAGS } from './metrics/design';
export { PROBLEM_TYPES, type ProblemType, type WhoMayEnter } from './programmes/types';
export type { ResidentialConfig, ResidentialActivity } from './config';
// Model fixes (owner 2026-11-03; spec §1.2 "Washroom use and fixtures", §2, §9.1 C1–C5, §11.7): washroom use, fixture
// groups, the code minimum and the model-fix parameter readers.
export { wcUse, fixtureGroups, hasWcFixtures, wcLocator, codeMinimum, wcsPerSex, GROUP_KINDS, WC_PLACE_M2, CODE_OFFICE_M2_PER_PERSON, type FixtureGroup, type CodeMinimumRow, type DrawnFixtures } from './plan/fixtures';
export { meetingRate, wcParams, kitchenParams, type WcParams, type KitchenParams } from './config';
export { hashedStream, fnv1a } from './rng';
// Shared rooms judged at peak (owner 2026-11-03; spec §11.7, model fixes C6): read-only room peaks and the owner's checks.
export { createRoomPeaks, peakChecks, SHASE_LEVEL2, type PeakRow, type RoomPeaks, type RoomPeakObserver, type PeakDay, type PeakChecks, type MeetingDay, type GroupPeak } from './metrics/peak';
