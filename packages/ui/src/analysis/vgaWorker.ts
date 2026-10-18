// Analysis worker adapter (spec §6, §7): space syntax off the sim worker. VGA on a 1.0 m grid aligned to the walk-grid
// origin, and graph step depth over the RoomGraph. The computation is sim-core's pure `vga` / `graphDepth`; this file
// only parses the plan, builds the grid and moves buffers. Transport is injected (browser entry: vgaWorker.entry.ts).
import { buildGrid, buildSpatial, graphDepth, loadPlan, vga } from '@behavior-sim/sim-core';

export const VGA_CELL_M = 1.0;

export type ToAnalysis =
  | { type: 'vga'; runId: string; plan: unknown; level: string }
  | { type: 'graphDepth'; runId: string; plan: unknown };

export type FromAnalysis =
  | { type: 'vga'; runId: string; level: string; x0: number; y0: number; cell: number; nx: number; ny: number; hh: Float32Array }
  | { type: 'graphDepth'; runId: string; depth: Record<string, Record<string, number>> }
  | { type: 'error'; runId: string; code: string; message: string };

export interface AnalysisIO {
  post(msg: FromAnalysis, transfer?: Transferable[]): void;
  onMessage(cb: (msg: ToAnalysis) => void): void;
}

export function attachAnalysis(io: AnalysisIO): void {
  io.onMessage((msg) => {
    const fail = (code: string, message: string) => io.post({ type: 'error', runId: msg.runId, code, message });
    const plan = loadPlan(msg.plan);
    if (Array.isArray(plan)) return fail('E_PLAN', plan.map((e) => `${e.code} ${e.message}`).join('; '));
    switch (msg.type) {
      case 'vga': {
        if (!plan.levels.some((l) => l.id === msg.level)) return fail('E_LEVEL', `no level ${msg.level}`);
        const g = buildGrid(plan, msg.level, VGA_CELL_M);
        const hh = vga(g);
        io.post({ type: 'vga', runId: msg.runId, level: msg.level, x0: g.x0, y0: g.y0, cell: g.cell, nx: g.nx, ny: g.ny, hh }, [hh.buffer]);
        return;
      }
      case 'graphDepth':
        io.post({ type: 'graphDepth', runId: msg.runId, depth: graphDepth(buildSpatial(plan).graph) });
        return;
      default:
        return fail('E_MESSAGE', `unknown message ${(msg as { type: string }).type}`);
    }
  });
}
