import { useEffect, useRef } from 'react';

export default function VolumeKnob({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const drag = useRef<{ id: number; y: number; value: number }>();
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const start = drag.current;
      if (start?.id === event.pointerId) onChange(Math.max(0, Math.min(100, Math.round(start.value + (start.y - event.clientY) * (event.shiftKey ? .2 : 1)))));
    };
    const end = () => { drag.current = undefined; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
    };
  }, [onChange]);
  const change = (next: number) => onChange(Math.max(0, Math.min(100, Math.round(next))));
  return <div className="metronome-volume">
    <div className="metronome-volume-knob" role="slider" tabIndex={0} aria-label="Metronome volume"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`${value}%`}
      data-tooltip={`Metronome volume: ${value}%\nDrag up/down · Shift: fine adjustment\nDouble-click: reset to 75% · Arrow keys: adjust`}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
        drag.current = { id: event.pointerId, y: event.clientY, value };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerUp={event => {
        drag.current = undefined;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => { drag.current = undefined; }}
      onLostPointerCapture={() => { drag.current = undefined; }}
      onDoubleClick={() => change(75)}
      onKeyDown={event => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        change(event.key === 'Home' ? 0 : event.key === 'End' ? 100 : value + (['ArrowUp', 'ArrowRight'].includes(event.key) ? 1 : -1) * (event.shiftKey ? 1 : 5));
      }}>
      <svg width="28" height="28" viewBox="0 0 40 40" aria-hidden="true">
        <path className="knob-track" d="M 7.98 32.02 A 17 17 0 1 1 32.02 32.02" pathLength="100" />
        <path className="knob-level" d="M 7.98 32.02 A 17 17 0 1 1 32.02 32.02" pathLength="100" strokeDasharray={`${value} 100`} />
        <circle className="knob-dial" cx="20" cy="20" r="13" />
        <path className="knob-pointer" d="M 20 20 L 20 9" transform={`rotate(${-135 + value * 2.7} 20 20)`} />
      </svg>
    </div>
    <output aria-hidden="true">{value}%</output>
  </div>;
}
