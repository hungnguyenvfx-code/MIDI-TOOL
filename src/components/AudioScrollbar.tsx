import { useLayoutEffect, useRef, useState } from 'react';

export function ScrollPosition({ fraction, label }: { fraction: number; label: string }) {
  const value = Math.max(0, Math.min(1, fraction || 0));
  return <div className="scroll-playhead-track" aria-label={label} data-position={value}>
    <span className="scroll-playhead-marker" style={{ left: `calc(${value * 100}% - ${value * 2}px)` }} />
  </div>;
}

export default function AudioScrollbar({ zoom, start, position, onPan }: {
  zoom: number; start: number; position: number; onPan: (start: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const writtenLeft = useRef(0);
  const [width, setWidth] = useState(1);
  useLayoutEffect(() => {
    const element = scroller.current!;
    const measure = () => setWidth(Math.max(1, element.clientWidth));
    measure(); const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Compress very deep zoom into a safe native scrollbar extent. Rendering still
  // uses full sample precision; the DOM never approaches Chromium's layout limit.
  const extent = Math.min(8_000_000, width * zoom);
  useLayoutEffect(() => {
    const element = scroller.current!;
    const left = zoom === 1 ? 0 : start / (1 - 1 / zoom) * (element.scrollWidth - element.clientWidth);
    if (Math.abs(element.scrollLeft - left) > .5) element.scrollLeft = left;
    writtenLeft.current = element.scrollLeft;
  }, [zoom, start, extent, width]);
  return <div className="audio-scrollbar" onPointerDown={event => event.stopPropagation()}>
    <ScrollPosition fraction={position} label="Audio preview scrollbar playhead" />
    <div className="audio-horizontal-scroll" ref={scroller} aria-label="Audio waveform horizontal scroll" onScroll={event => {
      const element = event.currentTarget;
      if (Math.abs(element.scrollLeft - writtenLeft.current) < .5) return;
      writtenLeft.current = element.scrollLeft;
      const max = element.scrollWidth - element.clientWidth;
      const next = max > 0 ? element.scrollLeft / max * (1 - 1 / zoom) : 0;
      if (Math.abs(next - start) > 1e-7) onPan(next);
    }}><div style={{ width: extent, height: 1 }} /></div>
  </div>;
}
