import { readFileSync } from 'node:fs';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import type { NavId } from '../../../src/ui/screenIds';

/**
 * The fixtures of the phone project (phone spec §9): the window is the project's (390 × 844, touch), not the 1280 × 800
 * of the shared fixtures; the console guard is the same. Back, leaving the app and hiding it are the browser's stand-ins
 * of the Android events (window events `trainer:back`, `trainer:left`; `visibilitychange`).
 */

/** The app in e2e mode with shrunk sessions, as the phone. */
export const PHONE_URL = '/?e2e=1&scale=0.02&profile=mobile';

function watchErrors(page: Page, errors: string[]): void {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => {
    errors.push(`pageerror: ${e.message}`);
  });
}

/** Every phone test fails if the page logs a console error or throws an uncaught error. */
export const test = base.extend<{ consoleGuard: string[] }>({
  consoleGuard: [
    async ({ page }, use) => {
      const errors: string[] = [];
      watchErrors(page, errors);
      await use(errors);
      expect(errors, 'console errors and uncaught page errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

declare global {
  interface Window {
    /** How many times the app asked to be left (window event `trainer:left`). */
    __left?: number;
    /** The stand-in of the Screen Wake Lock: how many times it was asked and let go. */
    __wake?: { requests: number; releases: number };
  }
}

/**
 * navigator.wakeLock replaced before the app loads: the browser's own may refuse a headless page. «Как на тесте» and the
 * sets (0.5.1) hold the screen on the phone.
 */
export async function stubWakeLock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const wake = { requests: 0, releases: 0 };
    window.__wake = wake;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: () => {
          wake.requests++;
          const sentinel = {
            released: false,
            release: () => {
              if (!sentinel.released) wake.releases++;
              sentinel.released = true;
              return Promise.resolve();
            },
          };
          return Promise.resolve(sentinel);
        },
      },
    });
  });
}

/** How many times the stand-in was asked and let go; −1 without the stand-in. */
export const wake = (page: Page): Promise<{ requests: number; releases: number }> => page.evaluate(() => window.__wake ?? { requests: -1, releases: -1 });

/** Opens the phone and waits for «Сегодня» with its card; counts the app's requests to be left from then on. */
export async function openPhone(page: Page): Promise<void> {
  await page.goto(PHONE_URL);
  await expect(page.locator('[data-screen="home"] [data-part]').first()).toBeVisible();
  await page.evaluate(() => {
    window.__left = 0;
    window.addEventListener('trainer:left', () => {
      window.__left = (window.__left ?? 0) + 1;
    });
  });
}

/** How many times the app asked to be left since openPhone. */
export function leftCount(page: Page): Promise<number> {
  return page.evaluate(() => window.__left ?? 0);
}

/** Presses the system Back button once. */
export async function back(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('trainer:back'));
  });
}

/**
 * Presses Back until `what` shows: a training screen listens a task after it came up (useKeyDown), so a Back right after
 * it can be lost. Only for a target a further Back leaves as it is (the pause ignores it).
 */
export async function backUntil(page: Page, what: Locator): Promise<void> {
  await expect(async () => {
    await back(page);
    await expect(what).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

/** The app hidden (a call, «Домой», the screen off) and shown again: the page's visibility and its event. */
async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
    Object.defineProperty(document, 'hidden', { value: s === 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}
export const hide = (page: Page): Promise<void> => setVisibility(page, 'hidden');
export const show = (page: Page): Promise<void> => setVisibility(page, 'visible');

/** A tab at the bottom, tapped; waits for its section. */
export async function tab(page: Page, where: NavId): Promise<void> {
  await page.locator(`.tabbar [data-nav="${where}"]`).tap();
  await expect(page.locator(`[data-screen="${where}"]`)).toBeVisible();
}

/** Nothing on the page sticks out sideways: the document is as wide as the window. */
export async function expectNoSideScroll(page: Page, what: string): Promise<void> {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, `${what}: the page is ${String(scroll)} px wide in a ${String(width)} px window`).toBeLessThanOrEqual(width);
}

/**
 * «Сохранить копию данных» on the tab «Настройки» (the phone has no «Дополнительно»); returns the text of the
 * trainer-export-*.json download and goes back to «Сегодня».
 */
export async function phoneExport(page: Page): Promise<string> {
  await tab(page, 'settings');
  const download = page.waitForEvent('download', { predicate: (d) => /^trainer-export-.*\.json$/.test(d.suggestedFilename()) });
  await page.getByRole('button', { name: 'Сохранить копию данных' }).tap();
  const path = await (await download).path();
  await tab(page, 'home');
  return readFileSync(path, 'utf8');
}

/**
 * «Восстановить из копии» on the tab «Настройки»: `text` chosen as the file through the file dialog (in a browser the
 * page's field; the app opens the system picker instead), the preview, «Восстановить», «Готово.»; back on «Сегодня».
 * `preview` and `result`, when given, must match the preview and the result line.
 */
export async function phoneRestore(page: Page, text: string, o: { preview?: RegExp; result?: RegExp } = {}): Promise<void> {
  await tab(page, 'settings');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Восстановить из копии' }).tap();
  await (await chooser).setFiles({ name: 'trainer-export.json', mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
  const preview = page.getByText(/^В файле:/);
  await expect(preview).toBeVisible();
  if (o.preview !== undefined) await expect(preview).toHaveText(o.preview);
  await page.getByRole('button', { name: 'Восстановить', exact: true }).tap();
  const done = page.getByText(/^Готово\./);
  await expect(done).toBeVisible();
  if (o.result !== undefined) await expect(done).toHaveText(o.result);
  await tab(page, 'home');
}
