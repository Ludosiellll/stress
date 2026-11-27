import { expect, test } from '@playwright/test';
import { openApp, playSession } from './bot';
import { E2E_URL, goTo, primary, screenIs, startExercise, test as guarded } from './fixtures';

test('открывается главная страница с заголовком', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Тренажёр отбора' })).toBeVisible();
});

/**
 * The hooks of spec §8.14: every section and every screen of a session carries `data-screen`, and the bot, which knows
 * screens only by it, stops on a session screen that lacks it rather than guess.
 */
guarded('the bot never meets a screen without data-screen', async ({ page }) => {
  await openApp(page, E2E_URL);
  for (const where of ['results', 'exercises', 'settings', 'home'] as const) await goTo(page, where);

  // A free ПЗМР to its end: every screen on the way is one the bot knows.
  await startExercise(page, 'pzmr');
  const screens = await playSession(page);
  expect(screens).not.toContain('unknown');
  expect(screens).toEqual(expect.arrayContaining(['instruction', 'reaction', 'summary', 'done']));
  await primary(page);
  await screenIs(page, 'home');

  // The same session screen without its mark: the bot throws instead of acting on it.
  await startExercise(page, 'pzmr');
  await playSession(page, { stopAt: 'instruction' });
  await page.locator('.session [data-screen="instruction"]').evaluate((el) => { el.removeAttribute('data-screen'); });
  await expect(playSession(page, { timeoutMs: 10_000 })).rejects.toThrow(/unexpected unknown screen/);
});
