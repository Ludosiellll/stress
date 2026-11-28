import { openApp, openMore, playSession, playTaskSet } from './bot';
import { E2E_URL, expect, expectWorld, goTo, screenIs, startExercise, test } from './fixtures';

/**
 * A set with a mistake (spec §12.5, E3; §8.6, §8.8, §3.9): the feedback of a wrong answer with the right one, the worked
 * solution and the written work; the result counts it; «Ошибки (1)» opens the review; «Задание с ошибкой?» flags the
 * task; «Настройки» counts the flag. The return of the mistake's kind on the next day is not asserted here: no screen hook
 * tells a returning task (ruling U-R49); the review schedule is covered by the unit tests and the simulation.
 */

test.describe.configure({ timeout: 240_000 });

/** What the feedback of the wrong task showed. */
interface WrongSeen {
  given: string;
  right: string;
  steps: string[];
  /** The name of the written work («Запись в столбик: деление»); null: the task has none. */
  column: string | null;
}

test('a set with a mistake: «Счёт на бумаге» wrong at task 2 — the feedback with the solution, «Верно n − 1 из n», «Ошибки (1)», the flag, «Отмеченные задания: 1»', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'written');
  await playSession(page, { stopAt: 'taskset', onScreen: () => expectWorld(page, 'paper') });
  const set = page.locator('.session [data-screen="taskset"]');
  let wrong: WrongSeen | null = null;
  const kinds = await playTaskSet(page, {
    wrongAt: [2],
    onFeedback: async (place) => {
      expect(place).toBe(2);
      await expectWorld(page, 'paper', 'the feedback');
      await expect(set.locator('.fb-live')).toHaveText('Неверно');
      await expect(set.locator('.ans .ask')).toHaveText(['Твой ответ', 'Верный ответ']);
      await expect(set.locator('.note h3')).toHaveText('Решение');
      const steps = await set.locator('.note li').allInnerTexts();
      expect(steps.length, 'the worked solution has its steps').toBeGreaterThan(0);
      const column = set.getByRole('img', { name: /^Запись в столбик: / });
      // Four of the five kinds of «Счёт на бумаге» carry the written work; mixed numbers (an answer with a fraction bar)
      // are solved in fractions (§2.8).
      const answer = (await set.getAttribute('data-e2e-answer')) ?? '';
      await expect(column).toHaveCount(answer.includes('/') ? 0 : 1);
      wrong = {
        given: await set.locator('.ans .given').innerText(),
        right: await set.locator('.ans .fix').innerText(),
        steps,
        column: (await column.count()) > 0 ? await column.getAttribute('aria-label') : null,
      };
    },
  });
  const seen = wrong as WrongSeen | null;
  if (seen === null) throw new Error('the bot met no feedback of a wrong task');
  const n = kinds.length;
  expect(n).toBeGreaterThanOrEqual(2);

  // The result counts the mistake; its second button opens the review (§8.8).
  await playSession(page, { stopAt: 'result', onScreen: () => expectWorld(page, 'paper') });
  const card = page.locator('.session [data-screen="result"]');
  await expect(card).toHaveAttribute('data-exercise', 'written');
  await expect(card.locator(':scope > p')).toContainText([`Верно ${String(n - 1)} из ${String(n)}`]);
  const open = card.locator('[data-action="secondary"]');
  await expect(open).toHaveText('Ошибки (1)');
  await open.click();

  // The review: the exercise, «Ошибки (1)», task 2 with the answer struck out, the right one, the steps and the same
  // written work as the feedback; the screen opens with the focus on its heading.
  const mistakes = page.locator('.session [data-screen="mistakes"]');
  await expect(mistakes).toBeVisible();
  await expectWorld(page, 'paper', 'the review');
  await expect(mistakes.locator('.who')).toHaveText('Счёт на бумаге');
  await expect(mistakes.locator('h1')).toHaveText('Ошибки (1)');
  await expect(mistakes.locator('.err-n')).toHaveText(['Задание 2']);
  await expect(mistakes.locator('.err-ans .given')).toHaveText(seen.given);
  await expect(mistakes.locator('.err-ans .fix')).toHaveText(seen.right);
  const steps = await mistakes.locator('.err .note li').allInnerTexts();
  expect(steps.length).toBeGreaterThan(0);
  // The review leaves out the closing «Ответ: …» line; every step it shows is a step of the feedback.
  for (const step of steps) expect(seen.steps).toContain(step);
  const column = mistakes.getByRole('img', { name: /^Запись в столбик: / });
  if (seen.column === null) await expect(column).toHaveCount(0);
  else await expect(column).toHaveAttribute('aria-label', seen.column);

  // «Задание с ошибкой?» from the keyboard: Tab from the heading reaches it, its Enter flags the task and the review
  // stays open (U-R41).
  await expect(mistakes.locator('h1')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(mistakes.locator('.err button.flag')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(mistakes.locator('.err .flag')).toHaveText('Отмечено. Это задание больше не появится.');
  await screenIs(page, 'mistakes');

  // «Назад» returns to the same result; «Готово» ends the free set on «Упражнения» (§7.9).
  await mistakes.locator('[data-action="primary"]').click();
  await expect(open).toHaveText('Ошибки (1)');
  await playSession(page);
  await screenIs(page, 'exercises');

  // «Настройки» → «Дополнительно» counts the flagged task (§8.11).
  await goTo(page, 'settings');
  await openMore(page);
  await expect(page.locator('[data-screen="settings"]')).toContainText('Отмеченные задания: 1');
});
