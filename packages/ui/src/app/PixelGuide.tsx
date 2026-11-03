import { useEffect, useId, useRef, useState } from 'react';
import { drawPixelPerson } from './landing/pixelPeople';
import './pixel-guide.css';

export type GuideTarget = 'diagnosis' | 'ab' | 'replay';
export type GuideContext = 'landing' | 'review' | 'compare' | 'replay';
export interface PixelGuideProps {
  context: GuideContext;
  onNavigate: (target: GuideTarget) => void;
  onFollow?: () => void;
}
type Task = 'explore' | 'compare' | 'replay';
const initialTask = (context: GuideContext): Task => context === 'compare' ? 'compare' : context === 'replay' ? 'replay' : 'explore';

/** A small task navigator. Its prompts are authored UI copy, not generated advice. */
export function PixelGuide({ context, onNavigate, onFollow }: PixelGuideProps) {
  const [task, setTask] = useState<Task>(() => initialTask(context));
  const mascot = useRef<HTMLCanvasElement>(null), answer = useId();
  useEffect(() => setTask(initialTask(context)), [context]);
  useEffect(() => {
    const canvas = mascot.current, ctx = canvas?.getContext('2d');
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPixelPerson(ctx, 34, 40, 1, 0, false, 2.2);
  }, []);
  const follow = task === 'explore' && !!onFollow;
  const copy = task === 'compare'
    ? context === 'compare' ? 'Look for the trade-off. Check what gets easier in B and what gets harder before choosing a move.'
      : 'Compare two plans under the same scenario. Start with the spatial trade-off, then inspect its evidence.'
    : task === 'replay'
      ? context === 'replay' ? 'Pause at a busy moment. Follow one journey to see where the layout helps or gets in the way.'
        : 'Open Replay to pause the simulation, follow a person and inspect the routes people take.'
      : follow && context === 'review' ? 'Locate the selected finding on the plan. Take a closer look before testing a design move.'
        : follow ? 'Pick someone on the plan. Follow their journey to see where the layout takes them.'
        : 'Start with one finding. Locate it on the plan, then explore a design move.';
  const label = task === 'compare' ? 'Compare plans' : task === 'replay' ? 'Open replay'
    : follow && context === 'review' ? 'Show me the area' : follow ? 'Follow a person' : 'Review this plan';
  const activate = () => {
    if (follow) onFollow?.();
    else onNavigate(task === 'compare' ? 'ab' : task === 'replay' ? 'replay' : 'diagnosis');
  };
  return <section className="pixel-guide" data-task={task} aria-label="Studio guide">
    <div className="pixel-guide-heading"><canvas ref={mascot} width={72} height={48} aria-hidden="true" /><div><strong>Your studio guide</strong><p>{context === 'landing' ? 'Where shall we start?' : 'One move at a time.'}</p></div></div>
    <div className="pixel-guide-options" role="group" aria-label="Choose a guided task">
      {(['explore', 'compare', 'replay'] as const).map(value => <button type="button" key={value} aria-pressed={task === value} aria-controls={answer} onClick={() => setTask(value)}>{value === 'explore' ? 'Explore' : value === 'compare' ? 'Compare' : 'Replay'}</button>)}
    </div>
    <div id={answer} className="pixel-guide-answer" aria-live="polite"><p>{copy}</p><button type="button" onClick={activate}>{label}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13m-5-5 5 5-5 5" /></svg></button></div>
  </section>;
}
