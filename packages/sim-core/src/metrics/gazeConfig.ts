// Run config `gaze` block (spec §2.7, owner 2026-10-20, gaze). Read only by the gaze pass (§11.1); left out of
// `config.hash` (§2.6), hashed on its own as `gaze_hash`. Row ids in comments are the gaze research note's (§1, §H).

/** One viewer kernel: elevation centre and spread, azimuth spread and cut [deg]. */
export type GazeKernel = { elev_deg: number; sigma_v_deg: number; sigma_h_deg: number; cut_deg: number };

/** A type alias (not an interface), so a resolved block is assignable to Record<string, unknown> (gate test reads it so). */
export type GazeConfig = {
  enabled: boolean;
  /** Person-s per sample; a multiple of dt × record_every_steps and ≤ 0.5 (checked when enabled). */
  sample_s: number;
  eye_m: { stand: number; seat: number };
  max_m: number; ceiling_m: number; furniture_top_m: number;
  az_step_deg: number; elev_window_deg: [number, number]; head_pitch_deg: number;
  walk: GazeKernel & { lead_s: number };
  stand: GazeKernel & { phone_down: number };
  seat: GazeKernel & { p_task: number };
  seek: GazeKernel & { duration_s: number; p_regular: number; entry_m: number; final_m: number; branch_degree: number };
  body: { r_m: number; h_stand_m: number; h_seat_m: number };
  near_m: number; in_view_deg: number;
  floor_cell_m: number; face_chunk_m: number; z_bin_m: number; u_bin_m: number; zone_cell_m: number; target_z_m: number;
};

export function defaultGaze(): GazeConfig {
  return {
    enabled: false, // A: the gaze view turns it on for the runs it shows
    sample_s: 0.5, // C9, A
    eye_m: { stand: 1.6, seat: 1.2 }, // C1 C2
    max_m: 30, ceiling_m: 2.7, furniture_top_m: 0.75, // C7; A
    az_step_deg: 2, elev_window_deg: [-40, 35], head_pitch_deg: 0, // C9 A; C6; H1 H2
    walk: { lead_s: 1.0, elev_deg: -10, sigma_v_deg: 8, sigma_h_deg: 15, cut_deg: 60 }, // W1 W2 W3 C4
    stand: { phone_down: 0.3, elev_deg: -10, sigma_v_deg: 8, sigma_h_deg: 30, cut_deg: 60 }, // T1–T3 (A)
    seat: { p_task: 0.8, elev_deg: 0, sigma_v_deg: 8, sigma_h_deg: 30, cut_deg: 60 }, // D1–D3 M1 M2, A
    seek: { duration_s: 1.5, p_regular: 0.1, entry_m: 5, final_m: 10, branch_degree: 3, elev_deg: 0, sigma_v_deg: 8, sigma_h_deg: 30, cut_deg: 60 }, // H3–H8
    body: { r_m: 0.25, h_stand_m: 1.7, h_seat_m: 1.3 }, // W5 A
    near_m: 4, in_view_deg: 100, // W5; C3
    floor_cell_m: 0.5, face_chunk_m: 2, z_bin_m: 0.1, u_bin_m: 0.25, zone_cell_m: 0.5, target_z_m: 1.2, // mockup, D4; A
  };
}

/** Validation of an enabled block (§2.7): throws RangeError. */
export function checkGaze(g: GazeConfig, dt_s: number, record_every_steps: number): void {
  if (!g.enabled) return;
  const frame = dt_s * record_every_steps, k = g.sample_s / frame;
  if (!(g.sample_s > 0) || g.sample_s > 0.5 + 1e-12 || Math.abs(k - Math.round(k)) > 1e-9 || Math.round(k) < 1)
    throw new RangeError(`gaze.sample_s ${g.sample_s} must be a multiple of dt × record_every_steps (${frame}) and ≤ 0.5`);
  if (!(g.max_m > 0) || !(g.ceiling_m > 0) || !(g.az_step_deg > 0) || !(g.floor_cell_m > 0) || !(g.face_chunk_m > 0) || !(g.z_bin_m > 0) || !(g.u_bin_m > 0) || !(g.zone_cell_m > 0))
    throw new RangeError('gaze: lengths and steps must be > 0');
  if (!(g.elev_window_deg[0] < g.elev_window_deg[1])) throw new RangeError('gaze.elev_window_deg must be [lo, hi] with lo < hi');
}
