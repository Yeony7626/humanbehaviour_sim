// Ready-made runs for the app (fixture plans, spec §13 fixtures). The realistic scenes use the Phase 3 generator for a
// full office day; snapshots every 15 min (offset 7:30, spec §2.6) give the charts more rounds than the hourly default (A).
import type { PartialRunConfig } from '@behavior-sim/sim-core';
import officeJson from '../../../../fixtures/plans/office-floor.json';
import cafeMovedJson from '../../../../fixtures/plans/office-floor-cafe-moved.json';
import residentialJson from '../../../../fixtures/plans/residential-floor.json';
import typicalJson from '../../../../fixtures/plans/typical-floor-single.json';
import pinchJson from '../../../../fixtures/plans/corridor-pinch.json';
import arch540AJson from '../../../../fixtures/plans/arch540-fit-a-open.json';
import arch540BJson from '../../../../fixtures/plans/arch540-fit-b-private.json';

export interface Scene { id: string; name: string; plan: unknown; config: PartialRunConfig; abPartner?: string }

const DAY: PartialRunConfig['run'] = { seed: 1, walk_cell_m: 0.25, snapshot_every_s: 900, snapshot_offset_s: 450 };
/** Office day at design density (k_meas 1 instead of the measured 0.41 / 0.68): one person per desk, 11 desks + visitors.
 *  Raising k_user above the desk count double-books desks (two people on one desk point, utilisation > 100 %), so the
 *  scenes stay at one person per desk (A). */
const BUSY_OFFICE = { k_meas: { default: 1, peak: 1 } };

export const PLANS: Record<string, { name: string; json: unknown }> = {
  'office-floor': { name: 'office-floor (café on L00)', json: officeJson },
  'office-floor-cafe-moved': { name: 'office-floor-cafe-moved (café on L01)', json: cafeMovedJson },
  'residential-floor': { name: 'residential-floor', json: residentialJson },
  'typical-floor-single': { name: 'typical-floor-single', json: typicalJson },
  'arch540-fit-a-open': { name: 'ARCH540 Floors 2–4 · fit A open plan', json: arch540AJson },
  'arch540-fit-b-private': { name: 'ARCH540 Floors 2–4 · fit B private offices', json: arch540BJson },
};

export const SCENES: Scene[] = [
  // Owner's studio plan (39,000 sf typical floor, same shell and core, two fit-outs); headcount follows the drawn desks.
  { id: 'arch540-a', name: 'ARCH540 Floors 2–4 · fit A open plan · office day', plan: arch540AJson, config: { preset: 'office', run: { ...DAY }, occupancy: BUSY_OFFICE }, abPartner: 'arch540-fit-b-private' },
  { id: 'arch540-b', name: 'ARCH540 Floors 2–4 · fit B private offices · office day', plan: arch540BJson, config: { preset: 'office', run: { ...DAY }, occupancy: BUSY_OFFICE }, abPartner: 'arch540-fit-a-open' },
  { id: 'office-day', name: 'Office day 07:00–19:00 · office-floor · one person per desk', plan: officeJson, config: { preset: 'office', run: { ...DAY }, occupancy: BUSY_OFFICE }, abPartner: 'office-floor-cafe-moved' },
  { id: 'office-day-cafe-moved', name: 'Office day 07:00–19:00 · café moved to L01 · one person per desk', plan: cafeMovedJson, config: { preset: 'office', run: { ...DAY }, occupancy: BUSY_OFFICE }, abPartner: 'office-floor' },
  { id: 'office-morning', name: 'Office morning 07:00–10:00 · office-floor · default occupancy', plan: officeJson, config: { preset: 'office', run: { ...DAY, duration_s: 10800 } } },
  { id: 'typical-day', name: 'Upper floor alone (lift + stair entrances) · office day', plan: typicalJson, config: { preset: 'office', run: { ...DAY, seed: 3 }, occupancy: BUSY_OFFICE } },
  { id: 'residential-day', name: 'Residential floor · day 07:00–19:00', plan: residentialJson, config: { preset: 'residential', run: { ...DAY } } },
  {
    id: 'pinch', name: 'Stress test · 100 people through one 1 m door (congestion, queues)', plan: pinchJson,
    config: {
      run: { seed: 1, duration_s: 150, walk_cell_m: 0.25, snapshot_every_s: 10, snapshot_offset_s: 0 }, parameters: { speed: { free_sd_mps: 0 } },
      population: { actors: Array.from({ length: 100 }, (_, i) => ({ arrive_s: i * 0.1, depart: false, agenda: [{ level: 'L00', point: [5 + (i % 4), 1 + (Math.floor(i / 4) % 9)] as [number, number], dwell_s: 0 }, { level: 'L00', point: [11 + (i % 9), 1 + (Math.floor(i / 9) % 9)] as [number, number] }] })) },
    },
  },
  {
    id: 'three', name: 'Check · 3 scripted people, 10 min (route, reception, lift)', plan: officeJson,
    config: {
      run: { seed: 42, duration_s: 600, walk_cell_m: 0.25, snapshot_every_s: 60, snapshot_offset_s: 30 },
      population: { actors: [
        { arrive_s: 0, agenda: [{ target: 'L01-work-t0', dwell_s: 60 }, { level: 'L01', point: [27.5, 3], dwell_s: 20 }, { target: 'L00-cafe-t1', dwell_s: 40 }] },
        { arrive_s: 8, role: 'visitor', agenda: [{ target: 'L00-counter', dwell_s: 30 }, { target: 'L01-office-t0', dwell_s: 90 }] },
        { arrive_s: 15, agenda: [{ target: 'L00-cafe-t3', dwell_s: 25 }, { target: 'L01-work-t4', dwell_s: 120 }] },
      ] },
    },
  },
];
