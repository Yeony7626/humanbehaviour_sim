// Phase 6 gate — Playwright config for the render check (spec §13 P6 `replay.rendered_position_equals_log_frame`).
// Written by the test agent (gate-author); the coding agent may not edit this file. Run: `npm run test:render -w packages/ui`.
// Uses the installed Google Chrome (`channel: 'chrome'`); no Playwright browser download is needed.
import { defineConfig } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
  testDir: 'test',
  testMatch: 'p6-*.pw.ts', // vitest's default include (*.test.ts) never picks these up
  timeout: 180_000,
  workers: 1,
  reporter: 'list',
  outputDir: 'node_modules/.p6-playwright', // traces / screenshots of failures; kept out of git
  use: {
    channel: 'chrome',
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1, // 1 CSS px = 1 device px: the ≤ 0.5 px tolerance is in canvas CSS px
  },
  webServer: {
    command: `node ../../node_modules/vite/bin/vite.js --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
