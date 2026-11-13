import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { localOcrAssets } from './ocr-assets';

/** Build hash stamped on every run record (spec §5): the commit, "+dirty" when tracked files differ from it; "dev"
 *  outside a git checkout. A new hash changes the run-set key, so cached run sets are refused and recomputed. */
function buildHash(): string {
  try {
    const h = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    let dirty = false;
    try { execSync('git diff --quiet HEAD --', { stdio: 'ignore' }); } catch { dirty = true; }
    // A plain "+dirty" is identical across edits. Include source contents (including new files)
    // so a restarted development server cannot restore a recording from different code.
    const digest = createHash('sha256');
    for (const root of [resolve('../sim-core/src'), resolve('src')]) {
      for (const name of readdirSync(root, { recursive: true }).map(String).sort()) {
        if (!/\.(ts|tsx|json)$/.test(name)) continue;
        digest.update(relative(resolve('..'), root) + '/' + name); digest.update(readFileSync(resolve(root, name)));
      }
    }
    return h ? `${h}${dirty ? '+dirty' : ''}-${digest.digest('hex').slice(0, 12)}` : 'dev';
  } catch { return 'dev'; }
}

export default defineConfig({
  plugins: [react(), localOcrAssets(), {
    name: 'recording-build-identity',
    resolveId(id) { if (id === 'virtual:recording-build') return '\0recording-build'; },
    load(id) { if (id === '\0recording-build') return `export default ${JSON.stringify(buildHash())}`; },
    handleHotUpdate({ file, server }) {
      if (/[/\\]packages[/\\](ui|sim-core)[/\\]src[/\\].*\.(ts|tsx|json)$/.test(file)) {
        const identity = server.moduleGraph.getModuleById('\0recording-build');
        if (identity) server.moduleGraph.invalidateModule(identity);
        server.ws.send({ type: 'full-reload' });
        return [];
      }
    },
  }],
  // Prepare the lazy PDF dependency at startup so the first upload is not lost to a dev-server reload.
  optimizeDeps: { include: ['pdfjs-dist'] },
  server: { fs: { allow: ['../..'] } },
  define: { __BUILD_HASH__: JSON.stringify(buildHash()) },
});
