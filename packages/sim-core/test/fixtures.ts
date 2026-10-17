import { readFileSync } from 'node:fs';
import { loadPlan, type LoaderError, type Plan } from '../src/index';

export const raw = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../../../fixtures/plans/${name}.json`, import.meta.url), 'utf8'));

export function load(json: unknown): Plan {
  const p = loadPlan(json);
  if (Array.isArray(p)) throw new Error(`loader rejected: ${(p as LoaderError[]).map((e) => `${e.code} ${e.message}`).join('; ')}`);
  return p;
}

export const errors = (json: unknown): LoaderError[] => {
  const p = loadPlan(json);
  return Array.isArray(p) ? p : [];
};

export const ALL = ['two-rooms-one-door', 'two-levels-one-stair', 'office-floor', 'residential-floor', 'corridor-pinch', 'typical-floor-no-entrance'];
