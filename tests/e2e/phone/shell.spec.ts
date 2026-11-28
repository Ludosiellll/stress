import type { Page } from '@playwright/test';
import { patternOwner, isPatternId } from '../../../src/engine/types';
import { playSession, pressUntil } from '../bot';
import { shot } from '../fixtures';
import { back, backUntil, expect, expectNoSideScroll, hide, leftCount, openPhone, phoneExport, show, tab, test } from './fixtures';

/**
 * The frame of the phone (phone spec §4.1–§4.5, §5; mockup frames a-today … a-settings): the tabs at the bottom, one card
 * without «Счёт на бумаге», the reduced sections, the system Back button and the app hidden in the middle of a set. Taps
 * for everything a finger does; the sets themselves are played by the bot's keys (an outer keyboard works on the phone).
 */

test.describe.configure({ timeout: 240_000 });

const SECTIONS = ['home', 'results', 'exercises', 'settings'] as const;

/** Screenshots in the phone window (390 × 844) and in the small one (360 × 640). */
async function shots(page: Page, name: string): Promise<void> {
  await shot(page, name);
  await page.setViewportSize({ width: 360, height: 640 });
  await shot(page, `${name}-360`);
  await page.setViewportSize({ width: 390, height: 844 });
}

/** No key badge or key line on the section on screen. */
async function expectNoKeys(page: Page, what: string): Promise<void> {
  await expect(page.locator('main kbd:visible, main .keys-line:visible'), `${what}: no key on screen`).toHaveCount(0);
}

declare global {
  interface Window {
    /** A task of a set came up while the app was hidden (M-R21: never). */
    __taskWhileHidden?: boolean;
  }
}

/**
 * Answers the task on screen right and hides the app inside the 600 ms of «Верно»: the field (or the options) filled from
 * Playwright, then — in one go inside the page, so no round trip eats the 600 ms — the Enter, the wait for the feedback
 * that brings the next task by itself (`data-auto`), and the app hidden. From then on the page records whether a task of
 * a set comes up while the app stays hidden.
 */
