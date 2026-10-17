import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });
}

// Spec §5 / §13: no wall clock, no timers, no DOM, no transport in the core.
const BANNED: [string, RegExp][] = [
  ['Math.random', /Math\.random/],
  ['Date.now / new Date', /Date\.now|new Date\(/],
  ['performance.now', /performance\.now/],
  ['timers', /\b(setTimeout|setInterval|setImmediate|requestAnimationFrame|queueMicrotask)\s*\(/],
  ['DOM / worker globals', /(?<![.\w])(window|document|navigator|self|globalThis)\s*\./],
  ['postMessage', /postMessage/],
  ['node I/O', /from ['"]node:|require\(/],
];

describe('P2 lint', () => {
  it('lint.no_math_random_or_date_now_in_core', () => {
    const list = files(SRC);
    expect(list.length).toBeGreaterThan(15);
    for (const f of list) {
      const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''); // code only, not comments
      for (const [what, re] of BANNED) expect(re.test(src), `${f} uses ${what}`).toBe(false);
    }
  });
});
