import { type RefObject, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { HorizontalViewport } from '../lib/horizontalViewport';
import { showSectionLabel } from '../lib/sections';

export function useViewportWidth(ref: RefObject<HTMLDivElement>, enabled = true) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    const update = () => setWidth(element.clientWidth);
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [ref, enabled]);
  return width;
}

interface SectionLabelProps {
  noteId: string;
  name: string;
  left: number;
  width: number;
  top: number;
  zoom: number;
  viewport: HorizontalViewport;
  viewportWidth: number;
}

export default function SectionLabel({ noteId, name, left, width, top, zoom, viewport, viewportWidth }: SectionLabelProps) {
  useSyncExternalStore(viewport.subscribe, viewport.getSnapshot);
  const scrollLeft = viewport.contentScrollLeft(viewportWidth);
  // Anchor to the visible note end, even when the actual end is offscreen.
  const start = Math.max(left + 4, scrollLeft + 4);
  const end = Math.min(left + width - 4, scrollLeft + viewportWidth - 8);
  const visibleWidth = end - start;
  if (!showSectionLabel(name, visibleWidth, zoom)) return null;
  return (
    <span className="section-label" data-note-id={noteId} style={{ left: start, top, width: visibleWidth }}>
      {name}
    </span>
  );
}
