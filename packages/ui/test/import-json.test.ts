// Coding-agent unit test (not a gate file): the import entry's E_JSON position is engine-independent and counts CRLF files
// like LF ones; loader errors carry their entity path (spec §11.3).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importPlanText, jsonErrorOffset, lineColumn } from '../src/import/importPlan';

const FX = new URL('../../../fixtures/', import.meta.url);

describe('import entry: JSON positions and paths', () => {
  it('E_JSON line and column for LF and CRLF text', () => {
    const lf = readFileSync(new URL('thresholds/import-errors/unparsable.json', FX), 'utf8').replace(/\r\n/g, '\n');
    for (const t of [lf, lf.replace(/\n/g, '\r\n')]) {
      const r = importPlanText(t);
      expect(r.ok).toBe(false);
      if (!r.ok) expect([r.errors[0].code, r.errors[0].line, r.errors[0].column]).toEqual(['E_JSON', 5, 15]);
    }
    expect(jsonErrorOffset('{"a": [1, 2,]}')).toBe(12);
    expect(jsonErrorOffset('{"a": 1}')).toBe(-1);
    expect(lineColumn('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
  });
  it('a loader error names its entity', () => {
    const doc = JSON.parse(readFileSync(new URL('thresholds/import-errors/threshold-kind.json', FX), 'utf8'));
    const r = importPlanText(JSON.stringify(doc));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => [e.code, e.path])).toEqual([['E_THRESHOLD_KIND', 'doors/d-x.kind']]);
  });
});
