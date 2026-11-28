import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealAboveTabs } from './reveal';

/**
 * The line a save or a restore leaves on the phone is brought clear of the tab bar by measuring, not by a scroll margin:
 * the browser of CI left a line that was already in the window, only covered by the bar, where it was («nearest» with a
 * margin), a newer one moved it. Here the browser's own scroll does nothing at all, as in that case.
 */

const rect = (top: number, bottom: number): DOMRect => ({ top, bottom, left: 0, right: 360, width: 360, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });

function page(lineBottom: number, barTop: number | null): { line: HTMLElement; into: ReturnType<typeof vi.fn>; by: ReturnType<typeof vi.fn> } {
  document.body.innerHTML = barTop === null ? '<p id="line">строка</p>' : '<p id="line">строка</p><nav class="tabbar"></nav>';
  const line = document.querySelector<HTMLElement>('#line');
  if (line === null) throw new Error('no line');
  const into = vi.fn();
  line.scrollIntoView = into;
  line.getBoundingClientRect = () => rect(lineBottom - 60, lineBottom);
  const bar = document.querySelector<HTMLElement>('.tabbar');
  if (bar !== null && barTop !== null) bar.getBoundingClientRect = () => rect(barTop, barTop + 56);
  const by = vi.fn();
  vi.stubGlobal('scrollBy', by);
  return { line, into, by };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('revealAboveTabs', () => {
  it('a line in the window but under the tab bar goes up by what the bar covers, plus the gap', () => {
    // CI's numbers: the line ends at 636 in a window of 640, the tab bar starts at 584.
    const { line, into, by } = page(636, 584);
    revealAboveTabs(line);
    expect(into).toHaveBeenCalledWith({ block: 'nearest' });
    expect(by).toHaveBeenCalledTimes(1);
    expect(by).toHaveBeenCalledWith({ top: 636 - (584 - 12), behavior: 'instant' });
  });

  it('a line already clear of the bar is left where it is', () => {
    const { line, by } = page(572, 584);
    revealAboveTabs(line);
    expect(by).not.toHaveBeenCalled();
  });

  it('a line that only touches the gap goes up by that much', () => {
    const { line, by } = page(580, 584);
    revealAboveTabs(line);
    expect(by).toHaveBeenCalledWith({ top: 8, behavior: 'instant' });
  });

  it('with no tab bar on the page only the browser\'s own scroll runs', () => {
    const { line, into, by } = page(636, null);
    revealAboveTabs(line);
    expect(into).toHaveBeenCalledTimes(1);
    expect(by).not.toHaveBeenCalled();
  });

  it('nothing happens without an element, or where the DOM has no scrollIntoView', () => {
    const { line, by } = page(636, 584);
    revealAboveTabs(null);
    Reflect.deleteProperty(line, 'scrollIntoView');
    // jsdom has no scrollIntoView of its own.
    expect(typeof line.scrollIntoView).not.toBe('function');
    revealAboveTabs(line);
    expect(by).not.toHaveBeenCalled();
  });
});
