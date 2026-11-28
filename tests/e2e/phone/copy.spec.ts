import { readFileSync } from 'node:fs';
import type { Browser, Locator, Page } from '@playwright/test';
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

/** The bottom edge of `line` stands above the top edge of the tab bar: the learner sees it without scrolling. */
async function expectAboveTabs(page: Page, line: Locator, what: string): Promise<void> {
  await expect(line).toBeVisible();
  const box = await line.boundingBox();
  const tabs = await page.locator('.tabbar').boundingBox();
  if (box === null || tabs === null) throw new Error(`${what}: no box`);
  expect(box.y, `${what}: the top of the line is in the window`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what}: the bottom of the line (${String(box.y + box.height)}) is above the tabs (${String(tabs.y)})`).toBeLessThanOrEqual(tabs.y);
}

for (const size of [
  { width: 360, height: 640, suffix: '-360' },
  { width: 390, height: 844, suffix: '' },
]) {
  test(`at ${String(size.width)} × ${String(size.height)} the line of a save or a restore stands above the tabs right after the tap`, async ({ page, browser }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await openPhone(page);
    await tab(page, 'settings');
    const settings = page.locator('[data-screen="settings"]');

    // The copy saved: «Копия сохранена…» in sight at once (frame a-settings, the copy block).
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Сохранить копию данных' }).tap();
    const text = readFileSync(await (await download).path(), 'utf8');
    const saved = settings.getByRole('status').filter({ hasText: COPY_SAVED });
    await expectAboveTabs(page, saved, 'the copy saved');
    await shot(page, `phone-a-settings-copy${size.suffix}`);

    // The error report saved: its line in sight.
    await page.evaluate(() => { window.scrollTo(0, 0); });
    const report = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Сохранить отчёт об ошибке' }).tap();
    await report;
    await expectAboveTabs(page, settings.getByText(/^Отчёт сохранён: /), 'the report saved');

    // A file that is not a copy: the error line in sight.
    await page.evaluate(() => { window.scrollTo(0, 0); });
    const bad = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Восстановить из копии' }).tap();
    await (await bad).setFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"not":"a copy"}', 'utf8') });
    await expectAboveTabs(page, settings.getByRole('alert'), 'the restore refused');

    // The copy restored on another phone of the same size: the preview with «Восстановить», then the result line.
    const other = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
    const phone = await other.newPage();
    const errors: string[] = [];
    phone.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await phone.goto(PHONE_URL);
    await expect(phone.locator('[data-screen="home"] [data-part]').first()).toBeVisible();
    await tab(phone, 'settings');
    const chooser = phone.waitForEvent('filechooser');
    await phone.getByRole('button', { name: 'Восстановить из копии' }).tap();
    await (await chooser).setFiles({ name: 'trainer-export.json', mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
    await expectAboveTabs(phone, phone.getByRole('button', { name: 'Восстановить', exact: true }), 'the button of the preview');
    await phone.getByRole('button', { name: 'Восстановить', exact: true }).tap();
    await expectAboveTabs(phone, phone.getByText(/^Готово\./), 'the restore done');
    await other.close();
    expect(errors).toEqual([]);
  });
}

/**
 * A slow phone (CI run 46171133264 met this moment): React posts its scheduled work through a MessageChannel, and here
 * every such message waits, so the time between the commit that shows a line and any work scheduled after it is long.
 * The line must stand above the tabs at its very first measurement, with no waiting: it is scrolled in the commit that
 * shows it, not after the screen is drawn.
 */
test('a slow phone at 360 × 640: the line of a save, a report and a refused restore stands above the tabs the moment it appears', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => {
    const Native = window.MessageChannel;
    class SlowChannel extends Native {
      constructor() {
        super();
        const port = this.port2;
        const post = port.postMessage.bind(port) as (message: unknown) => void;
        Object.defineProperty(port, 'postMessage', {
          value: (message: unknown): void => {
            setTimeout(() => {
              post(message);
            }, 150);
          },
        });
      }
    }
    window.MessageChannel = SlowChannel;
  });
  await openPhone(page);
  await tab(page, 'settings');
  const settings = page.locator('[data-screen="settings"]');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Сохранить копию данных' }).tap();
  await download;
  await expectAboveTabs(page, settings.getByRole('status').filter({ hasText: COPY_SAVED }), 'slow: the copy saved');

  await page.evaluate(() => { window.scrollTo(0, 0); });
  const report = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Сохранить отчёт об ошибке' }).tap();
  await report;
  await expectAboveTabs(page, settings.getByText(/^Отчёт сохранён: /), 'slow: the report saved');

  await page.evaluate(() => { window.scrollTo(0, 0); });
  const bad = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Восстановить из копии' }).tap();
  await (await bad).setFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"not":"a copy"}', 'utf8') });
  await expectAboveTabs(page, settings.getByRole('alert'), 'slow: the restore refused');
});
