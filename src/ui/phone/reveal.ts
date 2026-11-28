/**
 * Scrolls `element` into the window if it is not in it, so that a line that has just appeared stands above the tab bar
 * fixed at the bottom of the phone (review A5, Minor 1). The room for the tab bar is the element's own
 * `scroll-margin-bottom` (phone.css). Nothing happens where the browser has no `scrollIntoView` (a test DOM).
 */
export function revealAboveTabs(element: Element | null): void {
  if (element === null || typeof element.scrollIntoView !== 'function') return;
  element.scrollIntoView({ block: 'nearest' });
}
