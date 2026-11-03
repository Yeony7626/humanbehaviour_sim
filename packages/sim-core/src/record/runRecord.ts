// Contract 4 — run record (spec §4). `started_at` / `finished_at` are UI-clock fields the adapter fills in.
export interface RunRecord {
  record_version: '1.0' | '1.1';
  run_id: string;
  plan: { id: string; hash: string };
  config: { id?: string; hash: string };
  seed: number;
  build_hash: string;
  engine: string;
  started_at?: string;
  finished_at?: string;
  duration_s: number;
  steps: number;
  headless: boolean;
  event_manager: 'v1' | 'v2';
  levels_in_run: string[];
  population: { generated: number; arrived: number; departed: number };
  summary: {
    /** §11 metrics, one value each; filled progressively (P2: none — travel/distance live in per_role). */
    metrics: Record<string, number>;
    per_space: Record<string, { time_of_use_s: number; mean_occupancy: number; peak_occupancy: number; copresence_mean: number }>;
    per_role: Record<string, { travel_time_s_mean: number; distance_m_mean: number }>;
  };
  warnings: string[];
}
