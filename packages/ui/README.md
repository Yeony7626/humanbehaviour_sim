# ui

Vite + React + PixiJS/Canvas shell. Talks to `sim-core` only through the worker protocol (contract 3). Owns the run set (IndexedDB), heatmap / flow / congestion / interaction layers, charts, timeline, replay, A/B at same scenario, export.

Worker wrapper arrives in Phase 2 (with a throwaway debug view); real visualisation in Phase 6.
