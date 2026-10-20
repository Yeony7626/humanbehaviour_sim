import { execSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Build hash stamped on every run record (spec §5): the commit, "+dirty" when tracked files differ from it; "dev"
 *  outside a git checkout. A new hash changes the run-set key, so cached run sets are refused and recomputed. */
function buildHash(): string {
  try {
    const h = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    let dirty = false;
    try { execSync('git diff --quiet HEAD --', { stdio: 'ignore' }); } catch { dirty = true; }
    return h ? `${h}${dirty ? '+dirty' : ''}` : 'dev';
  } catch { return 'dev'; }
}

export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: ['../..'] } },
  define: { __BUILD_HASH__: JSON.stringify(buildHash()) },
});
