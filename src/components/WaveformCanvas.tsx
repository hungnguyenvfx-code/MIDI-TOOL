import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AudioReference } from '../types';
import { loadAudioData, type DecodedAudio } from '../lib/audioData';
import { drawWaveform } from '../lib/waveform';
import type { HorizontalViewport } from '../lib/horizontalViewport';

export default function WaveformCanvas({ audio, height = 96, viewport }: {
  audio: AudioReference; height?: number; viewport: HorizontalViewport;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<DecodedAudio>();
  const [error, setError] = useState(false);
  const [overlay, setOverlay] = useState<Element | null>(null);
  useLayoutEffect(() => {
    setOverlay(wrapRef.current!.closest('.timeline-wrap')!.querySelector('.timeline-waveform-overlay'));
  }, []);
  useEffect(() => {
    let cancelled = false; setData(undefined); setError(false);
    loadAudioData(audio.sourceUrl).then(loaded => { if (!cancelled) setData(loaded); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [audio.sourceUrl]);
  useLayoutEffect(() => {
    if (!data || !overlay) return;
    const wrap = wrapRef.current!, canvas = canvasRef.current!;
    const scroller = wrap.closest('.timeline-scroll') as HTMLElement;
    let previous = '';
    function draw() {
      const rect = wrap.getBoundingClientRect(), view = scroller.getBoundingClientRect();
      const left = Math.max(0, view.left - rect.left);
      const right = Math.min(rect.width, view.left + scroller.clientWidth - rect.left);
      if (right <= left || rect.bottom < view.top || rect.top > view.top + scroller.clientHeight) {
        canvas.style.display = 'none'; previous = ''; return;
      }
      canvas.style.display = 'block';
      canvas.style.left = `${Math.max(0, rect.left - view.left)}px`;
      canvas.style.top = `${rect.top - view.top}px`;
      const signature = [left, right, rect.width, height, devicePixelRatio].join(':');
      if (signature === previous) return;
      previous = signature;
      drawWaveform(canvas, data!.buffer, data!.waveform, right - left, height,
        left / rect.width, right / rect.width, '#37cf7d');
    }
    draw();
    const observer = new ResizeObserver(draw); observer.observe(wrap); observer.observe(scroller);
    const unsubscribe = viewport.subscribePaint(draw);
    scroller.addEventListener('scroll', draw, { passive: true });
    return () => { observer.disconnect(); unsubscribe(); scroller.removeEventListener('scroll', draw); };
  }, [data, height, viewport, overlay]);
  return <><div className="waveform-canvas-wrap" ref={wrapRef}>
    {!data && <span className={`audio-waveform-status${error ? ' error' : ''}`}>{error ? 'Could not decode audio' : 'Loading waveform…'}</span>}
  </div>{overlay && createPortal(<canvas className="waveform-canvas" ref={canvasRef} style={{ position: 'absolute', top: 0 }} />, overlay)}</>;
}
