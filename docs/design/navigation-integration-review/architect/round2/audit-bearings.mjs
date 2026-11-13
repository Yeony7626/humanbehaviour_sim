import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const samples=JSON.parse(await fs.readFile(new URL('scale-audit.json',import.meta.url)));
for(const s of samples){assert.ok(Math.abs(Number(s.data.pixelsPerMetre)-s.expectedScale)<1e-9);assert.ok(Math.abs(Number(s.data.scaleBarPixels)-Number(s.data.metres)*s.expectedScale)<1e-9);assert.ok(Math.abs((s.observedBarEnd-s.observedBarStart)-Number(s.data.scaleBarPixels))<1.5);}
for(const size of [1440,390]){const [a,b]=samples.filter(s=>s.viewport===size);assert.deepEqual(a.data,b.data);}
assert.equal(await fs.readFile(new URL('screen-kept-summary.txt',import.meta.url),'utf8'),await fs.readFile(new URL('after-unkept-summary.txt',import.meta.url),'utf8'));
console.log('PASS: four independent metre/transform/raster checks; A/B equal framing at both sizes; retained summary byte-identical after unkept preview.');
