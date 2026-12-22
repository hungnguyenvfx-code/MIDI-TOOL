import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

/** Keep scrubbing through rerenders and when the pointer leaves the ruler. */
export function useTimelineSeek(seek: (clientX: number) => void) {
  const seekRef = useRef(seek);
  seekRef.current = seek;
  const pointer = useRef<number>();
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (pointer.current !== event.pointerId) return;
      if (!(event.buttons & 1)) { pointer.current = undefined; return; }
      event.preventDefault(); seekRef.current(event.clientX);
    };
    const end = () => { pointer.current = undefined; };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
    };
  }, []);
  return (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    pointer.current = event.pointerId;
    seekRef.current(event.clientX);
    if (event.nativeEvent.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
  };
}
