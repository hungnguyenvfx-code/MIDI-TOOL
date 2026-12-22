import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** One delayed hint for the toolbar, rendered outside any clipping containers. */
export default function Toolbar({ children }: { children: ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const target = useRef<HTMLElement | null>(null);
  const [hint, setHint] = useState<{ text: string; x: number; y: number }>();
  function hide() {
    clearTimeout(timer.current);
    target.current?.removeAttribute('aria-describedby');
    target.current = null;
    setHint(undefined);
  }
  function queue(element: HTMLElement | null) {
    if (element === target.current) return;
    hide();
    if (!element) return;
    target.current = element;
    timer.current = setTimeout(() => {
      if (!element.isConnected) return;
      const rect = element.getBoundingClientRect();
      element.setAttribute('aria-describedby', 'toolbar-hint');
      setHint({ text: element.dataset.tooltip ?? '', x: Math.max(160, Math.min(window.innerWidth - 160, rect.left + rect.width / 2)), y: rect.bottom + 9 });
    }, 1000);
  }
  useEffect(() => {
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    return () => { clearTimeout(timer.current); target.current?.removeAttribute('aria-describedby'); window.removeEventListener('blur', hide); window.removeEventListener('resize', hide); };
  }, []);
  return <>
    <header className="topbar" onPointerOver={event => queue((event.target as Element).closest<HTMLElement>('[data-tooltip]'))}
      onPointerLeave={hide} onPointerDown={hide}
      onFocus={event => queue((event.target as Element).closest<HTMLElement>('[data-tooltip]'))}
      onBlur={hide} onKeyDown={event => { if (event.key === 'Escape') hide(); }}>
      {children}
    </header>
    {hint && createPortal(<div id="toolbar-hint" role="tooltip" className="toolbar-tooltip" style={{ left: hint.x, top: hint.y }}>{hint.text}</div>, document.body)}
  </>;
}
