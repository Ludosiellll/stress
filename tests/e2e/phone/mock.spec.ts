import type { Locator, Page } from '@playwright/test';
import { shot } from '../fixtures';
import { back, backUntil, expect, hide, openPhone, show, tab, test } from './fixtures';
import { playMockByTouch, tapUntil } from './touch';

/**
 * «Как на тесте» on the phone by touch (phone spec §4.13, §5, §8, §9; plan A4, Review Focus 1 and 4; mockup frames
 * a-mock-intro, a-mock-item, a-mock-strip, a-mock-finish, a-mock-result): from «Упражнения» to the result and its
 * mistakes, every step a tap; the system Back only asks «Прервать?», hiding the app never stops the clock; the screen is
 * kept on from the first task to the end; every control at least 44 × 44 and in the window at 390 × 844 and 360 × 640.
 */

test.describe.configure({ timeout: 240_000 });

declare global {
  interface Window {
    /** The stand-in of the Screen Wake Lock: how many times it was asked and let go. */
    __wake?: { requests: number; releases: number };
  }
}

/** navigator.wakeLock replaced before the app loads: the browser's own may refuse a headless page. */
async function stubWakeLock(page: Page): Promise<void> {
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

const wake = (page: Page): Promise<{ requests: number; releases: number }> => page.evaluate(() => window.__wake ?? { requests: -1, releases: -1 });

/** A screenshot in the phone window (390 × 844) and in the small one (360 × 640). */
async function shots(page: Page, name: string, check?: () => Promise<void>): Promise<void> {
  await check?.();
  await shot(page, name);
  await page.setViewportSize({ width: 360, height: 640 });
  await check?.();
  await shot(page, `${name}-360`);
  await page.setViewportSize({ width: 390, height: 844 });
}

/** Every visible control in `scope` is at least 44 × 44 and whole inside the window. */
async function expectTouchable(page: Page, scope: Locator, what: string): Promise<void> {
  const boxes = await scope.locator('button:visible, [role="radio"]:visible, [role="checkbox"]:visible, input:visible').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { name: (el.getAttribute('aria-label') ?? el.textContent).trim(), w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    }),
  );
  expect(boxes.length, `${what}: controls`).toBeGreaterThan(0);
  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  for (const b of boxes) {
    const where = `${what} at ${String(size.width)} × ${String(size.height)}: «${b.name}»`;
    expect(b.w, `${where} width`).toBeGreaterThanOrEqual(44);
    expect(b.h, `${where} height`).toBeGreaterThanOrEqual(44);
    expect(b.top, `${where} top`).toBeGreaterThanOrEqual(0);
    expect(b.left, `${where} left`).toBeGreaterThanOrEqual(0);
    expect(b.bottom, `${where} bottom`).toBeLessThanOrEqual(size.height + 0.5);
    expect(b.right, `${where} right`).toBeLessThanOrEqual(size.width + 0.5);
  }
}

/** No key badge on screen but the numbers of the options; no line of keys. */
async function expectNoKeys(page: Page, what: string): Promise<void> {
  await expect(page.locator('.session kbd:visible'), `${what}: only the numbers of the options`).toHaveCount(await page.locator('.session .choices kbd:visible').count());
  await expect(page.locator('.session .keys-line:visible'), what).toHaveCount(0);
}

