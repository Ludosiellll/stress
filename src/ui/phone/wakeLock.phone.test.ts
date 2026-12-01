import { describe, expect, it, vi } from 'vitest';
import { holdScreenOn, type ScreenFlag } from './wakeLock';

/** The screen kept on during the test (phone spec §4.13, M-R14): the app's window flag, else the Screen Wake Lock. */

interface FakeSentinel {
  released: boolean;
  release: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

function sentinel(): FakeSentinel {
  const s: FakeSentinel = {
    released: false,
    release: vi.fn(() => {
      s.released = true;
      return Promise.resolve();
    }),
  };
  return s;
}

/** A navigator whose wakeLock grants (or, with `fail`, refuses) every request. */
function nav(fail: Error | null = null) {
  const given: FakeSentinel[] = [];
  const request = vi.fn((type: string) => {
    if (type !== 'screen') return Promise.reject(new Error(`type ${type}`));
    if (fail !== null) return Promise.reject(fail);
    const s = sentinel();
    given.push(s);
    return Promise.resolve(s);
  });
  return { n: { wakeLock: { request } } as unknown as Navigator, request, given };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('holdScreenOn (§4.13)', () => {
  it('asks the Screen Wake Lock for the screen; the release releases it, once', async () => {
    const { n, request, given } = nav();
    const log = vi.fn();
    const release = holdScreenOn(n, { native: null, log });
    expect(request).toHaveBeenCalledWith('screen');
    await flush();
    expect(given).toHaveLength(1);
    release();
    release();
    expect(given[0]?.release).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
  });

  it('shown again while the first request is still open: no second request, the one lock is let go at the release', async () => {
    const { n, request, given } = nav();
    const release = holdScreenOn(n, { native: null, doc: document });
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(1);
    await flush();
    expect(given).toHaveLength(1);
    release();
    expect(given[0]?.release).toHaveBeenCalledTimes(1);
  });

  it('a release before the lock came lets it go as soon as it comes', async () => {
    const { n, given } = nav();
    const release = holdScreenOn(n, { native: null });
    release();
    await flush();
    expect(given[0]?.release).toHaveBeenCalledTimes(1);
  });

  it('shown again after the system let it go (a hidden page): asked again; not after the release', async () => {
    const { n, request, given } = nav();
    const release = holdScreenOn(n, { native: null, doc: document });
    await flush();
    (given[0] as FakeSentinel).released = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    release();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('no wakeLock: nothing breaks, one line in the log', () => {
    const log = vi.fn();
    const release = holdScreenOn({} as Navigator, { native: null, log });
    expect(release).not.toThrow();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toBe('Экран может погаснуть во время теста: удержание экрана недоступно');
  });

  it('the line names what the screen is held for: «набора» for a set (0.5.1)', () => {
    const log = vi.fn();
    holdScreenOn({} as Navigator, { native: null, log, during: 'набора' });
    expect(log.mock.calls).toEqual([['Экран может погаснуть во время набора: удержание экрана недоступно']]);
  });

  it('a refused request: nothing breaks, one line in the log, also when asked again', async () => {
    const { n } = nav(new DOMException('not visible', 'NotAllowedError'));
    const log = vi.fn();
    const release = holdScreenOn(n, { native: null, log, doc: document });
    await flush();
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toBe('Экран может погаснуть во время теста: NotAllowedError: not visible');
    expect(release).not.toThrow();
  });

  it('the Android app: the window flag on, off at the release; the Wake Lock is not asked', () => {
    const { n, request } = nav();
    const keepOn = vi.fn<(on: boolean) => void>();
    const release = holdScreenOn(n, { native: { keepOn } });
    expect(keepOn).toHaveBeenCalledWith(true);
    release();
    release();
    expect(keepOn.mock.calls).toEqual([[true], [false]]);
    expect(request).not.toHaveBeenCalled();
  });

  it('the app’s switch, by default, is the one MainActivity put on the window', () => {
    const keepOn = vi.fn<(on: boolean) => void>();
    const native: ScreenFlag = { keepOn };
    window.TrainerScreen = native;
    try {
      holdScreenOn({} as Navigator)();
      expect(keepOn.mock.calls).toEqual([[true], [false]]);
    } finally {
      delete window.TrainerScreen;
    }
  });

  it('a switch that throws: nothing breaks, one line in the log', () => {
    const log = vi.fn();
    const native: ScreenFlag = {
      keepOn: () => {
        throw new Error('gone');
      },
    };
    const release = holdScreenOn({} as Navigator, { native, log });
    expect(release).not.toThrow();
    expect(log.mock.calls).toEqual([['Экран может погаснуть во время теста: Error: gone']]);
  });
});
