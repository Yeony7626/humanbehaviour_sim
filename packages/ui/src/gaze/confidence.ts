// Confidence labels of the gaze maps (spec §11.1 "Confidence labels"; owner decision 2026-10-20; research §H.5 wording),
// in the classes of app/design/confidence.ts. A face's height band carries TWO labels, never one.
import { CONFIDENCE_LABEL, type Confidence, type ConfidenceClass } from '../app/design/confidence';

const C = (cls: ConfidenceClass, short: string, tip: string): Confidence => ({ cls, label: `${CONFIDENCE_LABEL[cls]} · ${short}`, drivers: [], assumptions: [], tip });

export const GAZE_CONFIDENCE = {
  /** Walking part of a height band (W3, H1, H2): sourced, confidence medium. */
  bandWalking: C('sourced', 'walking part · medium', 'Height from measured walking eye angle; head assumed level (indirect evidence). Research W3, H1, H2 (confidence medium).'),
  /** Seeking part of a height band (H3–H8): assumption, confidence low. */
  bandSeeking: C('assumption', 'seeking part · low', 'Sign-seeking height aimed at a horizon scan (no signs in the plan yet), not measured gaze. Research H3–H8 (confidence low).'),
  /** Standing and seated looks (T1–T3, D1–D3). */
  standSeat: C('assumption', 'standing / seated looks', 'Standing (phone-down 0.3, σ 30°) and seated looks (task share 0.8, look-up σ 30°) are assumptions: research T1–T3, D1–D3.'),
  /** Face geometry and facade flags. */
  geometry: C('geometry', 'walls, facade', 'Wall faces, their lengths and the facade flag come from the drawing alone.'),
  /** E "in view": the run's position drivers (never geometry). */
  inView: C('assumption', 'who passes where', 'Who passes where comes from the simulated day: trip rates and timings are sourced (S20), lunch location, visitor handling and occupancy are assumptions — so "in view" rests on them.'),
  /** E "looked toward" from seated viewers (p_task). */
  seatedLooked: C('assumption', 'seated looks', 'Seated neighbours look up 20 % of the time (p_task 0.8 is an assumption).'),
} as const;

/** The note that goes with every band (§11.1, verbatim). */
export const BAND_NOTE = 'Overhead and above-door signs are mostly seen in seeking mode; their score depends on the visitor share and trigger assumptions.';
