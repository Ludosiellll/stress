import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { historyBundle, restoreBundle } from '../bot';
import { freshPage, goTo, shot } from '../fixtures';
import { expect, openPhone, PHONE_URL, phoneRestore, tab, test } from './fixtures';
import { playSetByTouch } from './touch';

/**
 * The copy of the data between the phone and the laptop (phone spec §7, §9 «копия»; Review Focus 5; frame a-settings):
 * a set played by touch on the phone, «Сохранить копию данных» — one file, the copy in JSON, no CSV, the phone's line;
 * that file restored on the laptop shows the phone's set; restored twice on another phone it adds nothing the second
 * time; a laptop copy with reaction and memory restored on the phone shows only «Как на тесте» and «Счёт и логика».
 * In a browser the file is a download and is chosen through the page's field; the app uses the system dialogs instead.
 */

test.describe.configure({ timeout: 240_000 });

const COPY_SAVED = 'Копия сохранена. На ноутбуке открой её: „Настройки → Дополнительно → Восстановить из копии“.';

/** A phone of its own (its own empty memory) in a new context, on «Сегодня»; its console errors are collected. */
async function freshPhone(browser: Browser): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => {
    errors.push(`pageerror: ${e.message}`);
  });
  await page.goto(PHONE_URL);
  await expect(page.locator('[data-screen="home"] [data-part]').first()).toBeVisible();
  return { page, errors, close: () => context.close() };
}

/** «Устный счёт» from «Упражнения», played by touch to its result and «Готово»; returns how many tasks the set had. */
async function playMental(page: Page): Promise<number> {
  await tab(page, 'exercises');
  await page.locator('[data-screen="exercises"] [data-exercise="mental"]').tap();
  const session = page.locator('.session');
  let tasks = 0;
  for (;;) {
    const id = await page.locator('.session [data-screen]').first().getAttribute('data-screen');
    if (id === 'instruction' || id === 'lesson') {
      await session.locator(`[data-screen="${id}"] [data-action="primary"]`).tap();
      await expect(session.locator(`[data-screen="${id}"]`)).toHaveCount(0);
    } else if (id === 'taskset') {
      tasks += (await playSetByTouch(page)).length;
    } else if (id === 'result') {
      await session.locator('[data-screen="result"] [data-action="primary"]').tap();
      await expect(page.locator('[data-screen="exercises"]')).toBeVisible();
      return tasks;
    } else {
      throw new Error(`a set of «Устный счёт»: the screen ${id ?? 'none'}`);
    }
  }
}

/** «{x} из {n}» of «Устный счёт» in «Результаты» on the phone; back on «Сегодня». */
async function phoneUsual(page: Page): Promise<string> {
  await tab(page, 'results');
  const value = (await page.locator('[data-screen="results"] [data-exercise="mental"] .rrow-value').innerText()).trim();
  await tab(page, 'home');
  return value;
}

/** The same on the laptop: the second cell of the row of «Устный счёт». */
async function laptopUsual(page: Page): Promise<string> {
  await goTo(page, 'results');
  const value = (await page.locator('[data-screen="results"] button[data-exercise="mental"] span').nth(1).innerText()).trim();
  await goTo(page, 'home');
  return value;
}

test('a copy saved on the phone opens on the laptop and on another phone; twice adds nothing; a laptop copy is fine on the phone', async ({ page, browser }) => {
  // The phone: one set by touch, then the copy — one download, the JSON copy, the phone's line.
  await openPhone(page);
  const tasks = await playMental(page);
  expect(tasks).toBeGreaterThan(0);
  const usual = await phoneUsual(page);
  // «Обычно верно» of a set where every task was right, on the scale of a full set.
  expect(usual).toMatch(/^(\d+) из \1$/u);

  await tab(page, 'settings');
  const downloads: string[] = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Сохранить копию данных' }).tap();
  const file = await download;
  await expect(page.locator('[data-screen="settings"] [role="status"]')).toHaveText(COPY_SAVED);
  expect(downloads, 'one file, the copy in JSON, no CSV').toHaveLength(1);
  expect(file.suggestedFilename()).toMatch(/^trainer-export-\d{4}-\d{2}-\d{2}\.json$/);
  const text = readFileSync(await file.path(), 'utf8');
  await expect(page.getByText('Загрузит тренировки из копии. Записи на этом телефоне не меняются и не удаляются: те, что уже есть, из копии пропускаются.')).toBeVisible();
  await expect(page.getByText(/на этом компьютере/)).toHaveCount(0);
  await shot(page, 'phone-a-settings-copy');
  await page.setViewportSize({ width: 360, height: 640 });
  await page.locator('[data-screen="settings"] [role="status"]').scrollIntoViewIfNeeded();
  await shot(page, 'phone-a-settings-copy-360');
  await page.setViewportSize({ width: 390, height: 844 });

  // The laptop: the phone's file restored; «Результаты» shows the phone's set.
  const laptop = await freshPage(browser);
  await restoreBundle(laptop.page, text);
  expect(await laptopUsual(laptop.page)).toBe(usual);
  await laptop.close();
  expect(laptop.errors, 'console errors of the laptop').toEqual([]);

  // Another phone: the same file twice; the second preview has nothing new, the second restore adds nothing.
  const other = await freshPhone(browser);
  await phoneRestore(other.page, text, { preview: /Новых: 1, уже есть: 0\./, result: /^Готово\. Добавлено тренировок: 1, частей: 1, / });
  expect(await phoneUsual(other.page)).toBe(usual);
  await phoneRestore(other.page, text, {
    preview: /Новых: 0, уже есть: 1\. Частей: 1, новых 0\./,
    result: /^Готово\. Добавлено тренировок: 0, частей: 0, проверок: 0, записей самочувствия: 0\. Пропущено \(уже были\): тренировок 1, частей 1\./,
  });
  expect(await phoneUsual(other.page)).toBe(usual);
  await other.close();
  expect(other.errors, 'console errors of the other phone').toEqual([]);

  // A laptop copy with a reaction block and a memory block, restored on a third phone: only the two sections, no reaction.
  const third = await freshPhone(browser);
  const laptopCopy = await historyBundle(third.page, {
    sessions: [
      { daysAgo: 2, blocks: [{}, { module: 'stroop' }] },
      { daysAgo: 1, blocks: [{ module: 'memory' }] },
    ],
  });
  await phoneRestore(third.page, laptopCopy, { result: /^Готово\. Добавлено тренировок: 2, частей: 3, / });
  await expect(third.page.locator('[data-screen="home"] [data-part]')).toHaveCount(1);
  await expect(third.page.locator('[data-screen="home"] [data-part="logic"]')).toBeVisible();
  await tab(third.page, 'results');
  await expect(third.page.locator('[data-screen="results"] h2')).toHaveText(['Как на тесте', 'Счёт и логика']);
  await expect(third.page.locator('[data-screen="results"]')).not.toContainText(/Реакция|Память|Проверк/u);
  await tab(third.page, 'exercises');
  await expect(third.page.locator('[data-screen="exercises"] [data-exercise]')).toHaveCount(10);
  await third.close();
  expect(third.errors, 'console errors of the third phone').toEqual([]);
});
