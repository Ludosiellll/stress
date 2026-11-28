import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakePlatform } from '../testing/fakePlatform';
import { bootstrap, fontsLoaded, FONTS_WAIT_MS } from './bootstrap';

/** A document whose fonts become ready when `ready` settles. */
const withFonts = (ready: Promise<unknown>): Pick<Document, 'fonts'> => ({ fonts: { ready } as FontFaceSet });

/** Whether `p` has settled after the pending timers and microtasks up to now. */
async function settled(p: Promise<unknown>): Promise<boolean> {
  let done = false;
  void p.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'fonts');
});

describe('fontsLoaded (spec §13.1)', () => {
  it('resolves once the fonts in use are loaded', async () => {
    vi.useFakeTimers();
    let load!: () => void;
    const p = fontsLoaded(withFonts(new Promise<void>((r) => (load = r))));
    expect(await settled(p)).toBe(false);
    load();
    expect(await settled(p)).toBe(true);
  });

  it('waits no longer than 1 s', async () => {
    vi.useFakeTimers();
    expect(FONTS_WAIT_MS).toBe(1000);
    const p = fontsLoaded(withFonts(new Promise<void>(() => undefined)));
    await vi.advanceTimersByTimeAsync(FONTS_WAIT_MS - 1);
    expect(await settled(p)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled(p)).toBe(true);
  });

  it('a font that failed to load does not stop the start', async () => {
    vi.useFakeTimers();
    expect(await settled(fontsLoaded(withFonts(Promise.reject(new Error('нет файла')))))).toBe(true);
  });

  it('without the Font Loading API there is nothing to wait for', async () => {
    vi.useFakeTimers();
    expect(await settled(fontsLoaded({} as Pick<Document, 'fonts'>))).toBe(true);
  });
});

describe('bootstrap', () => {
  it('opens the repository once the fonts are loaded, at most 1 s later', async () => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'fonts', { value: { ready: new Promise<void>(() => undefined) }, configurable: true });
    const started = bootstrap(createFakePlatform());
    expect(await settled(started)).toBe(false);
    await vi.advanceTimersByTimeAsync(FONTS_WAIT_MS);
    expect(await settled(started)).toBe(true);
  });
});