test('«Как на тесте» by touch: the start, twelve tasks — the first skipped and opened again from «Все задания», one wrong, one left —, «Закончить» from below, the result with its scale, the mistakes, home', async ({ page }) => {
  await stubWakeLock(page);
  // The page's clock: the minute of the test under the e2e scale is the page's, not the runner's (review A4, Minor 4).
  await page.clock.install();
  await openPhone(page);
  await tab(page, 'exercises');
  await page.locator('[data-exercise="mock"]').tap();

  // The start screen (§4.13): four lines, the third names «Пропустить»; «Назад» and «Начать».
  const intro = page.locator('.session [data-screen="intro"]');
  await expect(intro.locator('li')).toHaveCount(4);
  await expect(intro.locator('li').nth(2)).toHaveText('Отвечай в любом порядке: „Пропустить“ откладывает задание, к нему можно вернуться.');
  await expect(intro.locator('[data-action="secondary"]')).toHaveText('Назад');
  await expectNoKeys(page, 'the start');
  await shots(page, 'phone-a-mock-intro', () => expectTouchable(page, intro, 'the start'));
  expect((await wake(page)).requests).toBe(0);
  await intro.locator('[data-action="primary"]').tap();

  const mock = page.locator('.session [data-screen="mock"]');
  await expect(mock).toBeVisible();
  await expect(mock.locator('[data-action="all"]')).toHaveText('Все задания');
  await expect(mock.locator('.strip')).toHaveCount(0);
  await expect.poll(async () => (await wake(page)).requests, { message: 'the screen is held from the first task' }).toBe(1);

  let itemShot = false;
  let stripShot = false;
  const inputs = await playMockByTouch(page, {
    skipFirst: 1,
    wrongAt: [3],
    leaveBlank: [7],
    onTask: async (item, input) => {
      await expectNoKeys(page, `task ${String(item)}`);
      if (!itemShot && input === 'keypad') {
        itemShot = true;
        await expect(mock.locator('.ph-mock-place h2')).toHaveText(new RegExp(`^Задание ${String(item)} из 12$`, 'u'));
        await shots(page, 'phone-a-mock-item', () => expectTouchable(page, mock, `task ${String(item)}`));
      }
      if (!stripShot && item >= 5) {
        stripShot = true;
        // «Все задания» (§4.13): its own screen, the legend with the counts, twelve cells; the clock goes on there.
        await mock.locator('[data-action="all"]').tap();
        const panel = mock.locator('[data-panel="all"]');
        await expect(panel).toBeVisible();
        await expect(panel.locator('h2')).toHaveText('Все задания');
        await expect(panel.locator('.strip-cell')).toHaveCount(12);
        await expect(panel.locator('.strip-cell[aria-current="step"]')).toHaveText(String(item));
        await expect(panel.locator('.ph-legend li').nth(2)).toHaveText('не открывал');
        await expect(panel.locator('.ph-legend li').first()).toHaveText(/^есть ответ · \d+$/u);
        await expect(panel.locator('[data-action="primary"]')).toHaveText(`К заданию ${String(item)}`);
        await shots(page, 'phone-a-mock-strip', () => expectTouchable(page, panel, '«Все задания»'));
        // «Закончить» asks from below; «Вернуться» is the main one and goes back to the cells.
        const ask = mock.getByRole('alertdialog');
        await tapUntil(panel.locator('[data-action="secondary"]'), () => ask.isVisible(), '«Закончить» on «Все задания»');
        await expect(ask.locator('h2')).toHaveText('Закончить?');
        await expect(ask.locator('p')).toHaveText(/^Без ответа осталось \d+ задани(е|я|й)\.$/u);
        await expect(ask.locator('[data-action="primary"]')).toHaveText('Вернуться');
        await shots(page, 'phone-a-mock-finish', () => expectTouchable(page, ask, 'the question «Закончить?»'));
        await tapUntil(ask.locator('[data-action="primary"]'), async () => (await ask.count()) === 0, '«Вернуться»');
        await tapUntil(panel.locator('[data-action="primary"]'), async () => (await panel.count()) === 0, '«К заданию»');
        await expect(mock).toHaveAttribute('data-item', String(item));
      }
    },
  });
  expect(inputs).toHaveLength(11);
  expect([itemShot, stripShot], 'the task and «Все задания» were shot').toEqual([true, true]);

  // The result (§4.13): «10 из 12», the scale of the frame with the laptop's accessible name, the tips, the counts by the button.
  const result = page.locator('.session [data-screen="mock-result"]');
  await expect(result.locator('.keyline')).toHaveText('10 из 12');
  const scale = result.getByRole('img', { name: 'Уровень: высокий, 10 баллов. Цель — 25 и больше.' });
  await expect(scale.locator('.lvl small')).toHaveText(['до 13', '14–18', '19–24', '25–29', '30+']);
  const tips = await result.locator('.dash li').allInnerTexts();
  expect(tips.length).toBeGreaterThanOrEqual(2);
  for (const t of tips) expect(t).not.toMatch(/Пробел|Enter|Esc/u);
  await expect(result.locator('.btn-row .dim')).toHaveText('1 неверный, 1 без ответа');
  await expect(result.locator('[data-action="primary"]')).toHaveText(/^Разобрать ошибки/u);
  await expectNoKeys(page, 'the result');
  await shots(page, 'phone-a-mock-result', () => expectTouchable(page, result.locator('.btn-row'), 'the result'));
  // The screen is let go once the test is over.
  expect(await wake(page)).toEqual({ requests: 1, releases: 1 });

  // The mistakes (§8.8): the wrong one, then the one without an answer; «На главную».
  await result.locator('[data-action="primary"]').tap();
  const mistakes = page.locator('.session [data-screen="mistakes"]');
  await expect(mistakes.locator('.err-n')).toHaveText(['Задание 3', 'Задание 7']);
  await expect(mistakes.locator('[data-action="primary"]')).toHaveText(/^На главную/u);
  await mistakes.locator('[data-action="primary"]').tap();
  await expect(page.locator('[data-screen="home"]')).toBeVisible();
});

