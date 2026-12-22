import { useCallback, useEffect, useRef } from 'react';

// Keep the pressed key as a fallback for wheel drivers that omit modifier flags.
// The wheel handler itself stays on its viewport, so this never redirects input.
export function useZoomWheel() {
  const held = useRef(false);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Alt') {
        event.preventDefault();
        held.current = true;
      }
    };
    const up = (event: KeyboardEvent) => { if (event.key === 'Alt') held.current = false; };
    const reset = () => { held.current = false; };
    const unsubscribe = window.midiTool?.onZoomAlt?.(value => { held.current = value; });
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', reset);
    return () => {
      unsubscribe?.();
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', reset);
    };
  }, []);
  return useCallback((event: WheelEvent) => event.altKey || event.getModifierState('Alt') || held.current, []);
}
