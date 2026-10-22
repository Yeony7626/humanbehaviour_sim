// "This view answers: …" (UX loop 1, R2c): one fixed line under the tab bar for every tab, so the description no longer
// lives only in a tooltip. The Flow, Gaze and What-if lines reuse their tooltip text; Design review, Replay and A/B are new.
import { QUESTIONS, type Question } from './design/model';

export const VIEW_ANSWERS = {
  review: 'what this plan does well and badly on four design questions (core and lifts, circulation, amenities, collaboration), each with the change that would help.',
  ab: 'which of two plans works better for the same people on the same days, question by question, and where on the floor the difference comes from.',
  flow: 'where and which way people walk: flow lines, door counts, walker trails, destination ribbons and a time-lapse of the day.',
  replay: 'what one simulated day looks like moment by moment: who is where, queues, crowding and encounters at the time on the clock.',
  gaze: 'where eyes land (G: floor and walls with their heights, for signage) and who is seen (E: which desks and rooms sit in passers\' view, for privacy).',
  whatif: 'what changes if you add or alter a wall, partition, screen or furniture: where eyes land and who is seen, before and after.',
  '2d': 'the plan at true scale, drawn flat: click rooms, doors and pins for their numbers.',
  '3d': 'the same evidence on the levels stacked at true scale: orbit to see how floors and cores relate.',
} as const;

/** The line for a design-review tab: a question tab answers its question. */
export function viewAnswer(view: Question | 'flow' | 'replay' | 'gaze' | 'whatif'): string {
  if (typeof view === 'number') return `${QUESTIONS[view].ask} The answer is drawn on the plan, with the change that would help (${QUESTIONS[view].lever}).`;
  return VIEW_ANSWERS[view];
}