test('Back asks, hiding keeps the clock: «Назад» on a task asks «Прервать?», again closes it; hidden for a minute the test goes on; «Прервать» lets the screen go', async ({ page }) => {
  await stubWakeLock(page);
  await page.clock.install();
  // A test of three minutes (scale 0.2), so that a minute away does not end it.
  await page.goto('/?e2e=1&scale=0.2&profile=mobile');
  await expect(page.locator('[data-screen="home"] [data-part]').first()).toBeVisible();
  await tab(page, 'exercises');
  await page.locator('[data-exercise="mock"]').tap();
  await page.locator('.session [data-screen="intro"] [data-action="primary"]').tap();
  const mock = page.locator('.session [data-screen="mock"]');
  await expect(mock).toBeVisible();
  const ask = mock.getByRole('alertdialog');

  // Back: the question of Esc, «Продолжить» the main one; Back again closes it.
  await backUntil(page, ask);
  await expect(ask.locator('h2')).toHaveText('Прервать?');
  await expect(ask.locator('p')).toHaveText('Результат не сохранится. Время идёт.');
  await expect(ask.locator('[data-action="primary"]')).toHaveText('Продолжить');
  await back(page);
  await expect(ask).toHaveCount(0);

  // Hidden (a call, «Домой»): nothing is asked, the clock runs on the wall clock. The page's clock stands still around
  // the two readings, so the minute is the only time that passes between them.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500);
  const before = Number(await mock.getAttribute('data-left-ms'));
  expect(before).toBeGreaterThan(90_000);
  await hide(page);
  await page.clock.runFor(60_000);
  await show(page);
  await expect(ask).toHaveCount(0);
  const after = Number(await mock.getAttribute('data-left-ms'));
  expect(Math.abs(before - 60_000 - after), `left ${String(before)} → ${String(after)}`).toBeLessThanOrEqual(300);
  await expect(mock).toBeVisible();
  await page.clock.resume();

  // Back on «Все задания» asks too; «Прервать» ends the test without a result and lets the screen go.
  await mock.locator('[data-action="all"]').tap();
  await expect(mock.locator('[data-panel="all"]')).toBeVisible();
  await back(page);
  await expect(ask).toBeVisible();
  await tapUntil(ask.locator('[data-action="secondary"]'), async () => (await mock.count()) === 0, '«Прервать»');
  await expect(page.locator('.session [data-screen="mock-result"]')).toHaveCount(0);
  expect(await wake(page)).toEqual({ requests: 1, releases: 1 });
});

