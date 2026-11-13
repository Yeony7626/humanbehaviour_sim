import { configHash, type RunConfig } from '@behavior-sim/sim-core';

/** runHeadless changes only run.headless before sending a run to the worker. Keep
 * every other hashed input exact; seed remains checked separately by the caller. */
export function matchesRunConfigHash(recordHash: string, config: RunConfig): boolean {
  return recordHash === configHash(config)
    || recordHash === configHash({ ...config, run: { ...config.run, headless: true } });
}
