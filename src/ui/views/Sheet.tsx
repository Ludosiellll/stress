import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** The notebook cell (spec §9.5): every height on the sheet is a whole number of cells. */
export const CELL_PX = 24;
/** A block whose own line height is not the cell's (the task text, 22 / 32): its height is rounded up to whole cells. */
export const SNAP_CLASS = 'snap';

/** Rounds the height of every snapped block up to whole cells, from its natural height. */
function snap(sheet: HTMLElement): void {
  for (const block of sheet.querySelectorAll<HTMLElement>(`.${SNAP_CLASS}`)) {
    block.style.minHeight = '';
    const cells = Math.ceil(block.offsetHeight / CELL_PX);
    block.style.minHeight = cells > 0 ? `${String(cells * CELL_PX)}px` : '';
  }
}

export interface SheetProps {
  children: ReactNode;
  /** More classes: `is-task` (a hint row closes the sheet), `has-note` (the solution hangs under it), `has-side`. */
  className?: string | undefined;
}

/**
 * A squared sheet (spec §9.5, mockup `.sheet`): the surface with the 24 px cells, paddings 23 / 47 / 47 px that make one
 * and two cells with the 1 px border. No red margin line. The blocks of text marked `snap` are padded at the bottom to a
 * whole number of cells after every render and whenever the sheet changes size (a font arriving, a narrower window).
 */
export default function Sheet({ children, className }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current !== null) snap(ref.current);
  });
  useLayoutEffect(() => {
    const sheet = ref.current;
    if (sheet === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      snap(sheet);
    });
    observer.observe(sheet);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className={className === undefined ? 'sheet' : `sheet ${className}`}>
      {children}
    </div>
  );
}
