import { expect, test } from '@playwright/test';
import { openApp, playSession } from './bot';
import { E2E_URL, goTo, screenIs, startExercise, test as guarded } from './fixtures';

test('открывается главная страница с верхней панелью; название — в заголовке окна', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-screen="home"]')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Разделы' })).toBeVisible();
  await expect(page).toHaveTitle('Тренажёр отбора');
});

/**
 * The hooks of spec §8.14: every section and every screen of a session carries `data-screen`, and the bot, which knows
 * screens only by it, stops on a session screen that lacks it rather than guess.
 */
guarded('the bot never meets a screen without data-screen', async ({ page }) => {
  await openApp(page, E2E_URL);
  for (const where of ['results', 'exercises', 'settings', 'home'] as const) await goTo(page, where);

  // A free ПЗМР to its end: every screen on the way is one the bot knows, and «Готово» on its result returns to
  // «Упражнения» (§7.9).
  await startExercise(page, 'pzmr');
  const screens = await playSession(page);
  expect(screens).not.toContain('unknown');
  expect(screens).toEqual(expect.arrayContaining(['instruction', 'reaction', 'result', 'exercises']));
  await screenIs(page, 'exercises');

  // The same session screen without its mark: the bot throws instead of acting on it.
  await startExercise(page, 'pzmr');
  await playSession(page, { stopAt: 'instruction' });
  await page.locator('.session [data-screen="instruction"]').evaluate((el) => { el.removeAttribute('data-screen'); });
  await expect(playSession(page, { timeoutMs: 10_000 })).rejects.toThrow(/unexpected unknown screen/);
});

/** The bundled fonts and their licence texts are part of the build (spec §9.4, decision 34): no network is needed. */
guarded('the build ships the three fonts and their OFL licence texts', async ({ page, request }) => {
  for (const file of ['golos-text-OFL.txt', 'ibm-plex-mono-OFL.txt', 'caveat-OFL.txt']) {
    const response = await request.get(`/licenses/${file}`);
    expect(response.status(), file).toBe(200);
    expect(await response.text(), file).toMatch(/SIL Open Font License, Version 1\.1/i);
  }
  // Home is drawn in the interface font, loaded from the app's own files.
  await openApp(page, E2E_URL);
  const golos = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.family.replace(/["']/g, '') === 'Golos Text' && f.status === 'loaded').length;
  });
  expect(golos).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.fonts.check('400 18px "Golos Text"', 'Сегодня'))).toBe(true);
});