async function answerRightThenHide(page: Page): Promise<void> {
  const root = page.locator('.session [data-screen="taskset"][data-phase="task"]');
  const kind = await root.getAttribute('data-answer-kind');
  const answer = (await root.getAttribute('data-e2e-answer')) ?? '';
  const typed = kind !== 'choice' && kind !== 'pick2';
  if (typed) {
    await root.getByRole('textbox', { name: 'Ответ' }).fill(answer);
  } else {
    for (const [i, key] of answer.split(',').entries()) {
      await pressUntil(page, key, () => root.locator('.choices li[aria-checked="true"]').count().then((n) => n === i + 1));
    }
  }
  await page.evaluate(async (inField) => {
    const set = document.querySelector('.session [data-screen="taskset"]');
    if (set === null) throw new Error('no set on screen');
    window.__taskWhileHidden = false;
    new MutationObserver(() => {
      if (document.visibilityState === 'hidden' && document.querySelector('.session [data-screen="taskset"][data-phase="task"]') !== null) window.__taskWhileHidden = true;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
    const target: EventTarget = inField ? (set.querySelector('input') ?? window) : window;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    await new Promise<void>((resolve) => {
      if (set.hasAttribute('data-auto')) resolve();
      else
        new MutationObserver((_, o) => {
          if (set.hasAttribute('data-auto')) {
            o.disconnect();
            resolve();
          }
        }).observe(set, { attributes: true });
    });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, typed);
}

test('the frame: tabs at the bottom, one card, the reduced sections, Back; nothing wider than the screen', async ({ page }) => {
  await openPhone(page);
  await expect(page.locator('html')).toHaveAttribute('data-profile', 'mobile');

  // The tabs stand on the bottom edge, after <main>; no top bar.
  const bar = page.locator('nav.tabbar');
  await expect(bar.locator('[data-nav]')).toHaveText(['Сегодня', 'Результаты', 'Упражнения', 'Настройки']);
  await expect(bar.locator('[aria-current="page"]')).toHaveAttribute('data-nav', 'home');
  const box = await bar.boundingBox();
  expect(box && Math.round(box.y + box.height)).toBe(844);
  await expect(page.locator('header.bar')).toHaveCount(0);

  // «Сегодня» (frame a-today): one card, «Счёт и логика» without «Счёт на бумаге».
  const card = page.locator('[data-screen="home"] [data-part]');
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute('data-part', 'logic');
  await expect(card.locator('.inside b')).toHaveText(['Устный счёт', 'Проценты и дроби', 'Слова', 'Задачи']);
  await expect(page.getByText('Счёт на бумаге')).toHaveCount(0);
  await expect(page.getByText('Реакция и внимание')).toHaveCount(0);
  await expectNoKeys(page, '«Сегодня»');
  await shots(page, 'phone-a-today');

  // «Упражнения» (frame a-exercises): the test on top, the nine of «Счёт и логика», «Счёт на бумаге» needs paper.
  await tab(page, 'exercises');
  await expect(page.locator('[data-screen="exercises"] [data-exercise]')).toHaveCount(10);
  await expect(page.locator('[data-screen="exercises"] [data-exercise]').first()).toHaveAttribute('data-exercise', 'mock');
  await expect(page.locator('[data-exercise="written"]')).toContainText('Нужны бумага и ручка.');
  await expect(page.getByText('Реакция и внимание')).toHaveCount(0);
  await expect(page.getByText('Память', { exact: true })).toHaveCount(0);
  await expectNoKeys(page, '«Упражнения»');
  await shots(page, 'phone-a-exercises');
  await back(page);
  await expect(page.locator('[data-screen="home"]')).toBeVisible();

  // «Результаты» (frame a-results): the test and «Счёт и логика» only.
  await tab(page, 'results');
  await expect(page.locator('[data-screen="results"] h2')).toHaveText(['Как на тесте', 'Счёт и логика']);
  await expect(page.getByText('Первый тест — на третий день тренировок.')).toBeVisible();
  await expect(page.locator('[data-screen="results"] [data-exercise]')).toHaveCount(9);
  await expect(page.locator('[data-screen="results"] details')).toHaveCount(0);
  await expectNoKeys(page, '«Результаты»');
  await page.locator('[data-screen="results"] [data-exercise="percent"]').tap();
  await expect(page.locator('[data-screen="results-exercise"]')).toBeVisible();
  await expect(bar.locator('[aria-current="page"]')).toHaveAttribute('data-nav', 'results');
  await expectNoKeys(page, 'the page of an exercise');
  await back(page);
  await expect(page.locator('[data-screen="results"]')).toBeVisible();
  await back(page);
  await expect(page.locator('[data-screen="home"]')).toBeVisible();

  // «Настройки» (frame a-settings): nothing folded, nothing of the laptop.
  await tab(page, 'settings');
  const settings = page.locator('[data-screen="settings"]');
  await expect(settings.locator('details')).toHaveCount(0);
  for (const text of ['Дата теста', 'Оформление', 'Копия данных', 'Копия — один файл. С ним результаты переходят между телефоном и ноутбуком.', 'Сохранить отчёт об ошибке', 'Лицензии шрифтов']) {
    await expect(settings.getByText(text, { exact: true }), text).toBeVisible();
  }
  for (const text of ['Кнопки', 'Громкость помех', 'Проверка компьютера', 'Менять кнопки по дням']) await expect(settings.getByText(text, { exact: true }), text).toHaveCount(0);
  await expectNoKeys(page, '«Настройки»');
  await shots(page, 'phone-a-settings');
  await back(page);
  await expect(page.locator('[data-screen="home"]')).toBeVisible();

  // Back on «Сегодня» leaves the app; nothing else did.
  expect(await leftCount(page)).toBe(0);
  await back(page);
  await expect.poll(() => leftCount(page)).toBe(1);
  await expect(page.locator('[data-screen="home"]')).toBeVisible();

  // No section is wider than the screen: 360 × 640, 320 × 640 and on its side, 640 × 360.
  for (const size of [{ width: 360, height: 640 }, { width: 320, height: 640 }, { width: 640, height: 360 }]) {
    await page.setViewportSize(size);
    for (const section of SECTIONS) {
      await tab(page, section);
      await expectNoSideScroll(page, `${section} at ${String(size.width)}×${String(size.height)}`);
    }
    await page.locator('.tabbar [data-nav="results"]').tap();
    await page.locator('[data-screen="results"] [data-exercise="problems"]').tap();
    await expect(page.locator('[data-screen="results-exercise"]')).toBeVisible();
    await expectNoSideScroll(page, `the page of an exercise at ${String(size.width)}×${String(size.height)}`);
    // Every tab fits its label, at 320 too.
    const tabs = await page.locator('.tabbar [data-nav]').evaluateAll((els) => els.map((el) => el.scrollWidth <= el.clientWidth));
    expect(tabs, `the tab labels fit at ${String(size.width)}`).toEqual([true, true, true, true]);
  }
});

test('a set: Back pauses; the app hidden drops the task, the pause says the set starts again; the day goes on and is done', async ({ page }) => {
  await openPhone(page);
  const session = page.locator('.session');

  // The card → its rule → Back: the pause; «Продолжить»: the rule again.
  await page.locator('[data-part="logic"] [data-action="primary"]').tap();
  await expect(session.locator('[data-screen="instruction"]')).toHaveAttribute('data-exercise', 'mental');
  await expect(page.locator('nav.tabbar')).toHaveCount(0);
  await backUntil(page, session.locator('[data-screen="pause"]'));
  await session.locator('[data-screen="pause"] [data-action="primary"]').tap();
  await expect(session.locator('[data-screen="instruction"]')).toBeVisible();

  // The first set played to its end; the rule of the second.
  await session.locator('[data-screen="instruction"] [data-action="primary"]').tap();
  await playSession(page, { stopAt: 'instruction' });
  const second = await session.locator('[data-screen="instruction"]').getAttribute('data-exercise');
  expect(second).toBe('percent');

  // The first task of the second set answered right, the app hidden in the 600 ms of «Верно» (M-R21): the next task never
  // starts while hidden, the answer is kept, the pause says so on return.
  await session.locator('[data-screen="instruction"] [data-action="primary"]').tap();
  const task = session.locator('[data-screen="taskset"][data-phase="task"]');
  await expect(task).toBeVisible();
  await expect(task.locator('[data-action="primary"]')).toBeEnabled();
  await answerRightThenHide(page);
  await expect(session.locator('[data-screen="pause"]')).toBeVisible();
  expect(await page.evaluate(() => window.__taskWhileHidden), 'a task came up while the app was hidden').toBe(false);
  await show(page);
  await expect(session.locator('[data-screen="pause"]')).toContainText('Решённые задания сохранены. Дальше — новые.');

  // «Продолжить»: the rest of the set; a task on screen, the app hidden and shown again: the pause, this part starts again.
  await session.locator('[data-screen="pause"] [data-action="primary"]').tap();
  await expect(task).toBeVisible();
  await expect(task.locator('[data-action="primary"]')).toBeEnabled();
  await hide(page);
  await expect(session.locator('[data-screen="pause"]')).toBeVisible();
  await show(page);
  await expect(session.locator('[data-screen="pause"]')).toContainText('Набор начнётся заново, с новыми заданиями.');

  // Leaving there: «Сегодня» says «Продолжить».
  await session.locator('[data-screen="pause"] [data-action="exit"]').tap();
  await expect(page.locator('[data-part="logic"] [data-action="primary"]')).toHaveText(/^Продолжить/);

  // The copy holds the tasks of the first set and the one right answer of the second, not one of the task dropped.
  const bundle = JSON.parse(await phoneExport(page)) as { logicItems: { family: string; correct: boolean }[] };
  const owners = bundle.logicItems.map((i) => (isPatternId(i.family) ? patternOwner(i.family) : i.family));
  expect(owners.filter((o) => o === 'mental').length, `the stored tasks: ${owners.join(', ')}`).toBeGreaterThan(0);
  const kept = bundle.logicItems.filter((i) => isPatternId(i.family) && patternOwner(i.family) === 'percent');
  expect(kept.map((i) => i.correct), `the stored tasks: ${owners.join(', ')}`).toEqual([true]);
  expect(owners.every((o) => o === 'mental' || o === 'percent'), `the stored tasks: ${owners.join(', ')}`).toBe(true);

  // The rest of the card, to its end: the day is done (frame a-today-done).
  await page.locator('[data-part="logic"] [data-action="primary"]').tap();
  await playSession(page);
  await session.locator('[data-screen="done"] [data-action="primary"]').tap();
  await expect(page.locator('[data-part="logic"]')).toHaveAttribute('data-state', 'done');
  await expect(page.locator('[data-part="logic"] .done')).toHaveText(/^Сделано/);
  await expect(page.getByText('На сегодня всё. До завтра.')).toBeVisible();
  await expect(page.locator('[data-part]')).toHaveCount(1);
  await shots(page, 'phone-a-today-done');

  // «Результаты» with the day's sets (frames a-results, a-results-exercise).
  await tab(page, 'results');
  await expect(page.locator('[data-screen="results"] [data-exercise="mental"] .rrow-value')).toHaveText(/^\d+ из \d+$/);
  await shots(page, 'phone-a-results');
  await page.locator('[data-screen="results"] [data-exercise="mental"]').tap();
  await expect(page.locator('[data-screen="results-exercise"]')).toBeVisible();
  await shots(page, 'phone-a-results-exercise');
  await back(page);
  await expect(page.locator('[data-screen="results"]')).toBeVisible();
});
