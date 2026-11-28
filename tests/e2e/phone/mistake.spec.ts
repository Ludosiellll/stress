import type { Page } from '@playwright/test';
import { shot } from '../fixtures';
import { expect, openPhone, tab, test } from './fixtures';
import { playSetByTouch } from './touch';

/**
 * A mistake and its review on the phone (phone spec §4.9–§4.11, §9 «ошибка»; frames a-pause, a-feedback-wrong,
 * a-feedback-column, a-mistakes): «Счёт на бумаге» from «Упражнения»; «Пауза» on a task; a wrong second task — «Неверно»,
 * the written work, «Дальше»; the result «Верно {n − 1} из {n}», «Ошибки (1)», the flag «Задание с ошибкой?» and
 * «Назад»; the flagged task counted in «Настройки».
 */

test.describe.configure({ timeout: 240_000 });

async function shots(page: Page, name: string): Promise<void> {
  await shot(page, name);
  await page.setViewportSize({ width: 360, height: 640 });
  await shot(page, `${name}-360`);
  await page.setViewportSize({ width: 390, height: 844 });
}

test('«Счёт на бумаге» by touch: the pause, a mistake with its written work, its review and its flag', async ({ page }) => {
  await openPhone(page);
  await tab(page, 'exercises');
  await page.locator('[data-screen="exercises"] [data-exercise="written"]').tap();
  const session = page.locator('.session');
  await expect(session.locator('[data-screen="instruction"]')).toHaveAttribute('data-exercise', 'written');
  await session.locator('[data-screen="instruction"] [data-action="primary"]').tap();

  // «Пауза» on the first task (frame a-pause): the set starts again; «Продолжить» brings a new task.
  const task = session.locator('[data-screen="taskset"][data-phase="task"]');
  await expect(task.locator('[data-action="primary"]')).toBeEnabled();
  // The pause comes by the window's Escape, which the session hears a moment after the screen came up: tap until it shows.
  const pause = session.locator('[data-screen="pause"]');
  await expect(async () => {
    if ((await pause.count()) === 0) await task.locator('[data-action="pause"]').tap({ timeout: 1_000 });
    await expect(pause).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(pause).toContainText('Набор начнётся заново, с новыми заданиями.');
  await expect(pause.locator('[data-action="primary"]')).toHaveText('Продолжить');
  await expect(pause.locator('[data-action="exit"]')).toHaveText('Закончить на сегодня');
  await shots(page, 'phone-a-pause');
  await pause.locator('[data-action="primary"]').tap();

  // The set, the second task wrong: «Неверно», the answers, «В столбик», «Дальше».
  let column = false;
  const played = await playSetByTouch(page, {
    wrongAt: [2],
    onFeedback: async () => {
      const root = session.locator('[data-screen="taskset"][data-phase="feedback"]');
      await expect(root.locator('.fb-title')).toHaveText('Неверно');
      await expect(root.locator('.ans .given')).toBeVisible();
      await expect(root.locator('.ans .fix')).toBeVisible();
      await expect(root.locator('[data-action="primary"]')).toHaveText('Дальше');
      await expect(root.locator('[data-action="pause"]')).toBeVisible();
      await shots(page, 'phone-a-feedback-wrong');
      if ((await root.locator('.sheet-side').count()) > 0) {
        column = true;
        await expect(root.locator('.sheet-side .ask')).toHaveText('В столбик');
        await root.locator('.sheet-side').scrollIntoViewIfNeeded();
        await shots(page, 'phone-a-feedback-column');
      }
    },
  });
  expect(played.length).toBeGreaterThanOrEqual(2);
  expect(column, 'a wrong task of «Счёт на бумаге» shows its written work').toBe(true);

  // The result: «Верно {n − 1} из {n}», «Ошибки (1)» beside the main button.
  const result = session.locator('[data-screen="result"]');
  await expect(result.locator('.keyline')).toHaveText(new RegExp(`^Верно ${String(played.length - 1)} из ${String(played.length)}`, 'u'));
  await expect(result.locator('[data-action="secondary"]')).toHaveText('Ошибки (1)');
  await result.locator('[data-action="secondary"]').tap();

  // The review (frame a-mistakes): the task, the answers, the flag, «Назад».
  const mistakes = session.locator('[data-screen="mistakes"]');
  await expect(mistakes.locator('.err')).toHaveCount(1);
  await expect(mistakes.locator('.err-n')).toHaveText('Задание 2');
  await shots(page, 'phone-a-mistakes');
  await mistakes.getByRole('button', { name: 'Задание с ошибкой?' }).tap();
  await expect(mistakes.locator('.flag.is-done')).toHaveText(/^Отмечено/u);
  await mistakes.locator('[data-action="primary"]').tap();
  await expect(result).toBeVisible();
  await result.locator('[data-action="primary"]').tap();

  // Back on «Упражнения»; «Настройки» counts the flagged task.
  await expect(page.locator('[data-screen="exercises"]')).toBeVisible();
  await tab(page, 'settings');
  await expect(page.getByText('Отмеченные задания: 1')).toBeVisible();
});
