/**
 * The one seam of the phone (phone spec §3.3, decision M-R18): the system Back button in a training, «Пауза» and the app
 * hidden all send the window the Escape the laptop key sends, so the session and Session.tsx stay as they are.
 */
export function pressEscape(): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
}
