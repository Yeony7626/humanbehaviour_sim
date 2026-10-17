// Phase 4 adds day-long and 1000-rider gate runs; under parallel files a single run can exceed vitest's 5 s default.
import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { testTimeout: 180_000, hookTimeout: 180_000 } });