test('fifty tasks (the gallery): «Все задания» holds 5 × 10 cells of 44 px and more that scroll above the two buttons; the result of frame a-mock-result', async ({ page }) => {
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 640 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/?e2e=1&profile=mobile&probe=gallery:mock-test');
    const mock = page.locator('.session [data-screen="mock"]');
    await mock.locator('[data-action="skip"]').tap();
    await expect(mock).toHaveAttribute('data-item', '2');
    await mock.locator('[data-action="all"]').tap();
    const panel = mock.locator('[data-panel="all"]');
    const cells = panel.locator('.strip-cell');
    await expect(cells).toHaveCount(50);
    const xs = await cells.evaluateAll((els) => els.slice(0, 6).map((el) => Math.round(el.getBoundingClientRect().left)));
    // Five in a row: the sixth starts a new row under the first.
    expect(xs[5]).toBe(xs[0]);
    expect(new Set(xs.slice(0, 5)).size).toBe(5);
    const small = await cells.evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width < 44 || el.getBoundingClientRect().height < 44).length);
    expect(small, `${String(size.width)} × ${String(size.height)}: cells under 44 px`).toBe(0);
    await expectTouchable(page, panel.locator('.ph-dock'), '«Все задания», its buttons');
    // What the learner first sees (review A4, Minor 2), then the cells scrolled to the last row.
    await shot(page, size.width === 390 ? 'phone-a-mock-strip-50' : 'phone-a-mock-strip-50-360');
    await cells.last().scrollIntoViewIfNeeded();
    await expectTouchable(page, panel.locator('.strip-cell').last().locator('xpath=..'), 'the cells 26–50, scrolled to');
    await expect(cells.nth(0)).toHaveAttribute('data-state', 'skipped');
    await expect(panel.locator('.ph-legend li').nth(1)).toHaveText('пропущено · 1');
    if (size.width === 360) await shot(page, 'phone-a-mock-strip-50-360-scrolled');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2e=1&profile=mobile&probe=gallery:mock-result-phone');
  const result = page.locator('.session [data-screen="mock-result"]');
  await expect(result.locator('.keyline')).toHaveText('27 из 50 · в прошлый раз 24');
  await expect(result.locator('.dash li').first()).toHaveText('Не задерживайся: если за полминуты решения нет — нажми „Пропустить“ и иди дальше. Вернёшься в конце.');
  await shots(page, 'phone-a-mock-result-50', () => expectTouchable(page, result.locator('.btn-row'), 'the result of fifty'));
});

test('a double tap on the last «Ответить»: the question «На все задания есть ответ» stays open; its «Закончить» then ends the test', async ({ page }) => {
  await page.clock.install();
  await openPhone(page);
  await tab(page, 'exercises');
  await page.locator('[data-exercise="mock"]').tap();
  await page.locator('.session [data-screen="intro"] [data-action="primary"]').tap();
  await playMockByTouch(page, { doubleTapLast: true });
  await expect(page.locator('.session [data-screen="mock-result"] .keyline')).toHaveText('12 из 12');
});

/** A long task of the test is set in 20 / 28 on a low screen; this many characters is a long one (TaskSetPhone, LONG_TASK). */
const LONG_TASK = 140;

test('360 × 640: every typed task of the fifty (the gallery) keeps its keypad and buttons in the window; a task up to 140 characters needs no scroll of the sheet', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/?e2e=1&profile=mobile&probe=gallery:mock-test');
  const mock = page.locator('.session [data-screen="mock"]');
  await expect(mock).toHaveAttribute('data-item', '1');
  let typed = 0;
  for (let i = 1; i <= 50; i++) {
    await expect(mock).toHaveAttribute('data-item', String(i));
    const t = await mock.evaluate((el) => {
      const sheet = el.querySelector('.ph-mock .sheet');
      return {
        typed: el.classList.contains('in-keypad') || el.classList.contains('in-letter'),
        over: sheet === null ? 0 : sheet.scrollHeight - sheet.clientHeight,
        // What the sheet says under «Задание i из n».
        length: [...(el.querySelector('.ph-mock .sheet-main')?.children ?? [])].slice(1).reduce((n, c) => n + c.textContent.length, 0),
      };
    });
    if (t.typed) {
      typed++;
      await expectTouchable(page, mock.locator('.ph-mock .ph-dock'), `task ${String(i)}`);
      if (t.length <= LONG_TASK) expect(t.over, `task ${String(i)} (${String(t.length)} characters): the sheet scrolls`).toBeLessThanOrEqual(1);
    }
    // ↓ of an outer keyboard: to the next task without recording (it listens from the task after the screen came up).
    if (i < 50) {
      await expect(async () => {
        await page.keyboard.press('ArrowDown');
        await expect(mock).toHaveAttribute('data-item', String(i + 1), { timeout: 500 });
      }).toPass({ timeout: 10_000 });
    }
  }
  expect(typed).toBeGreaterThan(10);
});
