'use client';

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

export default function MedicineGridPopup({ anchor, children, align = 'start' }: {
  anchor: RefObject<HTMLElement | null>;
  children: ReactNode;
  align?: 'start' | 'end';
}) {
  const popup = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = popup.current;
    const control = anchor.current;
    if (!element || !control) return;
    const grid = control.closest('[data-medicine-grid-scroll]');

    function position() {
      if (!element || !control) return;
      const bounds = control.getBoundingClientRect();
      const clip = grid?.getBoundingClientRect();
      const stickyHeader = grid?.querySelector('thead th')?.getBoundingClientRect();
      const topEdge = Math.max(0, clip?.top ?? 0, stickyHeader?.bottom ?? 0);
      const bottomEdge = Math.min(window.innerHeight, clip?.bottom ?? window.innerHeight);
      const leftEdge = Math.max(0, clip?.left ?? 0);
      const rightEdge = Math.min(window.innerWidth, clip?.right ?? window.innerWidth);
      element.style.visibility = bounds.bottom > topEdge && bounds.top < bottomEdge &&
        bounds.right > leftEdge && bounds.left < rightEdge ? 'visible' : 'hidden';
      const width = Math.min(window.innerWidth - 16, Math.max(256, Math.min(bounds.width, 440)));
      const below = window.innerHeight - bounds.bottom - 12;
      const above = bounds.top - 12;
      const openAbove = below < 180 && above > below;
      const x = align === 'end' ? bounds.right - width : bounds.left;
      element.style.width = `${width}px`;
      element.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
      element.style.top = openAbove ? 'auto' : `${bounds.bottom + 4}px`;
      element.style.bottom = openAbove ? `${window.innerHeight - bounds.top + 4}px` : 'auto';
      element.style.maxHeight = `${Math.max(0, Math.min(288, openAbove ? above : below))}px`;
    }

    position();
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    const observer = new ResizeObserver(position);
    observer.observe(control);
    if (grid) observer.observe(grid);
    return () => {
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      observer.disconnect();
    };
  }, [anchor, align]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div ref={popup} className="fixed z-[100] overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg"
      style={{ visibility: 'hidden' }}>
      {children}
    </div>,
    document.body,
  );
}
