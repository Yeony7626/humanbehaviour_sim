import { useEffect, useRef } from 'react';
import { drawPixelPerson } from '../landing/pixelPeople';
import { useReducedMotion } from './useReducedMotion';

export function PixelPerson({ id, moving = false }: { id: number; moving?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    let frame = 0;
    const animate = moving && !reducedMotion;
    const paint = () => { ctx.clearRect(0, 0, 72, 72); drawPixelPerson(ctx, 36, 62, id, frame++ / 4, animate, 3.3); };
    paint();
    const timer = animate ? window.setInterval(paint, 200) : undefined;
    return () => window.clearInterval(timer);
  }, [id, moving, reducedMotion]);
  return <canvas ref={ref} width={72} height={72} className="persona-pixel" aria-hidden="true" />;
}
