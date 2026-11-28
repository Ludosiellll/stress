/** The room left between the line and the top edge of the tab bar, px. */
const GAP = 12;

/**
 * Scrolls the page so that `element`, a line that has just appeared, stands in the window and clear of the tab bar fixed
 * over its bottom (review A5, Minor 1). Two steps: into the window («nearest» — a line below the fold comes to the
 * window's bottom edge, a line above it to the top), then up by what the tab bar still covers, measured from the bar's
 * own top edge. Not by a `scroll-margin`: browsers differ in whether «nearest» honours the margin of an element that is
 * already in the window, only covered — the browser of CI did not, and a phone's web view can be either.
 * Nothing happens where there is no `scrollIntoView` (a test DOM) or no tab bar (the laptop never calls this).
 */
export function revealAboveTabs(element: Element | null): void {
  if (element === null || typeof element.scrollIntoView !== 'function') return;
  element.scrollIntoView({ block: 'nearest' });
  const bar = document.querySelector('.tabbar');
  if (bar === null) return;
  const covered = element.getBoundingClientRect().bottom - (bar.getBoundingClientRect().top - GAP);
  if (covered > 0) window.scrollBy({ top: covered, behavior: 'instant' });
}
