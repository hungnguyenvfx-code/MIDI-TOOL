import { useLayoutEffect, useRef } from 'react';
import type { VoiceActivity } from '../types';
import type { HorizontalViewport } from '../lib/horizontalViewport';

export default function VoiceActivityPlot({activity,from,pixelsPerSecond,viewport}: {activity:VoiceActivity;from:number;pixelsPerSecond:number;viewport:HorizontalViewport}) {
  const ref=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const canvas=ref.current!, parent=canvas.parentElement!;
    const draw=()=>{
      const {width,height}=parent.getBoundingClientRect(), dpr=window.devicePixelRatio||1;
      canvas.width=Math.max(1,Math.round(width*dpr));canvas.height=Math.max(1,Math.round(height*dpr));
      canvas.style.width=`${width}px`;canvas.style.height=`${height}px`;
      const ctx=canvas.getContext('2d')!;ctx.scale(dpr,dpr);ctx.clearRect(0,0,width,height);
      const bottom=height-8, top=25, range=Math.max(1,bottom-top);
      ctx.fillStyle='#bb85ea66';ctx.strokeStyle='#d6a0ff';ctx.beginPath();ctx.moveTo(0,bottom);
      const visibleFrom=from+(viewport.contentScrollLeft(width)-scrollAtMount)/pixelsPerSecond;
      for(let x=0;x<=width;x++) {
        const t=visibleFrom+x/pixelsPerSecond;
        const score=activity.scores[Math.floor(t/activity.hopSeconds)]??0;
        const level=t<0?0:score/(score+activity.threshold);
        ctx.lineTo(x,bottom-level*range);
      }
      ctx.lineTo(width,bottom);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.setLineDash([4,4]);ctx.strokeStyle='#ffffff55';ctx.beginPath();ctx.moveTo(0,bottom-range*.5);ctx.lineTo(width,bottom-range*.5);ctx.stroke();
    };
    const scrollAtMount=viewport.contentScrollLeft(parent.getBoundingClientRect().width);
    draw();const observer=new ResizeObserver(draw);observer.observe(parent);
    const unsubscribe=viewport.subscribePaint(draw);
    return()=>{observer.disconnect();unsubscribe();};
  },[activity,from,pixelsPerSecond,viewport]);
  return <canvas ref={ref} className="band-waveform" aria-label="Estimated voice presence; not a separated audio waveform"/>;
}
