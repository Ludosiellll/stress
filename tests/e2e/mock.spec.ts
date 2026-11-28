import type { Page } from '@playwright/test';
import { historyBundle, openApp, playMock, playSession, pressUntil, restoreBundle } from './bot';
import { dayCard, E2E_URL, expect, expectWorld, goTo, screenIs, startExercise, test } from './fixtures';

/**
 * «Как на тесте» under the e2e scale (spec §12.5, E4 and E5; §5.3, §5.5, §5.7, §8.8, §8.9): twelve tasks, a limit of one
 * minute.
 */

test.describe.configure({ timeout: 240_000 });

/** Presses `key` until the screen `id` is up: a screen listens from the task after it is drawn (useKeyDown). */
async function pressUntilScreen(page: Page, key: string, id: string): Promise<void> {
  const target = page.locator(`[data-screen="${id}"]`);
  await pressUntil(page, key, () => target.isVisible());
}

/** The cells of the rows of «Счёт и логика» in «Результаты», row by row (§7.11). */
async function setRows(page: Page): Promise<string[][]> {
  await goTo(page, 'results');
  const rows = page.getByRole('region', { name: 'Счёт и логика' }).locator('button[data-exercise]');
  await expect(rows).toHaveCount(9);
  const cells: string[][] = [];
  for (const row of await rows.all()) cells.push((await row.locator('span').allInnerTexts()).map((t) => t.trim()));
  return cells;
}

test('«Как на тесте» on its day: the start screen, twelve tasks — a skipped one comes back, one left blank —, «Закончить», the result with its level and scale, the mistakes; the card done, the sets untouched; the second test compares', async ({ page }) => {
  await openApp(page, E2E_URL);
  // A set of «Устный счёт» today, so that «Счёт и логика» in «Результаты» has a row with numbers to keep.
  await startExercise(page, 'mental');
  await playSession(page);
  await screenIs(page, 'exercises');
  // Card 1 finished on the last two days: the test is due today (§5.7), card 1 is «Как на тесте».
  await goTo(page, 'home');
  await restoreBundle(page, await historyBundle(page, { sessions: [{ daysAgo: 2, kind: 'logic' }, { daysAgo: 1, kind: 'logic' }] }));
  const before = await setRows(page);
  expect(before.find((r) => r[0] === 'Устный счёт')?.[1]).toMatch(/^\d+ из \d+$/u);
  await goTo(page, 'home');
  const logic = dayCard(page, 'logic');
  await expect(logic.locator('h2')).toHaveText('Как на тесте');
  await expect(logic).toHaveAttribute('data-state', 'todo');

  // Enter on «Сегодня»: the start screen of the test, in the notebook, no computer check (§8.9).
  await pressUntilScreen(page, 'Enter', 'intro');
  await expectWorld(page, 'paper', 'the start screen');
  await expect(page.locator('.session [data-screen="intro"] li')).toHaveCount(4);
  await pressUntilScreen(page, 'Enter', 'mock');
  await expectWorld(page, 'paper', 'the test');
  const mock = page.locator('.session [data-screen="mock"]');
  await expect(mock.locator('.strip-cell')).toHaveCount(12);
  await expect(mock).toHaveAttribute('data-item', '1');
  // Space skips task 1: its cell gets the dot of «вернуться», task 2 comes.
  await pressUntil(page, ' ', () => mock.getAttribute('data-item').then((i) => i === '2'));
  await expect(mock.locator('.strip-cell').first()).toHaveAttribute('data-state', 'skipped');
  // The rest by Enter, task 3 wrong, task 7 skipped every time; Enter brings task 1 back round and it is answered;
  // «Закончить» asks about the one task left without an answer, and its «Закончить» ends the test.
  const kinds = await playMock(page, { wrongAt: [3], leaveBlank: [7] });
  expect(kinds).toHaveLength(11);

  // The result (§5.5): «{x} из 12» without a past test, the level in words, the scale with its accessible name, two or
  // three tips, the counts by the button, the line about the figures.
  const result = page.locator('.session [data-screen="mock-result"]');
  await expectWorld(page, 'paper', 'the result of the test');
  await expect(result.locator('.keyline')).toHaveText('10 из 12');
  // Under the e2e scale the level is that of round(10 · 50 / 12) = 42 (§5.4).
  await expect(result.locator('.verdict')).toHaveText('Высокий');
  await expect(result.getByRole('img', { name: 'Уровень: высокий, 10 баллов. Цель — 25 и больше.' })).toBeVisible();
  const tips = await result.locator('.dash li').count();
  expect(tips).toBeGreaterThanOrEqual(2);
  expect(tips).toBeLessThanOrEqual(3);
  await expect(result.locator('.btn-row .dim')).toHaveText('1 неверный, 1 без ответа');
  await expect(result.locator('.figures')).toHaveText('В настоящем тесте есть 4 задания с фигурами. Здесь вместо них 2 задания на внимание и 2 ряда.');

  // «Разобрать ошибки» (Enter): the wrong task with its answer struck out and the one left blank with «—» (§8.8); Enter
  // goes to «Сегодня».
  await pressUntilScreen(page, 'Enter', 'mistakes');
  const mistakes = page.locator('.session [data-screen="mistakes"]');
  await expect(mistakes.locator('.err-n')).toHaveText(['Задание 3', 'Задание 7']);
  await expect(mistakes.locator('.err').nth(1).locator('.given')).toHaveText('—');
  await expect(mistakes.locator('.err').first().locator('.given')).not.toHaveText('—');
  await pressUntilScreen(page, 'Enter', 'home');

  // The card of the day is done with the line of the score; the rows of «Счёт и логика» are as they were: the test feeds
  // no rating, pace or usual of the sets (§5.6).
  await expect(logic).toHaveAttribute('data-state', 'done');
  await expect(logic.locator('.done')).toHaveText('Сделано · 10 из 12 · уровень высокий');
  expect(await setRows(page)).toEqual(before);
  await expect(page.getByRole('region', { name: 'Как на тесте' }).locator('.mock-last')).toHaveText('Последний раз: 10 из 12 — уровень высокий (сегодня)');

  // The second test, from «Упражнения»: its score with the last one, «· в прошлый раз 10».
  await goTo(page, 'exercises');
  await page.locator('[data-exercise="mock"]').click();
  await playSession(page, { stopAt: 'mock-result' });
  await expect(result.locator('.keyline')).toHaveText('12 из 12 · в прошлый раз 10');
});

