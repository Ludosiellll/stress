import { existsSync, statSync } from 'node:fs';
import { test as base, expect, type Browser, type Locator, type Page } from '@playwright/test';
import type { ExerciseId } from '../../src/engine/types';
import type { ActionId, NavId, ScreenId } from '../../src/ui/screenIds';
import { openApp } from './bot';

/** Collects the page's console errors and uncaught errors into `errors`. */
function watchErrors(page: Page, errors: string[]): void {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => {
    errors.push(`pageerror: ${e.message}`);
  });
}

const VIEWPORT = { width: 1280, height: 800 };

/**
 * Every e2e test fails if the page logs a console error or throws an uncaught error: a broken screen
 * often shows nothing else.
 */
export const test = base.extend<{ consoleGuard: string[] }>({
  viewport: VIEWPORT,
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

/** The app in e2e mode with shrunk sessions. */
export const E2E_URL = '/?e2e=1&scale=0.02';

/**
 * The app in e2e mode in its own browser context (its own empty memory), on Home. Its console errors are
 * collected like `page`'s: check `errors` after `close`.
 */
export async function freshPage(browser: Browser): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  const errors: string[] = [];
  watchErrors(page, errors);
  await openApp(page, E2E_URL);
  return { page, errors, close: () => context.close() };
}

/** Where screenshots go for the visual check (CI uploads them as the e2e-screens artifact). */
const SCREENS_DIR = 'test-results/screens';

/** Saves a screenshot to test-results/screens/<name>.png and checks the file was written. */
export async function shot(page: Page, name: string, fullPage = false): Promise<void> {
  const path = `${SCREENS_DIR}/${name}.png`;
  await page.screenshot({ path, fullPage });
  expect(existsSync(path), path).toBe(true);
  expect(statSync(path).size, path).toBeGreaterThan(1000);
}

/**
 * Presses Escape until `what` shows (a screen by its `data-screen`, or a hint). A session screen listens to keys only
 * while no controller call runs, and from the task after it mounted (useKeyDown attaches its listener in a timeout), so
 * an Escape pressed right after a screen came up can be lost. The press is repeated until `what` is visible, so it
 * must be a screen a further press leaves as it is: the pause menu ignores Escape, the hint of a used-up restart only
 * shows again. Not for the diagnostic restart notice: Escape on it opens the pause over it, so a repeated press would hide
 * it (press once in a running reaction block instead, whose own listener is attached while it plays).
 */
export async function escapeUntil(page: Page, what: Locator): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(what).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

/** Opens the pause menu with Escape and waits for it (escapeUntil the pause screen). */
export function pauseWithEscape(page: Page): Promise<void> {
  return escapeUntil(page, page.locator('[data-screen="pause"]'));
}

/**
 * The hooks of spec §8.14: e2e tests drive the app by `data-screen`, `data-action`, `data-nav` and `data-exercise` only;
 * texts are read to check content, never to find a button or tell a screen.
 */

/** Waits until the screen `id` is on display. */
export async function screenIs(page: Page, id: ScreenId): Promise<void> {
  await expect(page.locator(`[data-screen="${id}"]`)).toBeVisible();
}

/** Clicks the button with `data-action` `id` on the screen on display. */
export async function action(page: Page, id: ActionId): Promise<void> {
  await page.locator(`[data-action="${id}"]`).click();
}

/** Clicks the main action of the screen on display. */
export function primary(page: Page): Promise<void> {
  return action(page, 'primary');
}

/** A section with its navigation item. */
const SECTIONS = ['home', 'results', 'exercises', 'settings'] as const satisfies readonly NavId[];

/**
 * Goes to a section by its item in the top bar (spec §8.1) and waits for it; from any section, in one step. It clicks
 * even when the section is already shown (the click then only keeps it).
 */
export async function goTo(page: Page, where: NavId): Promise<void> {
  await expect(page.locator(SECTIONS.map((id) => `[data-screen="${id}"]`).join(', '))).toBeVisible();
  await page.locator(`[data-nav="${where}"]`).click();
  await screenIs(page, where);
}

/**
 * «Упражнения» in the top bar, then the exercise by its `data-exercise` (a set of «Счёт и логика», or 5 minutes of the
 * others); the session screen comes up. Leaving that session returns to «Упражнения».
 */
export async function startExercise(page: Page, exercise: ExerciseId): Promise<void> {
  await goTo(page, 'exercises');
  await page.locator(`[data-exercise="${exercise}"]`).click();
}

/** A card of «Сегодня» by its `data-part` (spec §8.14). */
export function dayCard(page: Page, part: 'logic' | 'reaction'): Locator {
  return page.locator(`[data-screen="home"] [data-part="${part}"]`);
}

/** From Home: starts the card by its button (the only `data-action` in a card); leaving the session returns to Home. */
export async function startCard(page: Page, part: 'logic' | 'reaction' = 'reaction'): Promise<void> {
  await dayCard(page, part).locator('[data-action]').click();
}

/** On a check day: «Не сегодня — обычная тренировка» (`data-postpone`), and Home shows the training instead. */
export async function postponeCheck(page: Page): Promise<void> {
  const link = dayCard(page, 'reaction').locator('[data-postpone]');
  await link.click();
  await expect(link).toHaveCount(0);
}

/**
 * From Home: the training of the card «Реакция и внимание»; on a day the check is due (the first day of a fresh page) it
 * is put off first.
 */
export async function startTraining(page: Page): Promise<void> {
  await expect(dayCard(page, 'reaction')).toBeVisible();
  if ((await dayCard(page, 'reaction').locator('[data-postpone]').count()) > 0) await postponeCheck(page);
  await startCard(page);
}

/** From Home on a day the check is due (the first day of a fresh page): «Проверка»; leaving it returns to Home. */
export async function startDiagnostic(page: Page): Promise<void> {
  await expect(dayCard(page, 'reaction').locator('[data-postpone]')).toBeVisible();
  await startCard(page);
}

/** Nothing inside the element sticks out sideways: its scrollWidth is within its clientWidth (A-R24). */
export async function expectFitsWidth(element: Locator, what: string): Promise<void> {
  const { scroll, client } = await element.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(scroll, `${what}: scrollWidth ${String(scroll)} px, clientWidth ${String(client)} px`).toBeLessThanOrEqual(client);
}

/** The number of lines the element's text is laid out on (distinct tops of its text boxes). */
export function lineCount(element: Locator): Promise<number> {
  return element.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
}

/**
 * On «Результаты»: opens «Подробнее» (a click on its summary, unless it is open), where the 0.3.0 «Прогресс» lives
 * (spec §7.11, section 6; ruling U-R38), and waits for it.
 */
export async function openProgress(page: Page): Promise<void> {
  const more = page.locator('[data-screen="results"] > details');
  if (!(await more.evaluate((el) => (el as HTMLDetailsElement).open))) await more.locator('summary').click();
  await expect(page.getByRole('region', { name: 'Прогресс' })).toBeVisible();
}

/**
 * The screen on display fits the window without scrolling (spec §9.7 p. 5): neither the page nor the session window
 * (which scrolls on its own, `.session`) holds more than it shows, in either direction.
 */
export async function expectFitsViewport(page: Page, what: string): Promise<void> {
  const { size, over } = await page.evaluate(() => {
    const boxes = [document.documentElement, ...document.querySelectorAll<HTMLElement>('.session')];
    return {
      size: `${String(window.innerWidth)}×${String(window.innerHeight)}`,
      over: boxes
        .filter((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
        .map((el) => `${el.tagName.toLowerCase()}: ${String(el.scrollWidth)}×${String(el.scrollHeight)} in ${String(el.clientWidth)}×${String(el.clientHeight)}`),
    };
  });
  expect(over, `${what} fits the ${size} window without scrolling`).toEqual([]);
}

/** The world of the screen on display (`data-world` on `<html>`, spec §9.1, §8.14): the notebook or the device. */
export async function expectWorld(page: Page, world: 'paper' | 'device', what = 'the screen'): Promise<void> {
  await expect(page.locator('html'), `${what} is in the ${world} world`).toHaveAttribute('data-world', world);
}
