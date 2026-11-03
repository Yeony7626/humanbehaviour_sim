import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

/** Serve only the OCR files we use, from installed packages; no runtime CDN or checked-in binary copies. */
export function localOcrAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const packageRoot = (name: string) => dirname(require.resolve(`${name}/package.json`));
  const engine = packageRoot('tesseract.js'), core = packageRoot('tesseract.js-core'), language = packageRoot('@tesseract.js-data/eng');
  const files = new Map<string, string>([
    ['worker.min.js', join(engine, 'dist/worker.min.js')],
    ['eng.traineddata.gz', join(language, '4.0.0_best_int/eng.traineddata.gz')],
    // LSTM-only mode selects one according to the browser's WebAssembly support.
    ...['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map(kind => [`tesseract-core-${kind}.wasm.js`, join(core, `tesseract-core-${kind}.wasm.js`)] as [string, string]),
    ['LICENSE-core.txt', join(core, 'LICENSE')],
  ]);
  let base = '/';
  return {
    name: 'behavior-sim-local-ocr',
    configResolved(config) { base = config.base.startsWith('/') ? config.base : '/'; },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split('?')[0] ?? '';
        const prefix = `${base}ocr/`;
        if (!pathname.startsWith(prefix)) return next();
        const file = files.get(pathname.slice(prefix.length));
        if (!file) { response.statusCode = 404; response.end(); return; }
        response.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        response.setHeader('Cache-Control', 'no-cache');
        const stream = createReadStream(file);
        stream.on('error', () => { response.statusCode = 500; response.end('OCR resource unavailable'); });
        stream.pipe(response);
      });
    },
    generateBundle() {
      for (const [name, file] of files) this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: readFileSync(file) });
    },
  };
}