test('«Как на тесте»: the time runs out — the input closes, the result is shown, the answer typed and not sent counts', async ({ page }) => {
  await page.clock.install();
  await openApp(page, E2E_URL);
  await goTo(page, 'exercises');
  await page.locator('[data-exercise="mock"]').click();
  await pressUntilScreen(page, 'Enter', 'mock');
  const mock = page.locator('.session [data-screen="mock"]');
  // The first task with an answer field (↓ moves on without recording, §5.3); its right answer typed, Enter not pressed.
  await expect(async () => {
    const kind = await mock.getAttribute('data-answer-kind');
    if (kind !== 'number' && kind !== 'letter') await page.keyboard.press('ArrowDown');
    expect(await mock.getAttribute('data-answer-kind')).toMatch(/^(number|letter)$/u);
  }).toPass({ timeout: 10_000 });
  const field = mock.getByRole('textbox', { name: 'Ответ' });
  await expect(field).toBeFocused();
  await field.fill((await mock.getAttribute('data-e2e-answer')) ?? '');
  // Past the limit (one minute under the e2e scale, §5.3), by the page's clock.
  const left = Number(await mock.getAttribute('data-left-ms'));
  expect(left).toBeGreaterThan(0);
  await page.clock.runFor(left + 1_000);
  // The test screen is gone (no more input), the result is there, and the typed answer is the one point.
  const result = page.locator('.session [data-screen="mock-result"]');
  await expect(result).toBeVisible();
  await expect(mock).toHaveCount(0);
  await expect(result.locator('.keyline')).toHaveText('1 из 12');
  await expect(result.locator('.btn-row .dim')).toHaveText('11 без ответа');
});
