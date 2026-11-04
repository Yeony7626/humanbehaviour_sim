import { useEffect, useRef } from 'react';
import { PixelGuide, type GuideTarget } from '../PixelGuide';
import { HeroCanvas, type HeroCanvasHandle } from './HeroCanvas';
import { drawPixelPerson } from './pixelPeople';
import './landing.css';

export interface LandingPageProps { onOpenStudio: (view?: GuideTarget | 'plan', scene?: string) => void; onOpenPlan: () => void; onConnect?: () => void }
function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d={diagonal ? 'M4 15 15 4M5 4h10v10' : 'M3 10h13m-5-5 5 5-5 5'} /></svg>;
}
function SmallWalkers() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d'); if (!ctx) return;
    ctx.clearRect(0, 0, 180, 110);
    for (let i = 0; i < 3; i++) drawPixelPerson(ctx, 40 + i * 48, 76 - i * 10, i, i / 4, true, 1.65);
  }, []);
  return <canvas ref={canvas} width={180} height={110} aria-hidden="true" />;
}

export function LandingPage({ onOpenStudio, onOpenPlan, onConnect }: LandingPageProps) {
  useEffect(() => { document.title = 'behavior-sim · Your plan. Their day.'; }, []);
  const demo = useRef<HeroCanvasHandle>(null);
  const open = (target: GuideTarget | 'plan' = 'plan') => onOpenStudio(target, 'arch540-a');
  return <div className="landing-page" id="landing-top">
    <a className="landing-skip" href="#landing-content">Skip to the plan</a>
    <header className="landing-navigation"><a className="landing-brand" href="#landing-top" aria-label="behavior-sim home"><span className="landing-brand-mark" aria-hidden="true"><i /><i /><i /></span>behavior-sim</a>
      <nav aria-label="Main"><a href="#landing-about">The idea</a><a href="#hero-demo">Watch the simulation</a><button type="button" className="landing-nav-open" onClick={onOpenPlan}>Open your plan<Arrow diagonal /></button></nav>
    </header>
    <main id="landing-content">
      <section className="landing-hero" aria-labelledby="landing-headline">
        <div className="landing-intro"><h1 id="landing-headline">Your plan.<br />Their day<span className="landing-stop">.</span></h1>
          <p className="landing-lede">Follow the people.<br />Find the plan that works.</p>
          <p className="landing-description">Watch movement, pauses and encounters unfold in your floor plan. Test a change. See what it changes for people.</p>
          <div className="landing-actions"><button type="button" className="landing-primary" onClick={onOpenPlan}>Open your plan<Arrow /></button><button type="button" className="landing-secondary" onClick={() => open()}>Try the example<Arrow /></button></div>
          {onConnect && <button type="button" className="landing-connect" onClick={onConnect}>Connect Rhino / Revit<Arrow diagonal /></button>}
          <div className="landing-guide-wrap" id="studio-guide"><PixelGuide context="landing" onNavigate={open} onFollow={() => demo.current?.followPerson()} /></div>
        </div>
        <HeroCanvas ref={demo} />
      </section>
      <section className="landing-below" id="landing-about"><div><h2>A little guidance.<br />A clearer next move.</h2></div>
        <div className="landing-below-copy"><p>Your guide stays close to the task: open a plan, compare an alternative, or follow a journey.</p><p>Small prompts at the moment you need them. The drawing stays in charge.</p><a href="#studio-guide">Try the studio guide<Arrow /></a></div>
        <div className="landing-mini-walk"><SmallWalkers /><span>A guide, when<br />you need one.</span></div>
      </section>
    </main>
    <footer className="landing-footer"><span>Floor plans, through the people who use them.</span><span>ARCH540 geometry · scripted 8-minute recording · seed 11</span></footer>
  </div>;
}
