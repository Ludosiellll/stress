/** The set screen in the session window: the one place an Escape of the phone can drop or keep a task. */
const SET_SCREEN = '.session [data-screen="taskset"]';

/** What an Escape was last sent on: the set screen on display then, and its state (phase, self-advance, heading). */
let last: { root: Element; state: string } | null = null;

const stateOf = (root: Element): string =>
  [root.getAttribute('data-phase'), root.hasAttribute('data-auto') ? 'auto' : '', root.querySelector('h2')?.textContent ?? ''].join('|');

/**
 * The one seam of the phone (phone spec §3.3, decision M-R18): the system Back button in a training, «Пауза» and the app
 * hidden all send the window the Escape the laptop key sends, so the session and Session.tsx stay as they are.
 */
export function pressEscape(): void {
  const root = document.querySelector(SET_SCREEN);
  const sent = root === null ? null : { root, state: stateOf(root) };
  last = sent;
  // Only events of the same moment count as one: a later one finds `last` cleared.
  setTimeout(() => {
    if (last === sent) last = null;
  }, 0);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
}

/**
 * An Escape was sent at this same moment on the set screen on display, and the screen has not changed since: the session
 * is taking it (Back and the app hidden at the same moment send one Escape, not two). A press of the learner's own is
 * never held back by it (only the hidden app asks), and a later event is never held back either.
 */
export function escapedAlready(): boolean {
  const root = document.querySelector(SET_SCREEN);
  return root !== null && last !== null && last.root === root && last.state === stateOf(root);
}
