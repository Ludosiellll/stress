import type { JSHandle, Page } from '@playwright/test';
import { exportBundle } from '../../src/data/export';
import { MemoryRepository } from '../../src/data/memoryRepository';
import type { BlockRow, LogicItemRow } from '../../src/data/rows';
import { PATTERN_IDS, SET_SIZE, type ExerciseId, type LogicExerciseId, type ModuleId } from '../../src/engine/types';
import {
  answerMockTask,
  cancelPendingPresses,
  chooseExportFile,
  exportedFile,
  historyBundle,
  openApp,
  pageDate,
  playSession,
  restoreBundle,
  setPressDelay,
  type Screen,
} from './bot';
import {
  action,
  dayCard,
  E2E_URL,
  escapeUntil,
  expect,
  expectFitsViewport,
  expectFitsWidth,
  freshPage,
  goTo,
  lineCount,
  openProgress,
  pauseWithEscape,
  postponeCheck,
  primary,
  screenIs,
  shot,
  startCard,
  startDiagnostic,
  startExercise,
  startTraining,
  test,
} from './fixtures';

/**
 * Screenshots of every screen at 1280×800 into test-results/screens/<name>.png for the visual check
 * (CI uploads them as the e2e-screens artifact). The test only checks that each file was written.
 */

test.describe.configure({ timeout: 240_000 });

/** Waits for the next stimulus of `module`, shoots it, and checks it was still on screen afterwards. */
async function shootStimulus(page: Page, module: string, name: string): Promise<void> {
  const seen = await page.evaluate((m) => window.__bot?.stimuli.filter((s) => s.module === m).length ?? 0, module);
  await page.waitForFunction(
    ({ m, n }) => (window.__bot?.stimuli.filter((s) => s.module === m).length ?? 0) > n,
    { m: module, n: seen },
    { polling: 'raf' },
  );
  await shot(page, name);
  const onScreen = await page.evaluate((m) => {
    const last = window.__bot?.stimuli.filter((s) => s.module === m).at(-1);
    return last?.answerAt != null && performance.now() < last.answerAt;
  }, module);
  expect(onScreen, `${name}: the stimulus was still shown when the screenshot was taken`).toBe(true);
}

/**
 * Starts blocks from their instructions until the instruction of `exercise` is on screen, by its `data-exercise` (U-R6:
 * the titles change with task U4b2), and, with `text`, the instruction contains `text` (memory parts share the exercise
 * and differ by mode).
 */
async function untilInstruction(page: Page, exercise: ExerciseId, text?: string, onScreen?: (kind: Screen) => Promise<void>): Promise<void> {
  for (;;) {
    await playSession(page, { stopAt: 'instruction', ...(onScreen === undefined ? {} : { onScreen }) });
    const instruction = page.locator('[data-screen="instruction"]');
    const shown = await instruction.getAttribute('data-exercise');
    if (shown === exercise && (text === undefined || (await instruction.innerText()).includes(text))) return;
    await primary(page);
    await expect(instruction).toHaveCount(0);
  }
}

/**
 * Ends the session from the screen on display (Escape → the pause → its exit) and waits for the section it was started
 * from (spec §8.1): Home, or «Упражнения» for an exercise started there.
 */
async function endSession(page: Page, from: 'home' | 'exercises'): Promise<void> {
  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, from);
}

/** Starts the block from the instruction on screen (its main action). */
async function begin(page: Page): Promise<void> {
  await primary(page);
}

/** What a full-screen canvas shows, read from its pixels (colours as 0xRRGGBB; the tests run at device scale 1). */
interface Look {
  /** performance.now() of the read. */
  at: number;
  /** A hash of every pixel: the same picture gives the same hash. */
  hash: number;
  /** Pixels that differ from the corner pixel (the background). */
  ink: number;
  /** The pixel in the centre (the stimulus). */
  center: number;
  /**
   * A pixel inside the noise-free central zone (radius 0.2 of the shorter side) but outside the stimulus
   * (0.15 to the right of the centre): the background shade, never covered by a distractor.
   */
  zone: number;
  /** Near-white pixels where the task-switching rule word is drawn (0.22 of the shorter side above the centre). */
  ruleInk: number;
}

declare global {
  interface Window {
    __look?: (selector: string) => Look | null;
  }
}

/** Installs `window.__look` (once per page). */
async function installLook(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__look = (selector) => {
      const canvas = document.querySelector<HTMLCanvasElement>(selector);
      const ctx = canvas?.getContext('2d') ?? null;
      if (canvas === null || ctx === null || canvas.width === 0 || canvas.height === 0) return null;
      const { width: w, height: h } = canvas;
      const data = ctx.getImageData(0, 0, w, h).data;
      const rgb = (i: number): number => ((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0);
      const at = (x: number, y: number): number => rgb((Math.round(y) * w + Math.round(x)) * 4);
      const side = Math.min(w, h);
      const corner = rgb(0);
      let hash = 0;
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        const v = rgb(i);
        hash = (Math.imul(hash, 31) + v) | 0;
        if (v !== corner) ink++;
      }
      let ruleInk = 0;
      const ry = h / 2 - 0.22 * side;
      for (let y = Math.round(ry - 0.04 * side); y <= ry + 0.04 * side; y++) {
        for (let x = Math.round(w / 2 - 0.25 * side); x <= w / 2 + 0.25 * side; x++) {
          const i = (y * w + x) * 4;
          if ((data[i] ?? 0) > 230 && (data[i + 1] ?? 0) > 230 && (data[i + 2] ?? 0) > 230) ruleInk++;
        }
      }
      return { at: performance.now(), hash, ink, center: at(w / 2, h / 2), zone: at(w / 2 + 0.15 * side, h / 2), ruleInk };
    };
  });
}

/** The lighter flicker shade: FLICKER_BACKGROUND (#3a3a3a) of src/runtime/canvasRenderer.ts. */
const FLICKER_SHADE = 0x3a3a3a;

/** Polls `fn(arg)` in the page every frame until it returns a value (not null) and returns that value. */
async function waitValue<T, A>(page: Page, fn: (arg: A) => T | null, arg: A, timeout: number): Promise<T> {
  // Playwright types the page function's argument as Unboxed<A>, which equals A for the plain values passed here.
  const poll = page.waitForFunction.bind(page) as (f: typeof fn, a: A, o: { polling: 'raf'; timeout: number }) => Promise<JSHandle<T | null>>;
  const value = await (await poll(fn, arg, { polling: 'raf', timeout })).jsonValue();
  // waitForFunction resolves on a truthy value only.
  if (value === null) throw new Error('waitValue: resolved without a value');
  return value;
}

/**
 * Shoots a noisy Помехоустойчивость trial with the stimulus and the lighter flicker shade on screen. The shot
 * counts when the trial's stimulus and the shade are there before and after it, less than one flicker phase
 * (250 ms) apart, so the shade cannot have changed in between; otherwise the next noisy trial is tried.
 */
async function shootNoisy(page: Page, name: string): Promise<void> {
  const ok = (l: Look | null): l is Look => l !== null && l.zone === FLICKER_SHADE && l.center !== FLICKER_SHADE;
  for (let attempt = 0; attempt < 8; attempt++) {
    const seen = await page.evaluate(() => window.__bot?.stimuli.length ?? 0);
    // The page function cannot see FLICKER_SHADE: it is passed in with the stimulus count.
    const before = await waitValue(
      page,
      ({ n, shade }) => {
        const s = window.__bot?.stimuli ?? [];
        const last = s.at(-1);
        if (s.length <= n || last === undefined || last.cond !== 'noisy' || last.answerAt === null) return null;
        if (performance.now() >= last.answerAt) return null;
        const l = window.__look?.('.reaction canvas') ?? null;
        return l !== null && l.zone === shade && l.center !== shade ? { look: l, index: s.length } : null;
      },
      { n: seen, shade: FLICKER_SHADE },
      60_000,
    );
    await shot(page, name);
    const after = await page.evaluate((i) => {
      const last = window.__bot?.stimuli.at(-1);
      const onScreen = window.__bot?.stimuli.length === i && last?.answerAt != null && performance.now() < last.answerAt;
      return { look: window.__look?.('.reaction canvas') ?? null, onScreen };
    }, before.index);
    if (after.onScreen && ok(after.look) && after.look.at - before.look.at < 250) return;
  }
  throw new Error(`${name}: no noisy trial held the flicker shade through the screenshot`);
}

/**
 * Shoots the task-switching cue alone: the rule word on screen, no figure yet. The shot counts when the canvas
 * shows the cue alone before and after it, less than the shortest gap between two cues apart (the figure stays
 * until the press, then the next cue comes no sooner than 500 ms later); otherwise the next cue is tried.
 */
async function shootCue(page: Page, name: string): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const before = await waitValue(
      page,
      () => {
        const l = window.__look?.('.reaction canvas') ?? null;
        return l !== null && l.ruleInk > 100 && l.center === l.zone ? l : null;
      },
      null,
      60_000,
    );
    await shot(page, name);
    const after = await page.evaluate(() => window.__look?.('.reaction canvas') ?? null);
    if (after !== null && after.hash === before.hash && after.at - before.at < 400) return;
  }
  throw new Error(`${name}: no cue stayed alone on screen through the screenshot`);
}

/** Trials a memory shot may use: the e2e blocks have 3 (max(3, round(n·scale))). */
const MEMORY_SHOT_ATTEMPTS = 3;

/**
 * Shoots a memory trial's pictures: with `fixation`, the cross (500 ms on screen), and the first row picture (a
 * digit, the grid with a lit cell, or the card) as `row`. A shot counts when the canvas shows the same picture
 * after the screenshot as before it; otherwise the trial is answered and the picture still missing is shot in the
 * next trial, at most MEMORY_SHOT_ATTEMPTS trials (as shootNoisy and shootCue retry). The cross is the first
 * picture of every trial and the same picture each time, so a row picture is any non-blank one that differs from
 * it. Returns with the trial of the last shot still to be answered.
 */
async function shootMemoryTrial(page: Page, names: { fixation?: string; row: string }): Promise<void> {
  const look = (): Promise<Look | null> => page.evaluate(() => window.__look?.('.memory canvas') ?? null);
  const held = async (name: string, before: Look): Promise<boolean> => {
    await shot(page, name);
    return (await look())?.hash === before.hash;
  };
  let cross: number | null = null;
  let crossShot = names.fixation === undefined;
  for (let attempt = 0; attempt < MEMORY_SHOT_ATTEMPTS; attempt++) {
    const first: Look = await waitValue(
      page,
      (known: number | null) => {
        const l = window.__look?.('.memory canvas') ?? null;
        return l !== null && l.ink > 0 && (known === null || l.hash === known) ? l : null;
      },
      cross,
      30_000,
    );
    cross = first.hash;
    if (!crossShot && names.fixation !== undefined) {
      crossShot = await held(names.fixation, first);
      if (!crossShot) {
        await answerMemoryTrial(page, null);
        continue;
      }
    }
    const row: Look = await waitValue(
      page,
      (c: number) => {
        const l = window.__look?.('.memory canvas') ?? null;
        return l !== null && l.ink > 0 && l.hash !== c ? l : null;
      },
      cross,
      30_000,
    );
    if (await held(names.row, row)) return;
    await answerMemoryTrial(page, null);
  }
  throw new Error(`${names.row}: the memory picture changed during the screenshot in ${String(MEMORY_SHOT_ATTEMPTS)} trials`);
}

/**
 * Answers the memory trial now shown or waiting for its answer with the exposed row (digits typed, cells
 * clicked); with a `name`, shoots the filled answer screen before sending it. Then waits for the screen to move on.
 */
async function answerMemoryTrial(page: Page, name: string | null): Promise<void> {
  const response = page.locator('.memory-response[data-e2e-answer]');
  // A row of up to 4 items at 1000 + 250 ms each after the 500 ms cross may still be on screen.
  await expect(response).toBeVisible({ timeout: 30_000 });
  const items = ((await response.getAttribute('data-e2e-answer')) ?? '').split(',');
  const mode = await response.getAttribute('data-mode');
  const counter = await response.locator('.muted').innerText();
  // Keys are listened to from the task after the response screen mounts.
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => { requestAnimationFrame(() => { r(); }); })));
  if (mode === 'positions') {
    for (const cell of items) await page.locator(`.memory-cell[data-cell="${cell}"]`).click();
    await expect(page.locator('.memory-cell.chosen')).toHaveCount(items.length);
    // Answer cells stay at least 48 px (W2 readability rule) on the 1280×800 laptop screen.
    for (const cell of await page.locator('.memory-cell').all()) {
      const box = await cell.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(48);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
  } else {
    await page.keyboard.type(items.join(''));
    await expect(page.getByLabel('Ответ')).toHaveText(items.join(''));
  }
  if (name !== null) await shot(page, name);
  await page.keyboard.press('Enter');
  await page.waitForFunction((c) => document.querySelector('.memory-response .muted')?.textContent !== c, counter);
}

/** The items of the top bar as they are laid out. */
async function barItems(page: Page): Promise<{ nav: string; left: number; right: number; top: number; bottom: number; current: boolean }[]> {
  return page.locator('nav[aria-label="Разделы"] [data-nav]').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { nav: el.getAttribute('data-nav') ?? '', left: r.left, right: r.right, top: r.top, bottom: r.bottom, current: el.getAttribute('aria-current') === 'page' };
    }),
  );
}

test('the top bar: four sections, the current one underlined, Tab, Enter and Space, never in a session (spec §8.1, §8.13, §9.5)', async ({ page }) => {
  await openApp(page, E2E_URL);
  const bar = page.locator('header:has(nav[aria-label="Разделы"])');
  await expect(bar).toBeVisible();
  await expect(page).toHaveTitle('Тренажёр отбора');
  // The app's name is in the window title only; the heading of «Сегодня» is the date (mockup frame 1а).
  await expect(page.getByRole('heading', { name: 'Тренажёр отбора' })).toHaveCount(0);

  // Mockup frame 1а: 64 px high with a 1 px line at the bottom, the items 32 px apart from the left edge of the 640 px
  // column, 17 px of the interface font; the current one 600 in the text colour with the pen's 3 px line along the bottom.
  const box = await bar.boundingBox();
  expect(box).toMatchObject({ x: 0, y: 0, width: 1280, height: 64 });
  expect(await bar.evaluate((el) => getComputedStyle(el).borderBottom)).toBe('1px solid rgb(213, 222, 234)');
  const items = await barItems(page);
  expect(items.map((i) => i.nav)).toEqual(['home', 'results', 'exercises', 'settings']);
  expect(items.map((i) => i.current)).toEqual([true, false, false, false]);
  expect(items[0]?.left).toBe(320);
  for (const [a, b] of items.slice(0, -1).map((a, i) => [a, items[i + 1]] as const)) expect((b?.left ?? 0) - a.right).toBeCloseTo(32, 1);
  for (const i of items) expect([i.top, i.bottom]).toEqual([0, 63]);
  const style = (nav: string) =>
    page.locator(`nav[aria-label="Разделы"] [data-nav="${nav}"]`).evaluate((el) => {
      const c = getComputedStyle(el);
      return { font: `${c.fontWeight} ${c.fontSize} ${c.fontFamily.split(',')[0] ?? ''}`, color: c.color, shadow: c.boxShadow };
    });
  expect(await style('home')).toEqual({ font: '600 17px "Golos Text"', color: 'rgb(24, 36, 60)', shadow: 'rgb(36, 73, 199) 0px -3px 0px 0px inset' });
  expect(await style('results')).toEqual({ font: '500 17px "Golos Text"', color: 'rgb(91, 107, 134)', shadow: 'none' });

  // Tab goes through the four items first, the ring of the paper world round each label, then into the section.
  for (const nav of ['home', 'results', 'exercises', 'settings']) {
    await page.keyboard.press('Tab');
    const focused = page.locator(`nav[aria-label="Разделы"] [data-nav="${nav}"]`);
    await expect(focused).toBeFocused();
    expect(await focused.locator('span').evaluate((el) => { const c = getComputedStyle(el); return `${c.outlineStyle} ${c.outlineWidth} ${c.outlineOffset} ${c.outlineColor}`; })).toBe(
      'solid 3px 3px rgb(36, 73, 199)',
    );
    if (nav === 'results') await shot(page, 'topbar-focus');
  }
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.closest('main') !== null)).toBe(true);

  // Enter and Space on an item open its section and mark it; Escape on a section does nothing.
  await page.locator('[data-nav="results"]').focus();
  await page.keyboard.press('Enter');
  await screenIs(page, 'results');
  await expect(page.locator('[data-nav="results"]')).toHaveAttribute('aria-current', 'page');
  await page.locator('[data-nav="exercises"]').focus();
  await page.keyboard.press('Space');
  await screenIs(page, 'exercises');
  await expect(page.locator('[data-nav="exercises"]')).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await page.evaluate(() => new Promise<void>((r) => { setTimeout(r, 100); }));
  await screenIs(page, 'exercises');

  // A session has no bar; leaving it returns to the section it was started from.
  await page.locator('[data-exercise="pzmr"]').click();
  await playSession(page, { stopAt: 'instruction' });
  await expect(bar).toHaveCount(0);
  await endSession(page, 'exercises');
  await expect(page.locator('[data-nav="exercises"]')).toHaveAttribute('aria-current', 'page');

  // A mouse click on «Сегодня» leaves the focus on the page: Enter starts the card of the day there, as in 0.3.0 (U-R31).
  await goTo(page, 'settings');
  await goTo(page, 'home');
  await expect(page.locator('[data-nav="home"]')).not.toBeFocused();
  // «Сегодня» listens to keys from the task after it is drawn (useKeyDown), so an Enter pressed right after the
  // navigation can be lost, as the Escape of escapeUntil: it is pressed until the session is up (a further Enter stays
  // inside the session). With the focus left on the bar every Enter would open «Сегодня» again and this would fail.
  await expect(async () => {
    await page.keyboard.press('Enter');
    await expect(page.locator('.session')).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
});

test('screens: home, settings, exercises, a diagnostic with every block view, results, restore preview', async ({ page, browser }) => {
  // A whole diagnostic of ten segments with waits for the shots, then an export and a fresh page.
  test.setTimeout(360_000);
  await openApp(page, E2E_URL);
  await installLook(page);
  await expect(dayCard(page, 'reaction')).toContainText('Первый замер: с ним будем сравнивать следующие.');

  await startDiagnostic(page);
  await untilInstruction(page, 'pzmr');
  // The rule screen of the device (mockup frame 11), in both windows of §9.7; it fits the smaller one.
  await expect(page.locator('html')).toHaveAttribute('data-world', 'device');
  await shot(page, 'instruction-device');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'instruction-device-720');
  await expectFitsViewport(page, 'the rule screen');
  await page.setViewportSize({ width: 1280, height: 800 });
  // A long press delay keeps the first circle on screen for the shot (window 1000 ms at level 0).
  await setPressDelay(page, 800);
  await begin(page);
  await shootStimulus(page, 'pzmr', 'reaction-pzmr');
  // Escape restarts the task once (F11): the notice, then a second Escape shows the hint at the top of the running block.
  await cancelPendingPresses(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-screen="notice"]')).toHaveAttribute('data-reason', 'restart');
  await expect(page.getByRole('heading', { name: 'Повтор блока' })).toBeVisible();
  await shot(page, 'notice-diagnostic-restart');
  await primary(page);
  await expect(page.locator('.reaction canvas')).toBeVisible();
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => { requestAnimationFrame(() => { r(); }); })));
  const hint = page.getByText('Перезапуск уже использован — доведи задание до конца.');
  await escapeUntil(page, hint);
  await shootStimulus(page, 'pzmr', 'reaction-restart-used-hint');
  // The hint sits beside the block's root and sets back the 0.3.0 font itself (spec §9.6, stimulus.css).
  expect(await computedStyles(page, '.session-hint', ['font-family', 'font-size', 'line-height', 'font-weight', 'color', 'position', 'top', 'text-align', 'margin-top'])).toEqual({
    'font-family': STIMULUS_FONT,
    'font-size': '16px',
    'line-height': '24px',
    'font-weight': '400',
    color: 'rgb(154, 154, 154)',
    position: 'fixed',
    top: '4px',
    'text-align': 'center',
    'margin-top': '0px',
    background: 'rgb(31, 31, 31)',
  });
  await setPressDelay(page, 280);

  // A diagnostic shows no result card between its tasks (§7.10).
  expect(await playSession(page, { stopAt: 'instruction' })).not.toContain('result');
  await untilInstruction(page, 'rdo');
  await begin(page);
  await shootStimulus(page, 'rdo', 'reaction-rdo');

  await playSession(page, { stopAt: 'table' });
  await expect(page.locator('.table-grid')).toHaveAttribute('data-task', 'black_up');
  await shot(page, 'table-gorbov');

  await playSession(page, { stopAt: 'series' });
  await shot(page, 'numseries');
  // The number series of the check, as 0.3.0 drew it (spec §9.6): the root, the series and the answer field.
  expect(await computedStyles(page, '[data-screen="series"]', ROOT_PROPS)).toEqual(root('rgb(31, 31, 31)'));
  expect(await computedStyles(page, '.series-text', ['font-family', 'font-size', 'font-weight', 'line-height', 'color'])).toEqual({
    'font-family': STIMULUS_FONT,
    'font-size': '41.6px',
    'font-weight': '600',
    'line-height': '62.4px',
    color: 'rgb(232, 232, 232)',
    background: 'rgb(31, 31, 31)',
  });
  expect(await computedStyles(page, '.series-input', ['font-family', 'font-size', 'color', 'background-color', 'border-color', 'outline'])).toEqual({
    'font-family': STIMULUS_FONT,
    'font-size': '28.8px',
    color: 'rgb(232, 232, 232)',
    'background-color': 'rgb(42, 42, 42)',
    'border-color': 'rgb(58, 58, 58)',
    outline: 'rgb(214, 69, 69) solid 2px',
    background: 'rgb(42, 42, 42)',
  });
  // The time bar of a diagnostic series item, as 0.3.0 drew it (spec §9.6).
  expect(await computedStyles(page, '.series .timebar-wrap', ['margin-top'])).toMatchObject({ 'margin-top': '32px' });
  expect(await computedStyles(page, '.series .timebar', ['height', 'background-color'])).toMatchObject({ height: '4px', 'background-color': 'rgb(58, 58, 58)' });
  expect(await computedStyles(page, '.series .timebar-fill', ['height', 'background-color'])).toMatchObject({ height: '4px', 'background-color': 'rgb(154, 154, 154)' });
  expect(await computedStyles(page, '.series .timebar-wrap .muted', ['font-family', 'font-size', 'color'])).toMatchObject({
    'font-family': STIMULUS_FONT,
    'font-size': '16px',
    color: 'rgb(154, 154, 154)',
  });

  // The W2 segments at their diagnostic levels: Помехоустойчивость L 8 (7 figures, flicker; window 456 ms),
  // Струп L 8 (3 colours, key legend; 1099 ms), Переключение правил L 5 (cue 475 ms ahead; 1369 ms).
  // Presses at 350 ms keep a 106 ms margin to the 456 ms window under a loaded runner; shootNoisy retries a
  // trial whose stimulus went before the shot was done.
  await untilInstruction(page, 'pomeh');
  await setPressDelay(page, 350);
  await begin(page);
  await shootNoisy(page, 'reaction-pomeh-noisy');
  await setPressDelay(page, 280);

  await untilInstruction(page, 'stroop');
  await setPressDelay(page, 800);
  await begin(page);
  await shootStimulus(page, 'stroop', 'reaction-stroop');
  await expect(page.locator('.reaction-legend')).toBeVisible();
  await setPressDelay(page, 280);

  await untilInstruction(page, 'taskswitch');
  await setPressDelay(page, 800);
  await begin(page);
  await shootCue(page, 'reaction-taskswitch-cue');
  await shootStimulus(page, 'taskswitch', 'reaction-taskswitch');
  await setPressDelay(page, 280);

  // The span protocol: digits only.
  await untilInstruction(page, 'memory');
  await begin(page);
  await shootMemoryTrial(page, { fixation: 'memory-fixation', row: 'memory-digit' });
  await answerMemoryTrial(page, 'memory-answer-digits');

  await playSession(page, {
    onScreen: async (kind) => {
      if (kind !== 'done') return;
      const results = page.getByRole('table', { name: 'Результаты диагностики' });
      await expect(results.locator('tbody tr')).toHaveCount(12);
      // The restart by Escape is in its row; the details lines under the table; the table fits without a scroll.
      await expect(results.locator('tbody tr').first().locator('td').last()).toHaveText('да');
      await expectFitsWidth(page.locator('[data-screen="done"]'), '«Сессия завершена»');
      await shot(page, 'done-diagnostic');
      await results.evaluate((el) => { el.scrollIntoView({ block: 'start' }); });
      await shot(page, 'done-diagnostic-table');
      const details = page.getByRole('list', { name: 'Подробности диагностики' });
      await expect(details.getByRole('listitem')).toHaveCount(4);
      await details.evaluate((el) => { el.scrollIntoView({ block: 'center' }); });
      await shot(page, 'done-diagnostic-details');
    },
  });
  await expect(page.getByRole('table', { name: 'Результаты диагностики' })).toBeVisible();
  await primary(page);
  await screenIs(page, 'home');
  // The check made card 2 done (the done row of mockup frame 1б); card 1, still to do, is the expanded one.
  await expect(dayCard(page, 'reaction')).toHaveAttribute('data-state', 'done');
  await expect(dayCard(page, 'logic')).toHaveAttribute('data-state', 'todo');
  await shot(page, 'home-check-done');

  await goTo(page, 'results');
  // «Результаты» after a check: its row opens «Подробнее» with the 0.3.0 Progress screen (U-R38).
  await page.locator('[data-screen="results"] [data-check]').click();
  await openProgress(page);
  await expect(page.locator('.chart-point').first()).toBeVisible();
  await shot(page, 'progress-full', true);
  // The W2 diagnostic charts: Помехоустойчивость, Струп, Переключение правил, Память.
  const pomehChart = page.locator('.chart-card').filter({ hasText: 'Реакция при помехах: разница, мс' });
  await pomehChart.scrollIntoViewIfNeeded();
  for (const title of ['Реакция при помехах: разница, мс', 'Цвет и слово: интерференция, мс', 'Смена правил: цена переключения, мс', 'Память: объём']) {
    await expect(page.locator('.chart-card').filter({ hasText: title }).locator('.chart-point'), title).not.toHaveCount(0);
  }
  await shot(page, 'progress-new-charts');
  await goTo(page, 'home');

  // The restore preview: this page's export, chosen in a fresh page with no history.
  const text = await exportedFile(page);
  const fresh = await freshPage(browser);
  await goTo(fresh.page, 'settings');
  await chooseExportFile(fresh.page, text);
  await expect(fresh.page.getByText(/^В файле:/)).toHaveText(/Новых: 1, уже есть: 0\./);
  await fresh.page.getByRole('heading', { name: 'Копия данных' }).scrollIntoViewIfNeeded();
  await expect(fresh.page.getByRole('button', { name: 'Восстановить', exact: true })).toBeInViewport();
  await shot(fresh.page, 'settings-restore-preview');
  await fresh.close();
  expect(fresh.errors, 'console errors of the fresh page').toEqual([]);

  // Two weeks later (the same history, 15 days older, in another fresh page): a regular check day.
  const older = text.replace(/"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)"/g, (_, iso: string) => JSON.stringify(new Date(Date.parse(iso) - 15 * 86_400_000).toISOString()));
  const later = await freshPage(browser);
  await restoreBundle(later.page, older);
  await expect(dayCard(later.page, 'reaction')).toContainText('Раз в две недели: те же упражнения, чтобы увидеть, что изменилось.');
  await shot(later.page, 'home-check-day');
  await later.close();
  expect(later.errors, 'console errors of the later page').toEqual([]);
});

/** One set of «Счёт и логика» in a seeded history: `correct` of a whole set right, every task at D_eff `d`. */
interface SeededSet {
  exercise: LogicExerciseId;
  correct: number;
  d?: number;
}

/**
 * An export file of sets of «Счёт и логика», seeded through the restore as the controller stores them: each day one
 * `logic` session at local noon `daysAgo` local days before the page's today (in the page's time zone), finished 30
 * minutes later; one block per set five minutes apart, its tasks stored three minutes after its start, right but the
 * last `SET_SIZE − correct`. Written by the app's own exportBundle, so a restore reads it as a real file.
 */
async function setsBundle(page: Page, days: readonly { daysAgo: number; sets: readonly SeededSet[] }[]): Promise<string> {
  const noons = await page.evaluate(
    (ns) =>
      ns.map((n) => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        d.setHours(12, 0, 0, 0);
        return d.getTime();
      }),
    days.map((d) => d.daysAgo),
  );
  const repo = new MemoryRepository();
  for (const [i, day] of days.entries()) {
    const start = noons[i] as number;
    const at = (minutes: number): string => new Date(start + minutes * 60_000).toISOString();
    const sessionId = `e2e-logic-${String(i)}`;
    await repo.createSession({ id: sessionId, startedAt: at(0), endedAt: at(30), kind: 'logic', phase: 'base', appVersion: '0.3.0' });
    for (const [k, set] of day.sets.entries()) {
      const blockId = `${sessionId}-set-${String(k)}`;
      const total = SET_SIZE[set.exercise];
      const d = set.d ?? 1000;
      const items = Array.from({ length: total }, (_, n): LogicItemRow => ({
        id: `${blockId}-${String(n)}`,
        blockId,
        family: PATTERN_IDS[set.exercise][0],
        seed: n + 1,
        difficulty: d,
        answer: 0,
        given: null,
        correct: n < set.correct,
        timeMs: 9_000,
        timeLimitMs: 30_000,
        at: at(5 * k + 4),
        answerText: '1',
        givenText: n < set.correct ? '1' : '2',
        dEff: d,
        reviewStage: null,
      }));
      const row: BlockRow = {
        id: blockId,
        sessionId,
        module: set.exercise,
        lBefore: 0,
        lAfter: 0,
        paramsJson: '{}',
        score: set.correct / total,
        flags: [],
        startedAt: at(5 * k + 1),
        summaryJson: JSON.stringify({ correct: set.correct, total }),
      };
      await repo.addBlock(row, [], items);
    }
  }
  return exportBundle(repo, '0.3.0');
}

/** Presses Enter on «Сегодня» until the session is up: the page listens from the task after it is drawn (useKeyDown). */
async function enterUntilSession(page: Page): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Enter');
    await expect(page.locator('.session')).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

test('screens: «Сегодня» — the first day, the taper, both cards to do, card 1 done, card 2 started, all done (mockup frames 1а, 1б)', async ({ page }) => {
  await openApp(page, E2E_URL);
  const logic = dayCard(page, 'logic');
  const card = dayCard(page, 'reaction');
  const minutes = (c: typeof card) => c.locator('.part-head span');
  // The first day: «Счёт и логика» expanded with its four sets and their lines (§6.2, §8.2); «Проверка», the first
  // one, in one line.
  await expect(logic).toHaveAttribute('data-state', 'todo');
  await expect(logic.locator('li b')).toHaveText(['Устный счёт', 'Счёт на бумаге', 'Слова', 'Проценты и дроби']);
  await expect(logic.locator('li span')).toHaveText(['быстрый счёт в уме', 'умножение и деление в столбик', 'близкие и противоположные по смыслу', 'скидки, доли, пропорции']);
  // A new learner's sets at twice the time (0.5.1): 6 + 12 + 6 + 10 and a minute a set.
  await expect(minutes(logic)).toHaveText('около 38 минут');
  await expect(card).toHaveAttribute('data-state', 'todo');
  await expect(card).toContainText('Первый замер: с ним будем сравнивать следующие.');
  await expect(card.locator('li')).toHaveCount(0);
  await shot(page, 'home-first-day');
  // Keyboard only: Tab goes through the four items of the bar, then the link to the test date, the main button of card 1,
  // the button of card 2 and the link under it; Enter on a link never starts a card.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Указать дату теста' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(logic.locator('[data-action="primary"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card.locator('[data-action="secondary"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card.locator('[data-postpone]')).toBeFocused();

  // Five days before the test: the line of the taper; card 1 is three sets, card 2 put off is a training of 9 minutes.
  await goTo(page, 'settings');
  await page.getByLabel('Дата теста').fill(await pageDate(page, 5));
  await goTo(page, 'home');
  await postponeCheck(page);
  await expect(logic.locator('li b')).toHaveText(['Устный счёт', 'Счёт на бумаге', 'Слова']);
  await expect(minutes(logic)).toHaveText('около 27 минут');
  await expect(minutes(card)).toHaveText('около 9 минут');
  await expect(page.getByText('Последние дни перед тестом: тренировки короче. Тренируйся утром и высыпайся.')).toBeVisible();
  await shot(page, 'home-taper');
  // The test day itself: «Устный счёт» only.
  await goTo(page, 'settings');
  await page.getByLabel('Дата теста').fill(await pageDate(page, 0));
  await goTo(page, 'home');
  await expect(logic.locator('li b')).toHaveText(['Устный счёт']);
  await expect(minutes(logic)).toHaveText('около 7 минут');

  // A usual day of the first weeks (frame 1а): both cards to do, card 1 expanded, card 2 in one line.
  await goTo(page, 'settings');
  await page.getByRole('button', { name: 'Убрать дату' }).click();
  await goTo(page, 'home');
  await expect(minutes(logic)).toHaveText('около 38 минут');
  await expect(minutes(card)).toHaveText('около 15 минут');
  await expect(card.locator('.part p')).toHaveText(/^Разминка · Реакция с выбором · /);
  await expect(card.locator('[data-action]')).toHaveAttribute('data-action', 'secondary');
  await shot(page, 'home-both-todo');

  // Enter starts card 1: its session in the paper world, the rule of its first set; left there, the card is still to do.
  await enterUntilSession(page);
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
  await playSession(page, { stopAt: 'instruction' });
  await expect(page.locator('[data-screen="instruction"]')).toHaveAttribute('data-exercise', 'mental');
  await endSession(page, 'home');
  await expect(logic).toHaveAttribute('data-state', 'todo');

  // Card 1 done today (seeded: yesterday «Задачи» 7 of 8, today 3 of 8): its line names the weaker one, card 2 is
  // expanded and Enter starts it (frame 1б).
  await restoreBundle(
    page,
    await setsBundle(page, [
      { daysAgo: 1, sets: [{ exercise: 'problems', correct: 7 }] },
      { daysAgo: 0, sets: [{ exercise: 'mental', correct: 18 }, { exercise: 'written', correct: 5 }, { exercise: 'words', correct: 13 }, { exercise: 'problems', correct: 3 }] },
    ]),
  );
  await expect(logic).toHaveAttribute('data-state', 'done');
  await expect(logic.locator('.done')).toHaveText('Сделано · слабее обычного: Задачи');
  await expect(card.locator('li b').first()).toHaveText('Разминка');
  await expect(card.locator('[data-action]')).toHaveAttribute('data-action', 'primary');
  // `-seeded`: the shots of a played day, `home-one-done` and `home-all-done`, are taken in day.spec.ts.
  await shot(page, 'home-one-done-seeded');

  // Enter on the page starts card 2: the click on «Сегодня» left no focus on the bar (ruling U-R31). Left at the rule of
  // its second exercise, the card is started: «Продолжить».
  await enterUntilSession(page);
  await untilInstruction(page, 'szmr');
  await endSession(page, 'home');
  await expect(card).toHaveAttribute('data-state', 'started');
  await expect(card.locator('[data-action]')).toHaveText(/^Продолжить/);
  await shot(page, 'home-started');

  // The rest of the card to its end: both done, the lines of their results, nothing left today.
  await startCard(page);
  await playSession(page);
  await primary(page);
  await screenIs(page, 'home');
  await expect(card).toHaveAttribute('data-state', 'done');
  await expect(logic).toHaveAttribute('data-state', 'done');
  await expect(page.getByText('На сегодня всё. До завтра.')).toBeVisible();
  await shot(page, 'home-all-done-seeded');
});

/**
 * A month of the card «Реакция и внимание» for «Результаты»: «Реакция с выбором» better than two weeks ago, «Простая
 * реакция» only recently (no data then), «Цвет и слово» on another band then, «Поймай момент», the table and «Память».
 * Every part has a band (a training's first «Простая реакция» without one would be an old warm-up, U-R13).
 */
function resultsHistory(): { daysAgo: number; blocks: Partial<BlockRow>[] }[] {
  const counts = { hit: 20, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };
  const reaction = (module: ModuleId, medianRt: number, band = 1): Partial<BlockRow> => ({
    module,
    lBefore: 6,
    lAfter: 6,
    paramsJson: JSON.stringify({ windowMs: 600, band, bandLabel: `полоса ${String(band)}`, layout: 'keyboard' }),
    summaryJson: JSON.stringify({ n: 20, medianRt, meanRt: medianRt + 12, counts }),
  });
  const rdo = (miss: number): Partial<BlockRow> => ({
    module: 'rdo',
    paramsJson: JSON.stringify({ periodMs: 2000, toleranceMs: 55, layout: 'keyboard' }),
    summaryJson: JSON.stringify({ n: 20, counts, meanAbsErrorMs: miss, meanSignedErrorMs: -4 }),
  });
  const gorbov = (seconds: number): Partial<BlockRow> => ({
    module: 'gorbov',
    paramsJson: JSON.stringify({ task: 'alternate', timeLimitMs: 240_000 }),
    summaryJson: JSON.stringify({ task: 'alternate', timeMs: seconds * 1000, errors: 1 }),
  });
  const memory = (positions: number): Partial<BlockRow> => ({
    module: 'memory',
    paramsJson: JSON.stringify({ mode: 'digits', length: 6 }),
    summaryJson: JSON.stringify({ mode: 'digits', length: 6, positionsCorrect: positions, exact: 4, answers: Array.from({ length: 10 }, () => ({ given: [] })) }),
  });
  const days = [20, 16, 12, 9, 6, 4, 2, 1];
  const szmr = [330, 325, 320, 312, 305, 300, 298, 301];
  const miss = [40, 38, 35, 30, 28, 26, 25, 24];
  const table = [130, 128, 125, 120, 118, 115, 112, 110];
  const positions = [48, 48, 49, 50, 51, 51, 52, 51];
  return days.map((daysAgo, i) => ({
    daysAgo,
    blocks: [
      reaction('szmr', szmr[i] as number),
      ...(daysAgo <= 6 ? [reaction('pzmr', 240 - i)] : []),
      ...(daysAgo === 20 ? [reaction('stroop', 640, 0)] : daysAgo <= 4 ? [reaction('stroop', 612)] : []),
      rdo(miss[i] as number),
      gorbov(table[i] as number),
      memory(positions[i] as number),
    ],
  }));
}

test('screens: «Результаты» — the rows, the page of an exercise, «Подробнее» (mockup frame 8; spec §7.11, §8.1)', async ({ page }) => {
  await openApp(page, E2E_URL);
  await restoreBundle(page, await historyBundle(page, { sessions: resultsHistory() }));
  await goTo(page, 'results');
  const results = page.locator('[data-screen="results"]');
  const row = (exercise: string) => results.locator(`button[data-exercise="${exercise}"]`);
  const cells = async (exercise: string): Promise<string[]> => (await row(exercise).locator('span').allInnerTexts()).map((t) => t.trim());
  // Section 2 before any set: its column heads, nine rows «ещё не тренировал» without a word (§7.11).
  const sets = page.getByRole('region', { name: 'Счёт и логика' });
  await expect(sets.locator('.row.is-head span')).toHaveText(['', 'обычно верно', 'сложность']);
  await expect(sets.locator('button[data-exercise]')).toHaveCount(9);
  for (const r of await sets.locator('button[data-exercise]').all()) expect((await r.locator('span').allInnerTexts()).slice(1).map((t) => t.trim())).toEqual(['ещё не тренировал', '']);
  await expect(results.locator('button[data-exercise]')).toHaveCount(19);
  expect(await cells('szmr')).toEqual(['Реакция с выбором', '309\u00a0мс', '328\u00a0мс', 'лучше']);
  expect(await cells('pzmr')).toEqual(['Простая реакция', '235\u00a0мс', 'нет данных', '']);
  expect(await cells('stroop')).toEqual(['Цвет и слово', '612\u00a0мс', 'сравнить пока не с чем']);
  expect(await cells('rdo')).toEqual(['Поймай момент', 'мимо на 29\u00a0мс', 'на 39\u00a0мс', 'лучше']);
  expect(await cells('gorbov')).toEqual(['Красно-чёрная таблица', '1\u00a0мин 59\u00a0с', '2\u00a0мин 09\u00a0с', 'лучше']);
  expect(await cells('memory')).toEqual(['Память', 'запоминаешь 84\u00a0%', '80\u00a0%', 'так же']);
  expect(await cells('gonogo')).toEqual(['Нажать или удержаться', 'ещё не тренировал', '', '']);
  await expectFitsWidth(page.locator('html'), 'the page');

  // The keyboard: after the last item of the bar, Tab reaches the rows in order, section 2 first.
  await page.locator('[data-nav="settings"]').focus();
  await page.keyboard.press('Tab');
  await expect(row('mental')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(row('written')).toBeFocused();
  await row('szmr').focus();
  await page.keyboard.press('Enter');
  await screenIs(page, 'results-exercise');
  const exercise = page.locator('[data-screen="results-exercise"]');
  await expect(exercise.getByRole('heading', { level: 1 })).toHaveText('Реакция с выбором');
  await expect(exercise.locator('.chart-point')).toHaveCount(8);
  await expect(exercise.getByText(/^Обычно: 309\sмс$/u)).toBeVisible();
  await expect(exercise.getByText(/^Лучший: 298\sмс \(\d+ [а-я]+\)$/u)).toBeVisible();
  await expect(page.locator('[data-nav="results"]')).toHaveAttribute('aria-current', 'page');
  await shot(page, 'results-exercise-device');
  await page.setViewportSize({ width: 1280, height: 720 });
  const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight);
  expect(fits, 'the page of an exercise fits 1280×720 without a scrollbar').toBe(true);
  await shot(page, 'results-exercise-device-720');
  await page.setViewportSize({ width: 1280, height: 800 });
  // Esc goes back to the section, the focus on the row it came from.
  await page.keyboard.press('Escape');
  await screenIs(page, 'results');
  await expect(row('szmr')).toBeFocused();

  // «Подробнее»: folded; open, the old «Прогресс» inside, up to 880 px wide; nothing sticks out sideways.
  await expect(page.getByRole('region', { name: 'Прогресс' })).toHaveCount(0);
  await openProgress(page);
  await expect(page.getByRole('table', { name: 'История сессий' }).locator('tbody tr')).toHaveCount(8);
  const width = await page.locator('.results-more > .progress').evaluate((el) => el.getBoundingClientRect().width);
  expect(width).toBeLessThanOrEqual(880);
  await expectFitsWidth(page.locator('html'), 'the page with «Подробнее» open');
  await page.locator('[data-screen="results"] > details > summary').evaluate((el) => { el.scrollIntoView({ block: 'start' }); });
  await shot(page, 'results-details-open');

  // A month of sets (mockup frame 8, section 2): «Устный счёт» on harder tasks for two weeks, «Задачи» on easier ones,
  // «Слова» twice this week, «Пословицы» never.
  const days = (list: readonly number[], set: (daysAgo: number) => SeededSet[]) => list.map((daysAgo) => ({ daysAgo, sets: set(daysAgo) }));
  const month = [
    ...days([30, 26, 22, 18, 13, 9, 5, 2], (n) => [{ exercise: 'mental', correct: 18, d: n >= 14 ? 900 : 1300 }]),
    ...days([27, 20, 16, 12, 6, 3], (n) => [{ exercise: 'problems', correct: n >= 14 ? 6 : 4, d: n >= 14 ? 1100 : 700 }]),
    ...days([25, 18, 11, 4], () => [{ exercise: 'written', correct: 4, d: 880 }]),
    ...days([28, 21, 15, 10, 1], (n) => [{ exercise: 'percent', correct: 7, d: n >= 14 ? 900 : 1250 }]),
    ...days([7, 1], () => [{ exercise: 'words', correct: 13 }]),
  ];
  await goTo(page, 'home');
  await restoreBundle(page, await setsBundle(page, month));
  await goTo(page, 'results');
  expect(await cells('mental')).toEqual(['Устный счёт', '18 из 20', 'растёт']);
  expect(await cells('problems')).toEqual(['Задачи', '5 из 8', 'снижается']);
  expect((await cells('written')).slice(0, 2)).toEqual(['Счёт на бумаге', '4 из 6']);
  expect((await cells('percent')).slice(0, 2)).toEqual(['Проценты и дроби', '7 из 10']);
  for (const e of ['written', 'percent']) expect(['растёт', 'снижается', 'без изменений']).toContain((await cells(e))[2]);
  expect(await cells('words')).toEqual(['Слова', '13 из 16', 'мало данных']);
  expect(await cells('proverbs')).toEqual(['Пословицы', 'ещё не тренировал', '']);
  await expect(row('mental')).toHaveAttribute('aria-label', 'Устный счёт: обычно верно 18 из 20, сложность растёт');
  await expectFitsWidth(page.locator('html'), 'the page with sets');
  await shot(page, 'results');
  await shot(page, 'results-full', true);

  // The page of «Устный счёт»: the rating after each set, a line without numbers, its caption, «Обычно верно»,
  // «Лучший набор»; it fits 1280×720; Esc goes back to its row.
  await row('mental').click();
  await screenIs(page, 'results-exercise');
  await expect(exercise.getByRole('heading', { level: 1 })).toHaveText('Устный счёт');
  const chart = exercise.getByRole('img');
  await expect(chart.locator('circle')).toHaveCount(8);
  await expect(chart.locator('text')).toHaveText([/^\d{1,2} [а-я]+$/u, /^\d{1,2} [а-я]+$/u]);
  await expect(exercise.getByText('Чем выше линия, тем сложнее задания, которые ты решаешь.')).toBeVisible();
  await expect(exercise.getByText('Обычно верно: 18 из 20')).toBeVisible();
  await expect(exercise.getByText(/^Лучший набор: 18 из 20 \(\d+ [а-я]+\)$/u)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
  await shot(page, 'results-exercise-paper');
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight), 'the page of a set exercise fits 1280×720').toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.keyboard.press('Escape');
  await screenIs(page, 'results');
  await expect(row('mental')).toBeFocused();
});

test('screens: a training session with pause, result cards and the end of the card; schulte', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startTraining(page);
  // Every screen of the card «Реакция и внимание» is the device's (spec §12.5).
  const device = async (): Promise<void> => {
    await expect(page.locator('html')).toHaveAttribute('data-world', 'device');
  };
  await playSession(page, { stopAt: 'instruction', onScreen: device });
  await device();
  await pauseWithEscape(page);
  await shot(page, 'pause');
  // Esc outside a part: nothing stopped, so the main action goes on (U-R6).
  await expect(page.locator('[data-screen="pause"] [data-action="primary"]')).toHaveText('Продолжить');
  await primary(page);

  // The first result of the day is «Реакция с выбором»'s (the warm-up has none): the device panel, «Подробнее» folded,
  // in both windows of §9.7; folded, it fits the smaller one.
  let resultShot = false;
  await playSession(page, {
    onScreen: async (kind) => {
      await device();
      if (kind === 'done') {
        // The end of the card opens with the focus on its heading; Tab reaches «На главную».
        await expect(page.locator('[data-screen="done"] h2')).toBeFocused();
        await shot(page, 'card-done-flow');
        await page.setViewportSize({ width: 1280, height: 720 });
        await shot(page, 'card-done-flow-720');
        await expectFitsViewport(page, 'the end of the card');
        await page.setViewportSize({ width: 1280, height: 800 });
        return;
      }
      if (kind !== 'result' || resultShot) return;
      resultShot = true;
      const card = page.locator('[data-screen="result"]');
      await expect(card).toHaveAttribute('data-exercise', 'szmr');
      await expect(card.locator('h2')).toHaveText('Реакция с выбором');
      await expect(card.locator('[data-action="primary"]')).toBeFocused();
      await shot(page, 'result-device');
      await page.setViewportSize({ width: 1280, height: 720 });
      await shot(page, 'result-device-720');
      await expectFitsViewport(page, 'the result card, «Подробнее» folded');
      await page.setViewportSize({ width: 1280, height: 800 });
    },
  });
  expect(resultShot).toBe(true);
  await screenIs(page, 'done');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(/^Готово · \d+ минут[аы]?$/);
  await primary(page);

  /** The grid size of every Шульте table played; the bot finishes each one. */
  const grids: number[] = [];
  const recordGrid = async (kind: Screen): Promise<void> => {
    if (kind === 'table') grids.push(Math.round(Math.sqrt(await page.locator('.table-grid .table-cell').count())));
  };
  // The first days' plan has no Шульте (W2-R11): the table is opened from free training.
  await startExercise(page, 'schulte');
  await untilInstruction(page, 'schulte');
  await begin(page);
  await expect(page.locator('.table-grid')).toHaveAttribute('data-task', 'schulte');
  await shot(page, 'table-schulte');
  // A free Шульте at this scale is one table (§6.4): its result, then «Готово» back to «Упражнения».
  await playSession(page, { onScreen: recordGrid });
  await screenIs(page, 'exercises');

  // The second session's result compares with the first one's: «обычно» (§7.2).
  await startExercise(page, 'schulte');
  await playSession(page, { stopAt: 'result', onScreen: recordGrid });
  const card = page.locator('[data-screen="result"]');
  await expect(card).toContainText(/Таблица за \d+,\d\sс · обычно \d+,\d\sс/);
  await shot(page, 'result-device-usual');
  await playSession(page, { onScreen: recordGrid });
  await screenIs(page, 'exercises');

  // «Прогресс» shows the largest finished grid.
  expect(grids[0]).toBe(5);
  const n = String(Math.max(...grids));
  await goTo(page, 'results');
  await openProgress(page);
  const schulte = page.getByRole('table', { name: 'Оценка по модулям' }).getByRole('row', { name: new RegExp(`^Поиск чисел — ${n}×${n} `) });
  await expect(schulte.getByRole('cell').filter({ hasText: /^\d+,\d\sс \/ \d+,\d\sс$/ })).toHaveCount(1);
  // Trained and untrained modules side by side: the right-aligned column («282 мс / 282 мс», «ещё не
  // тренировался») keeps each cell on one line.
  const cells = page.getByRole('table', { name: 'Оценка по модулям' }).locator('tbody td.num');
  await expect(cells.filter({ hasText: 'ещё не тренировался' })).not.toHaveCount(0);
  for (const cell of await cells.all()) {
    expect(await lineCount(cell), await cell.innerText()).toBe(1);
  }
  // Trained rows too: the table fits its section at 1280×800, the page does not scroll sideways (A-R24).
  await expectFitsWidth(page.getByRole('region', { name: 'Оценка по модулям' }), '«Оценка по модулям»');
  await expectFitsWidth(page.locator('html'), 'the page');
  await shot(page, 'progress-assessment', true);
});

test('screens: the result card names the errors of a part (U-R29)', async ({ page }) => {
  // Scale 0.3: 5 minutes of «Простая реакция» at 15 signals are 3 parts of 5 signals (§6.4).
  await openApp(page, '/?e2e=1&scale=0.3');
  await startExercise(page, 'pzmr');
  await playSession(page, { stopAt: 'instruction' });
  // The first part pressed 40 ms after every signal: false starts. The others perfect.
  await setPressDelay(page, 40);
  await begin(page);
  await expect(page.locator('[data-screen="rest"]')).toBeVisible({ timeout: 30_000 });
  await cancelPendingPresses(page);
  await setPressDelay(page, 280);
  await playSession(page, { stopAt: 'result' });
  const card = page.locator('[data-screen="result"]');
  // «Подробнее» opens like a user opens it: folded, its rows are hidden.
  const folded = card.locator('summary');
  if ((await folded.count()) > 0) await folded.click();
  const details = card.getByRole('list', { name: 'Подробнее' }).getByRole('listitem');
  if ((await card.getAttribute('data-verdict')) === 'none' && (await details.count()) === 0) {
    // Every part dropped frames (headless Chromium can): nothing counted, and the card says so (§7.7).
    await expect(card).toContainText('Компьютер притормозил — результат мог получиться неточным и не засчитан.');
  } else {
    await expect(details.filter({ hasText: /^Раньше сигнала: [1-9]\d*$/ })).toHaveCount(1);
    await expect(details.filter({ hasText: /^Верных нажатий: \d+ из \d+$/ })).toHaveCount(1);
    await expect(card).toContainText(/\d+ раза? нажал раньше сигнала\. Дождись сигнала — потом нажимай\./);
  }
  await shot(page, 'result-device-errors');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'result-device-errors-720');
  await page.setViewportSize({ width: 1280, height: 800 });
  // The last result of a free exercise: «Готово», back to «Упражнения» (§7.9).
  await expect(card.locator('[data-action="primary"]')).toHaveAccessibleName('Готово (Enter)');
  await primary(page);
  await screenIs(page, 'exercises');
});

declare global {
  interface Window {
    __markInk?: () => { at: number; ink: number } | null;
  }
}

/**
 * Installs `window.__markInk` (once per page): the pixels of the mark's colour (MARK_COLOR #bdbdbd of
 * src/runtime/canvasRenderer.ts) in the rows around 5/6 of the reaction canvas's height, where the mark after a trial
 * is drawn (F15, Р23), with the time of the read; null without a canvas.
 */
async function installMarkInk(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__markInk = () => {
      const canvas = document.querySelector<HTMLCanvasElement>('.reaction canvas');
      const ctx = canvas?.getContext('2d') ?? null;
      if (canvas === null || ctx === null || canvas.width === 0 || canvas.height === 0) return null;
      const { width: w, height: h } = canvas;
      const side = Math.min(w, h);
      const data = ctx.getImageData(0, Math.round((5 * h) / 6 - 0.04 * side), w, Math.round(0.08 * side)).data;
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 0xbd && data[i + 1] === 0xbd && data[i + 2] === 0xbd) ink++;
      }
      return { at: performance.now(), ink };
    };
  });
}

/**
 * Shoots the mark after a trial (F15): it is on screen 150 ms, until the next onset at the latest. The shot counts when
 * the mark is there before and after it, less than its 150 ms apart, with no stimulus shown in between (the same
 * stimulus count), so it was on screen throughout; otherwise the next trial's mark is tried.
 */
async function shootMark(page: Page, name: string): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const before = await waitValue(
      page,
      () => {
        const m = window.__markInk?.() ?? null;
        return m !== null && m.ink > 50 ? { ...m, index: window.__bot?.stimuli.length ?? 0 } : null;
      },
      null,
      30_000,
    );
    await shot(page, name);
    const after = await page.evaluate(() => {
      const m = window.__markInk?.() ?? null;
      return m === null ? null : { ...m, index: window.__bot?.stimuli.length ?? 0 };
    });
    if (after !== null && after.ink > 50 && after.index === before.index && after.at - before.at < 150) return;
  }
  throw new Error(`${name}: no mark stayed on screen through the screenshot`);
}

/**
 * Shoots the next stimulus of `module` that stays on screen through the shot (the bot answers it `delay` ms after its
 * onset); otherwise the next one is tried.
 */
async function shootStimulusRetry(page: Page, module: string, name: string): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const seen = await page.evaluate((m) => window.__bot?.stimuli.filter((s) => s.module === m).length ?? 0, module);
    await page.waitForFunction(
      ({ m, n }) => (window.__bot?.stimuli.filter((s) => s.module === m).length ?? 0) > n,
      { m: module, n: seen },
      // A block that runs out of trials fails here, not at the test's timeout.
      { polling: 'raf', timeout: 30_000 },
    );
    await shot(page, name);
    const onScreen = await page.evaluate((m) => {
      const last = window.__bot?.stimuli.filter((s) => s.module === m).at(-1);
      return last?.answerAt != null && performance.now() < last.answerAt;
    }, module);
    if (onScreen) return;
  }
  throw new Error(`${name}: no stimulus stayed on screen through the screenshot`);
}

/** 20 clean hit RTs around `median` (±30 ms), as a stored block keeps them. */
const hitsAround = (median: number): number[] => Array.from({ length: 20 }, (_, i) => median - 30 + 3 * i + (i % 2));

/**
 * The history of a user on day 23 of the course (eight training days, so today plays the primary layout): ПЗМР at level
 * 14 on load band 3 since the first day of 0.3.0 (the day before had a 0.2.0 block without a band, so the level chart
 * has its break), a warm-up on every day (the form of the day and the window floor of band 3, about 1.2 × 440 ms), five
 * test-format runs (today's is СЗМР), РДО at each speed, a block counted as 0 and two restarts, one overload block.
 */
function trainingHistory(): { daysAgo: number; blocks: Partial<BlockRow>[] }[] {
  const band3 = JSON.stringify({ band: 3, bandLabel: 'интервал 0,3–3 с, помехи', layout: 'keyboard' });
  const warmup = (median: number): Partial<BlockRow> => ({
    module: 'pzmr',
    lBefore: 13,
    lAfter: 13,
    flags: ['warmup'],
    paramsJson: band3,
    summaryJson: JSON.stringify({ cleanHitRts: hitsAround(median) }),
  });
  const pzmrBlock = (median: number, summary: Record<string, unknown> = {}): Partial<BlockRow> => ({
    module: 'pzmr',
    lBefore: 13,
    lAfter: 14,
    paramsJson: band3,
    summaryJson: JSON.stringify({ cleanHitRts: hitsAround(median), ...summary }),
  });
  const run = (module: ModuleId, mean: number): Partial<BlockRow> => ({
    module,
    flags: ['test_format'],
    summaryJson: JSON.stringify({ testFormat: { mean, sd: 30 + (mean % 7), errors: 1, falseStarts: 0, thirds: [mean, mean, mean] } }),
  });
  const rdo = (periodMs: number, bias: number): Partial<BlockRow> => ({
    module: 'rdo',
    lBefore: 5,
    lAfter: 5,
    paramsJson: JSON.stringify({ periodMs, layout: 'keyboard' }),
    summaryJson: JSON.stringify({ meanSignedErrorMs: bias, meanAbsErrorMs: Math.abs(bias) + 20 }),
  });
  const counts = { hit: 14, wrong: 2, miss: 2, late: 1, false_start: 1, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };
  return [
    { daysAgo: 22, blocks: [{ module: 'pzmr', lBefore: 10, lAfter: 12 }] },
    { daysAgo: 20, blocks: [run('pzmr', 262), warmup(450), pzmrBlock(445)] },
    { daysAgo: 16, blocks: [run('szmr', 400), warmup(440), pzmrBlock(440)] },
    { daysAgo: 12, blocks: [run('pzmr', 255), warmup(430), pzmrBlock(435), rdo(1500, -14)] },
    { daysAgo: 10, blocks: [warmup(445), pzmrBlock(440), rdo(2000, -6)] },
    {
      daysAgo: 8,
      blocks: [run('gonogo', 330), warmup(425), { module: 'gonogo', lBefore: 3, lAfter: 1, flags: ['discarded'], summaryJson: JSON.stringify({ discarded: { reason: 'user', progress: 0.45 } }) }, pzmrBlock(430), rdo(3000, 3)],
    },
    {
      daysAgo: 4,
      blocks: [
        run('pzmr', 248),
        warmup(435),
        { module: 'szmr', lBefore: 6, lAfter: 6, flags: ['overload'], paramsJson: JSON.stringify({ band: 1, loadBand: 2 }), summaryJson: JSON.stringify({ counts }) },
        pzmrBlock(430, { restarts: [{ reason: 'user', progress: 0.1 }, { reason: 'focus_lost', progress: 0.5 }] }),
        rdo(4000, 11),
      ],
    },
    { daysAgo: 2, blocks: [warmup(440), pzmrBlock(435)] },
  ];
}

test('screens: the 0.3.0 training screens: run, warm-up, errors and floor, marks, counted Esc, Progress', async ({ page }) => {
  // A run, a warm-up, two free sessions and «Прогресс» at scale 0.3 (ПЗМР blocks of 5 signals).
  test.setTimeout(360_000);
  await openApp(page, '/?e2e=1&scale=0.3');
  await installMarkInk(page);
  await restoreBundle(page, await historyBundle(page, { sessions: trainingHistory() }));
  // No check in this history: put off, the card is a training; its first exercise is the long series (§8.2). Card 1,
  // still to do, is the expanded one: card 2 names its exercises in one line.
  await postponeCheck(page);
  await expect(dayCard(page, 'reaction').locator('.part p')).toHaveText(/^Длинная серия: реакция с выбором · /);
  await shot(page, 'home-test-format-day');

  // The run opens the session: its instruction (the long series a badge, §8.4), its block, its result against the one
  // earlier СЗМР run.
  await startCard(page);
  await playSession(page, { stopAt: 'instruction' });
  await expect(page.locator('[data-screen="instruction"]').getByRole('list', { name: 'Значки' })).toContainText(/^Длинная серия: /);
  await shot(page, 'instruction-test-format');
  await playSession(page, { stopAt: 'result' });
  const result = page.locator('[data-screen="result"]');
  await expect(result).toHaveAttribute('data-exercise', 'szmr');
  await expect(result.locator('h2')).toHaveText('Длинная серия: реакция с выбором');
  if ((await result.getAttribute('data-verdict')) !== 'none') await expect(result).toContainText(/\d+\sмс · обычно 400\sмс/);
  await shot(page, 'result-long-run-flow');
  await primary(page);

  // The warm-up at L_saved − 1 = 13 (band 3) has no result; the next exercise's names its form of the day against the
  // usual one (§7.6): the history has warm-ups on five of the last 14 days on that band.
  await playSession(page, { stopAt: 'result' });
  await result.locator('summary').click();
  const details = result.getByRole('list', { name: 'Подробнее' }).getByRole('listitem');
  await expect(details.filter({ hasText: /^Разминка сегодня: \d+\sмс · обычно \d+\sмс$/ })).toHaveCount(1);
  await expect(details.filter({ hasText: /^Ровность в разминке: \d+\sмс · обычно \d+\sмс$/ })).toHaveCount(1);
  await shot(page, 'result-device-warmup');
  await endSession(page, 'home');

  // Free ПЗМР at L 13: far distractors and the jittered circle; one false start («рано»), then hits on the floor. At this
  // scale it plays 3 parts (5 minutes × 0.3 at 15 signals, §6.4): the result comes after the last one only.
  await startExercise(page, 'pzmr');
  await playSession(page, { stopAt: 'instruction' });
  await setPressDelay(page, 40);
  await begin(page);
  await shootMark(page, 'reaction-mark-early');
  // The circle answered 450 ms after onset, inside the floor window: on screen long enough for the shot.
  await setPressDelay(page, 450);
  await shootStimulusRetry(page, 'pzmr', 'reaction-pzmr-jitter-noise');
  await setPressDelay(page, 280);
  // Between the parts one screen: the rest, or the rule with «Часть 2 из 3» when the level left the band of the rule
  // (the false starts may take it below band 3, whose rule names the distractors; §8.4).
  const between = page.locator('[data-screen="rest"][data-part="2"][data-parts="3"], [data-screen="instruction"]:has(.instruction-part)');
  await expect(between).toBeVisible({ timeout: 30_000 });
  await expect(between).toContainText('Часть 2 из 3');

  // The next part, stopped after 2 of its 5 signals: counted as 0, the level drops.
  const shown = await page.evaluate(() => window.__bot?.stimuli.length ?? 0);
  await primary(page);
  await playSession(page, { stopAt: 'reaction' });
  await page.waitForFunction((n) => (window.__bot?.stimuli.length ?? 0) >= n, shown + 2);
  await cancelPendingPresses(page);
  await pauseWithEscape(page);
  await expect(page.getByText(/^Блок прерван на \d+\s% — засчитан как 0, уровень [\d,]+\s→\s[\d,]+\.$/)).toBeVisible();
  await shot(page, 'pause-counted');
  await action(page, 'exit');
  await screenIs(page, 'exercises');

  // Free Струп at L 0, with the key legend: every press 40 ms after the word is early, and «рано» clears the legend.
  await startExercise(page, 'stroop');
  await playSession(page, { stopAt: 'instruction' });
  await setPressDelay(page, 40);
  await begin(page);
  await expect(page.locator('.reaction-legend')).toBeVisible();
  await shootMark(page, 'reaction-mark-legend');
  const legendTop = await page.locator('.reaction-legend').evaluate((el) => el.getBoundingClientRect().top);
  // The mark: bold text 0.06 of the canvas's shorter side high, centred at 5/6 of its height.
  const markBottom = await page.locator('.reaction canvas').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top + (5 * r.height) / 6 + 0.03 * Math.min(r.width, r.height);
  });
  expect(markBottom, 'the mark ends above the key legend').toBeLessThan(legendTop);
  await cancelPendingPresses(page);
  await setPressDelay(page, 280);
  await endSession(page, 'exercises');

  // «Прогресс»: each new section on its own, then the page; nothing sticks out sideways.
  await goTo(page, 'results');
  await openProgress(page);
  await expect(page.locator('.chart-point').first()).toBeVisible();
  await expectFitsWidth(page.locator('html'), 'the page');
  const section = (heading: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: heading, exact: true }) }).last();
  await expect(section('Форма дня').locator('.chart-band')).not.toHaveCount(0);
  await section('Форма дня').screenshot({ path: 'test-results/screens/progress-form-of-day.png' });
  await expect(section('Прогоны в формате теста').locator('.chart-band')).not.toHaveCount(0);
  await section('Прогоны в формате теста').screenshot({ path: 'test-results/screens/progress-test-format.png' });
  const levels = section('Уровни по модулям');
  await expect(levels.getByText(/^1,5\sс: −14\sмс \(1\sблок\) · 2\sс: −6\sмс \(1\sблок\) · 3\sс: \+3\sмс \(1\sблок\) · 4\sс: \+11\sмс \(1\sблок\)$/)).toBeVisible();
  await expect(levels.locator('.chart-marker')).not.toHaveCount(0);
  await levels.screenshot({ path: 'test-results/screens/progress-levels.png' });
  const discards = section('Прерванные блоки по неделям');
  await discards.screenshot({ path: 'test-results/screens/progress-discards.png' });
  await shot(page, 'progress-0.3.0-full', true);
});

/** Computed style properties read from an element; `background` is the colour that shows (see `computedStyles`). */
type Styles = Record<string, string>;

/**
 * The computed `props` of the first element matching `selector`, and `background`: its background colour or, while that
 * is transparent, the nearest ancestor's, the colour the element is seen on.
 */
async function computedStyles(page: Page, selector: string, props: readonly string[]): Promise<Styles> {
  const element = page.locator(selector).first();
  await expect(element).toBeVisible();
  return element.evaluate((el, names) => {
    const css = getComputedStyle(el);
    const out: Record<string, string> = {};
    for (const name of names) out[name] = css.getPropertyValue(name);
    let node: Element | null = el;
    let background = 'rgba(0, 0, 0, 0)';
    while (node !== null && background === 'rgba(0, 0, 0, 0)') {
      background = getComputedStyle(node).backgroundColor;
      node = node.parentElement;
    }
    out['background'] = background;
    return out;
  }, props);
}

/** The font of 0.3.0, the stack `--font-stimulus` keeps for the signal screens (spec §9.4, §9.6). */
const STIMULUS_FONT = '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

/** What the root of every signal screen had from `body` in 0.3.0 (spec §9.6), and the colour it is seen on. */
const ROOT_PROPS = ['font-family', 'font-size', 'line-height', 'font-weight', 'color'] as const;
const root = (background: string): Styles => ({
  'font-family': STIMULUS_FONT,
  'font-size': '16px',
  'line-height': '24px',
  'font-weight': '400',
  color: 'rgb(232, 232, 232)',
  background,
});

/** The cells of the tables and of the memory grid, buttons with the button rule of 0.3.0 under their own (spec §9.6). */
const CELL_PROPS = ['font-family', 'font-size', 'min-height', 'border-radius', 'font-weight', 'color', 'background-color', 'border-color', 'padding', 'cursor'] as const;

/**
 * The computed styles of the signal screens as 0.3.0 drew them, written down on the 0.3.0 stylesheet before it was
 * split (U2a): the new tokens, fonts and the 18 px base of the new screens must not reach them (spec §9.6, §13.1).
 */
test('stimulus screens keep their computed styles', async ({ page }) => {
  test.setTimeout(300_000);
  // Scale 0.625: 5 minutes × 0.625 of memory = 3 parts (§6.4), so the third part is the card (digits → positions → card).
  await openApp(page, '/?e2e=1&scale=0.625');
  expect(await computedStyles(page, 'html', ['font-size', 'line-height'])).toMatchObject({ 'font-size': '16px', 'line-height': '24px' });

  // A reaction screen with its key legend: free «Струп».
  await startExercise(page, 'stroop');
  await playSession(page, { stopAt: 'instruction' });
  await setPressDelay(page, 800);
  await begin(page);
  expect(await computedStyles(page, '[data-screen="reaction"]', ROOT_PROPS)).toEqual(root('rgb(43, 43, 43)'));
  expect(await computedStyles(page, '.reaction-legend', ['font-family', 'font-size', 'line-height', 'color', 'text-align', 'bottom'])).toEqual({
    'font-family': STIMULUS_FONT,
    'font-size': '20px',
    'line-height': '30px',
    color: 'rgb(154, 154, 154)',
    'text-align': 'center',
    bottom: '32px',
    background: 'rgb(43, 43, 43)',
  });
  await cancelPendingPresses(page);
  await setPressDelay(page, 280);
  await endSession(page, 'exercises');

  // Both tables: the red-black one and Шульте.
  // The grid is min(92vh, 92vw) = 736 px square at 1280×800; the digits are 0.42 of a cell (7×7 and 5×5).
  for (const [module, fontSize] of [['gorbov', '44.16px'], ['schulte', '61.824px']] as const) {
    await startExercise(page, module);
    await playSession(page, { stopAt: 'table' });
    expect(await computedStyles(page, '[data-screen="table"]', ROOT_PROPS), module).toEqual(root('rgb(31, 31, 31)'));
    const ink = { black: 'rgb(17, 17, 17)', red: 'rgb(214, 69, 69)' };
    for (const [color, rgb] of Object.entries(ink)) {
      const cell = page.locator(`.table-cell[data-color="${color}"]`);
      if ((await cell.count()) === 0) continue;
      expect(await computedStyles(page, `.table-cell[data-color="${color}"]`, CELL_PROPS), `${module} ${color}`).toEqual({
        'font-family': STIMULUS_FONT,
        'font-size': fontSize,
        'min-height': '0px',
        'border-radius': '0px',
        'font-weight': '700',
        color: rgb,
        'background-color': 'rgb(232, 232, 232)',
        // `border: none` leaves the border colour at the text colour.
        'border-color': rgb,
        padding: '0px',
        cursor: 'pointer',
        background: 'rgb(232, 232, 232)',
      });
    }
    await endSession(page, 'exercises');
  }

  // The number series: in the screens test, on the check (the free one left «Упражнения», §8.10).

  // Memory: the typed answer of digits, the grid of cells, the 3×3 card.
  await startExercise(page, 'memory');
  await playSession(page, { stopAt: 'instruction' });
  await begin(page);
  const response = page.locator('.memory-response[data-e2e-answer]');
  await expect(response).toBeVisible({ timeout: 30_000 });
  expect(await computedStyles(page, '[data-screen="memory"]', ROOT_PROPS)).toEqual(root('rgb(43, 43, 43)'));
  expect(await computedStyles(page, '.memory-typed', ['font-family', 'font-size', 'font-weight', 'line-height', 'color'])).toEqual({
    'font-family': STIMULUS_FONT,
    'font-size': '41.6px',
    'font-weight': '600',
    'line-height': '62.4px',
    color: 'rgb(232, 232, 232)',
    background: 'rgb(43, 43, 43)',
  });
  expect(await computedStyles(page, '.memory-response .muted', ['font-size', 'color'])).toMatchObject({ 'font-size': '16px', color: 'rgb(154, 154, 154)' });
  await untilInstruction(page, 'memory', 'Клетки загораются');
  await begin(page);
  await expect(page.locator('.memory-cell').first()).toBeVisible({ timeout: 30_000 });
  // The grid of this level is 3×3: a cell is max(48 px, min(60vh, 80vw) / 3) = 160 px at 1280×800, its digit 0.4 of it.
  await expect(page.locator('.memory-cell')).toHaveCount(9);
  expect(await computedStyles(page, '.memory-cell', CELL_PROPS)).toEqual({
    'font-family': STIMULUS_FONT,
    'font-size': '64px',
    'min-height': '48px',
    'border-radius': '0px',
    'font-weight': '700',
    color: 'rgb(31, 31, 31)',
    'background-color': 'rgba(0, 0, 0, 0)',
    'border-color': 'rgb(122, 122, 122)',
    padding: '0px',
    cursor: 'pointer',
    background: 'rgb(43, 43, 43)',
  });
  expect(await computedStyles(page, '.memory-response button.primary', ['font-family', 'font-size', 'font-weight', 'min-height', 'color', 'background-color', 'border-color'])).toEqual({
    'font-family': STIMULUS_FONT,
    'font-size': '18.4px',
    'font-weight': '700',
    'min-height': '40px',
    color: 'rgb(255, 255, 255)',
    'background-color': 'rgb(201, 60, 60)',
    'border-color': 'rgb(201, 60, 60)',
    background: 'rgb(201, 60, 60)',
  });
  await untilInstruction(page, 'memory', 'На карточке');
  await begin(page);
  await expect(page.locator('.memory-response[data-mode="card3x3"]')).toBeVisible({ timeout: 30_000 });
  expect(await computedStyles(page, '[data-screen="memory"]', ROOT_PROPS)).toEqual(root('rgb(43, 43, 43)'));
  expect(await computedStyles(page, '.memory-typed', ['font-family', 'font-size'])).toMatchObject({ 'font-family': STIMULUS_FONT, 'font-size': '41.6px' });
  await endSession(page, 'exercises');
});

test('screens: memory grid, card and grid answer', async ({ page }) => {
  // Scale 0.625: 5 minutes × 0.625 = round(2.5) = 3 parts of 75 s (§6.4) reach the third block (digits → positions →
  // card), at 6 rows a part (round(10 × 0.625)).
  await openApp(page, '/?e2e=1&scale=0.625');
  await installLook(page);
  await startExercise(page, 'memory');
  await untilInstruction(page, 'memory', 'Клетки загораются');
  await expect(page.locator('[data-screen="instruction"] .instruction-part')).toHaveText('Часть 2 из 3');
  await begin(page);
  await shootMemoryTrial(page, { row: 'memory-grid' });
  await answerMemoryTrial(page, 'memory-answer-grid');

  // The lesson comes once, right before the first 3×3 card's instruction (F13).
  let lessonShot = false;
  const screens: Screen[] = [];
  await untilInstruction(page, 'memory', 'На карточке', async (kind) => {
    screens.push(kind);
    if (kind !== 'lesson') return;
    lessonShot = true;
    await expect(page.getByRole('heading', { name: 'Как запоминать карточку 3×3.' })).toBeVisible();
    await shot(page, 'memory-lesson');
  });
  expect(lessonShot).toBe(true);
  expect(screens.filter((k) => k === 'lesson')).toHaveLength(1);
  expect(screens.at(-1)).toBe('instruction');
  expect(screens.at(-2)).toBe('lesson');
  await expect(page.locator('[data-screen="instruction"]')).toContainText('Стратегия: читай строки как трёхзначные числа.');
  await shot(page, 'instruction-memory-card');
  await begin(page);
  await shootMemoryTrial(page, { row: 'memory-card' });
  await endSession(page, 'exercises');
});

test('screens: the rest between two parts, 1280×800 and 1280×720', async ({ page }) => {
  // Scale 0.3: 5 minutes × 0.3 of «Реакция с выбором» at 20 signals = 2 parts (§6.4) with the same rule, so the rest
  // comes between them (§7.8).
  await openApp(page, '/?e2e=1&scale=0.3');
  await startExercise(page, 'szmr');
  await playSession(page, { stopAt: 'instruction' });
  const instruction = page.locator('[data-screen="instruction"]');
  await expect(instruction).toHaveAttribute('data-exercise', 'szmr');
  await expect(instruction.locator('h2')).toContainText('2 части, около 5 минут');
  await expect(instruction.locator('[data-action="primary"]')).toBeFocused();
  // Enter on the focused main button starts the part.
  await page.keyboard.press('Enter');
  await playSession(page, { stopAt: 'rest' });
  const rest = page.locator('[data-screen="rest"]');
  // The number of parts the rule screen promised: data-parts (spec §12.5, E2).
  await expect(rest).toHaveAttribute('data-exercise', 'szmr');
  await expect(rest).toHaveAttribute('data-part', '2');
  await expect(rest).toHaveAttribute('data-parts', '2');
  await expect(rest.locator('h2')).toHaveText('Часть 2 из 2');
  // The bot plays perfectly: no error of any kind (§7.8, row 6).
  await expect(rest.locator('.rest-line')).toHaveText('Без ошибок.');
  await expect(rest.locator('[data-action="primary"]')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-world', 'device');
  await shot(page, 'rest');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'rest-720');
  await expectFitsViewport(page, 'the rest between parts');
  await page.setViewportSize({ width: 1280, height: 800 });
  // Esc pauses on the rest, «Продолжить» brings it back.
  await pauseWithEscape(page);
  await expect(page.locator('[data-screen="pause"] [data-action="primary"]')).toHaveText('Продолжить');
  await primary(page);
  await screenIs(page, 'rest');
  // The second part is the last: no rest after it, the result.
  const screens = await playSession(page, { stopAt: 'result' });
  expect(screens.filter((k) => k === 'rest')).toEqual(['rest']);
  await endSession(page, 'exercises');
});

/** Opens one screen of the screen gallery (`?e2e=1&probe=gallery:{name}`, src/testing/ScreenGallery.tsx). */
async function openGallery(page: Page, name: string): Promise<void> {
  await page.goto(`/?e2e=1&probe=gallery:${name}`);
  await expect(page.locator('.session.app-chrome > [data-screen]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-world', 'device');
}

test('screens: the device text screens from the gallery — results, rules, the end of the card (mockup frames 7, 11, 13)', async ({ page }) => {
  // No transitions: the arrow of «Подробнее» is shot where it ends, not half turned (§9.7 p. 4).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The result cards: a better one (frame 13), a worse one with its flag, a long run; folded each fits 1280 × 720.
  for (const name of ['result-device-better', 'result-device-worse-flag', 'result-long-run']) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openGallery(page, name);
    const card = page.locator('[data-screen="result"]');
    await expect(card.locator('details')).not.toHaveAttribute('open');
    await expect(card.locator('[data-action="primary"]')).toBeFocused();
    await shot(page, name);
    await page.setViewportSize({ width: 1280, height: 720 });
    if (name === 'result-device-better') await shot(page, `${name}-720`);
    await expectFitsViewport(page, name);
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  // «Подробнее» from the keyboard: Tab from the main button reaches it, Enter opens it and stays on the card, Enter closes.
  await openGallery(page, 'result-device-details');
  const card = page.locator('[data-screen="result"]');
  const summary = card.locator('summary');
  await expect(card.locator('[data-action="primary"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card.locator('details')).toHaveAttribute('open');
  await expect(card.getByRole('list', { name: 'Подробнее' }).getByRole('listitem').first()).toHaveText('Скорость: 541 мс');
  await shot(page, 'result-device-details');
  await page.keyboard.press('Enter');
  await expect(card.locator('details')).not.toHaveAttribute('open');
  await page.keyboard.press(' ');
  await expect(card.locator('details')).toHaveAttribute('open');
  await screenIs(page, 'result');

  // The rules: two badges, «Часть 3 из 7» above, the longest real rule (six keys on the mouse layout) first and between
  // parts, the worst rule with three keys between parts, a table. At 1280 × 720 each shows the whole rule and the main
  // button without a scroll.
  for (const name of ['instruction-device-badges', 'instruction-part-label', 'instruction-long-rule', 'instruction-long-rule-part', 'instruction-three-keys-part', 'instruction-table']) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openGallery(page, name);
    const start = page.locator('[data-screen="instruction"] [data-action="primary"]');
    await expect(start).toBeFocused();
    await shot(page, name);
    await page.setViewportSize({ width: 1280, height: 720 });
    if (name.startsWith('instruction-long-rule') || name === 'instruction-three-keys-part') await shot(page, `${name}-720`);
    await expectFitsViewport(page, name);
    await expect(page.locator('[data-screen="instruction"] .dev-rule')).toBeInViewport({ ratio: 1 });
    await expect(start).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  // The end of the card on the device panel: the verdicts on the right, the focus on the heading (frame 7).
  await openGallery(page, 'card-done-device');
  await expect(page.locator('[data-screen="done"] h2')).toBeFocused();
  await shot(page, 'card-done-device');
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-screen="done"] [data-action="primary"]')).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'card-done-device-720');
  await expectFitsViewport(page, 'the end of the card');
});

/** The page scrolls neither down nor sideways in the window on display. */
async function fitsWindow(page: Page): Promise<{ height: number; width: number; window: number }> {
  return page.evaluate(() => ({ height: document.documentElement.scrollHeight, width: document.documentElement.scrollWidth, window: window.innerHeight }));
}

test('screens: «Упражнения» and «Настройки», light and dark, from the keyboard (mockup frames 9а, 9б; spec §8.10, §8.11, §9.2)', async ({ page }) => {
  await openApp(page, E2E_URL);
  // «Простая реакция» yesterday, «Цвет и слово» three days ago.
  await restoreBundle(page, await historyBundle(page, { sessions: [{ daysAgo: 1, blocks: [{}] }, { daysAgo: 3, blocks: [{ module: 'stroop' }] }] }));

  // «Упражнения»: nine cards of «Счёт и логика» and «Как на тесте» (task I5b), nine of «Реакция и внимание» and one of
  // «Память», in two columns, when each was done last (task I2b2 brings the first group).
  await goTo(page, 'exercises');
  const cards = page.locator('[data-screen="exercises"] [data-exercise]');
  await expect(cards).toHaveCount(20);
  expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-exercise')))).toEqual([
    'mental', 'written', 'percent', 'problems', 'numseries', 'words', 'proverbs', 'inference', 'details', 'mock',
    'pzmr', 'szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'gorbov', 'schulte', 'memory',
  ]);
  await expect(page.locator('[data-screen="exercises"] h2')).toHaveText(['Счёт и логика', 'Реакция и внимание', 'Память']);
  await expect(page.getByText('Любое упражнение можно сделать отдельно.')).toBeVisible();
  await expect(page.locator('[data-exercise="pzmr"]')).toContainText('вчера');
  await expect(page.locator('[data-exercise="stroop"]')).toContainText('3 дня назад');
  await expect(page.locator('[data-exercise="szmr"]')).toContainText('ещё не делал');
  await expect(page.locator('[data-exercise="mock"]')).toContainText('50 разных заданий за 15 минут.');
  await expect(page.locator('[data-exercise="mock"]')).toContainText('Пройти сейчас');
  const [first, second] = await Promise.all([page.locator('[data-exercise="pzmr"]').boundingBox(), page.locator('[data-exercise="szmr"]').boundingBox()]);
  expect(first?.y).toBe(second?.y);
  expect((second?.x ?? 0) - (first?.x ?? 0) - (first?.width ?? 0)).toBeCloseTo(12, 0);
  await expectFitsWidth(page.locator('[data-screen="exercises"]'), 'exercises');
  await shot(page, 'exercises');
  // Keyboard: the first card comes right after the four items of the bar; Enter on it starts it (its set), with the ring
  // on it.
  await page.locator('[data-nav="settings"]').focus();
  await page.keyboard.press('Tab');
  const mental = page.locator('[data-exercise="mental"]');
  await expect(mental).toBeFocused();
  expect(await mental.evaluate((el) => { const c = getComputedStyle(el); return `${c.outlineStyle} ${c.outlineWidth}`; })).toBe('solid 3px');
  await page.keyboard.press('Enter');
  await playSession(page, { stopAt: 'instruction' });
  await expect(page.locator('[data-screen="instruction"]')).toHaveAttribute('data-exercise', 'mental');
  await endSession(page, 'exercises');

  // «Настройки»: four blocks on view, «Дополнительно» folded; the page fits 1280 × 720.
  await goTo(page, 'settings');
  const settings = page.locator('[data-screen="settings"]');
  await expect(settings.locator(':scope > section.set h2')).toHaveText(['Дата теста', 'Кнопки', 'Громкость помех', 'Оформление']);
  await expect(settings.locator('details')).not.toHaveAttribute('open', '');
  await shot(page, 'settings');
  await page.setViewportSize({ width: 1280, height: 720 });
  const fit = await fitsWindow(page);
  expect(fit.height, 'settings at 1280 × 720').toBeLessThanOrEqual(fit.window);
  expect(fit.width).toBeLessThanOrEqual(1280);
  await page.setViewportSize({ width: 1280, height: 800 });

  // The switch with the arrows, the ring on the position; the slider with the arrows, its number follows.
  const keyboardBtn = page.getByRole('group', { name: 'Кнопки' }).getByRole('button', { name: 'Клавиатура' });
  await keyboardBtn.focus();
  await page.keyboard.press('ArrowRight');
  const mouse = page.getByRole('group', { name: 'Кнопки' }).getByRole('button', { name: 'Мышь' });
  await expect(mouse).toBeFocused();
  await expect(mouse).toHaveAttribute('aria-pressed', 'true');
  expect(await mouse.evaluate((el) => { const c = getComputedStyle(el); return `${c.outlineStyle} ${c.outlineWidth} ${c.outlineOffset}`; })).toBe('solid 3px 3px');
  await page.keyboard.press('ArrowLeft');
  await expect(keyboardBtn).toHaveAttribute('aria-pressed', 'true');
  const slider = page.getByRole('slider', { name: 'Громкость помех' });
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('65');
  await expect(settings.getByText('65 %')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveValue('60');

  // «Дополнительно» opens from the keyboard; the computer check says its result in words.
  await settings.locator('details > summary').focus();
  await page.keyboard.press('Enter');
  await expect(settings.locator('details')).toHaveAttribute('open', '');
  await page.getByRole('button', { name: 'Проверить (3 секунды)' }).click();
  await expect(page.getByText(/^Экран: \d+\s(кадр|кадра|кадров) в секунду$/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/^Точность замера реакции — около \d+\sмс$/)).toBeVisible();
  await page.getByRole('button', { name: 'Лицензии шрифтов' }).click();
  await expect(page.getByRole('region', { name: 'Лицензии шрифтов' }).locator('pre')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Лицензии шрифтов' }).locator('pre').first()).toContainText('SIL OPEN FONT LICENSE');
  await page.getByRole('button', { name: 'Лицензии шрифтов' }).click();
  await shot(page, 'settings-more', true);
  await settings.locator('details > summary').click();

  // «Тёмное» from the keyboard: the paper world in the colours of the device, the lighter pens, a light main button.
  await page.getByRole('group', { name: 'Оформление' }).getByRole('button', { name: 'Светлое' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
  expect(await computedStyles(page, 'body', ['background-color', 'color'])).toMatchObject({ 'background-color': 'rgb(31, 31, 31)', color: 'rgb(232, 232, 232)' });
  expect(await computedStyles(page, '[data-screen="settings"] button.link', ['color'])).toMatchObject({ color: 'rgb(157, 179, 250)' });
  expect(await page.getByRole('button', { name: 'Тёмное' }).evaluate((el) => getComputedStyle(el).boxShadow)).toBe('rgb(157, 179, 250) 0px 0px 0px 1.5px inset');
  await shot(page, 'settings-dark');
  await goTo(page, 'home');
  expect(await computedStyles(page, '[data-screen="home"] [data-action="primary"]', ['background-color', 'color'])).toMatchObject({
    'background-color': 'rgb(232, 232, 232)',
    color: 'rgb(31, 31, 31)',
  });
  await shot(page, 'home-dark');

  // The theme does not reach the device: a session has the device's colours, without the blue pen.
  await startExercise(page, 'szmr');
  await playSession(page, { stopAt: 'instruction' });
  await expect(page.locator('html')).toHaveAttribute('data-world', 'device');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--pen').trim())).toBe('#e8e8e8');
  await endSession(page, 'exercises');
});

/** Opens the set probe (`?e2e=1&probe=task:{pattern}:{seed}:{targetD}`, task I2b1) and waits for its task. */
async function openTask(page: Page, task: string): Promise<void> {
  await page.goto(`/?e2e=1&probe=task:${task}`);
  await expect(page.locator('.session.app-chrome > [data-screen="taskset"][data-phase="task"]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
}

/**
 * Presses `key` until `done` holds: the set screen listens to the window from the task after it came up (useKeyDown),
 * so a key sent at once can be lost. Only for keys a further press does not undo once `done` holds (the check runs
 * before every press).
 */
async function pressUntil(page: Page, key: string, done: () => Promise<boolean>): Promise<void> {
  await expect(async () => {
    if (!(await done())) await page.keyboard.press(key);
    expect(await done()).toBe(true);
  }).toPass({ timeout: 10_000 });
}

/** Types into the answer field and confirms with Enter (the field handles both itself). */
async function answerField(page: Page, text: string): Promise<void> {
  const field = page.getByRole('textbox', { name: 'Ответ' });
  await expect(field).toBeFocused();
  await field.fill(text);
  await field.press('Enter');
}

const phaseIs = (page: Page, phase: 'task' | 'feedback') => expect(page.locator(`[data-screen="taskset"]`)).toHaveAttribute('data-phase', phase);

/** The lines of the cells meet the baselines of the figures (§9.5): the expression's figures stand on a grid line. */
async function expectOnGrid(page: Page, what: string): Promise<void> {
  const offset = await page.locator('.sheet .expr').first().evaluate((expr) => {
    const sheet = expr.closest('.sheet');
    if (sheet === null) return NaN;
    // The baseline of a line box: a zero-height inline-block sits on it.
    const probe = document.createElement('span');
    probe.style.display = 'inline-block';
    expr.appendChild(probe);
    const baseline = probe.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
    probe.remove();
    return baseline % 24;
  });
  // On the line or at most 4 px above it, as the figures of the written work stand in their cells (ColumnWork: 5 px).
  expect(Math.min(offset, 24 - offset), `${what}: baseline ${String(offset)} px past a grid line`).toBeLessThanOrEqual(4);
}

test('screens: a set on the squared sheet — every kind of task, the hint, the feedback (mockup frames 2–4б)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const root = page.locator('[data-screen="taskset"]');

  // A problem with its unit after the field (frame 2); 1280 × 720 fits.
  await openTask(page, 't_towards:12:1200');
  await expect(root).toHaveAttribute('data-answer-kind', 'number');
  await expect(page.locator('.answer .unit')).toHaveText('км');
  await expect(page.locator('.sess-head h2')).toHaveText('Задачи · задание 1 из 8');
  await expect(page.locator('.time-left')).toContainText('Осталось:');
  await shot(page, 'taskset-number');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'taskset-number-720');
  await expectFitsViewport(page, 'a problem');
  await page.setViewportSize({ width: 1280, height: 800 });

  // An entry that does not read: the hint under the field, the task stays.
  await answerField(page, '4,,5');
  await expect(page.locator('.answer + .sheet-hint')).toHaveText(/^Введи число\./u);
  await phaseIs(page, 'task');
  await shot(page, 'taskset-hint');

  // Right: «Верно» with the tick.
  await answerField(page, (await root.getAttribute('data-e2e-answer')) ?? '');
  await expect(page.locator('.fb-live')).toHaveText('Верно');
  await shot(page, 'feedback-correct');

  // Wrong: «Неверно», the answer struck out, the right one with its unit, the steps; «Дальше» focused (frame 3а).
  await openTask(page, 't_towards:12:1200');
  await answerField(page, '7,5');
  await expect(page.locator('.fb-live')).toHaveText('Неверно');
  await expect(page.locator('.ans .given')).toHaveText('7,5');
  await expect(page.locator('.ans .fix')).toContainText('км');
  await expect(page.locator('[data-action="primary"]')).toBeFocused();
  await shot(page, 'feedback-wrong');
  // Enter on «Дальше» ends the probe's one-task set: the feedback stays, nothing breaks.
  await page.keyboard.press('Enter');

  // A series (number), its figures on the grid lines.
  await openTask(page, 'second:4:1000');
  await expect(page.locator('.prompt .ask')).toHaveText('Какое число следующее?');
  await expectOnGrid(page, 'a series');
  await shot(page, 'taskset-series');

  // One of five (frame 4а): a key rings the option.
  await openTask(page, 'v_antonym:138:0');
  await expect(root).toHaveAttribute('data-answer-kind', 'choice');
  await pressUntil(page, '3', async () => (await page.locator('.choices li').nth(2).getAttribute('aria-checked')) === 'true');
  await shot(page, 'taskset-choice5');

  // One of three: the longest syllogism its generator gives (frame 4б), at 1280 × 720 too.
  await openTask(page, 'l_cat:485:1050');
  await expect(page.locator('.sheet .context p')).toHaveCount(4);
  await shot(page, 'taskset-choice3');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'taskset-choice3-720');
  await expectFitsViewport(page, 'the longest syllogism');
  // Enter without a choice asks for one; a wrong choice is crossed, the right one ticked.
  await pressUntil(page, 'Enter', async () => (await page.locator('.sheet-hint').textContent()) === 'Выбери вариант.');
  const right = Number((await root.getAttribute('data-e2e-answer')) ?? '1');
  const wrong = right === 1 ? 2 : 1;
  await page.keyboard.press(String(wrong));
  await expect(page.locator('.choices li').nth(wrong - 1)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator('.fb-live')).toHaveText('Неверно');
  await expect(page.locator('.choices li').nth(right - 1)).toHaveAttribute('data-mark', 'ok');
  await expect(page.locator('.choices li').nth(wrong - 1)).toHaveAttribute('data-mark', 'no');
  await shot(page, 'feedback-wrong-choice-720');
  await expectFitsViewport(page, 'the feedback of the longest syllogism');
  await page.setViewportSize({ width: 1280, height: 800 });

  // Two of five: one marked asks for two, the longest phrases fit 1280 × 720.
  await openTask(page, 'pr_two:69:0');
  await expect(root).toHaveAttribute('data-answer-kind', 'pick2');
  await pressUntil(page, '2', async () => (await page.locator('.choices li').nth(1).getAttribute('aria-checked')) === 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator('.sheet-hint')).toHaveText('Отметь две фразы.');
  // Two wrong phrases: on the feedback four options carry a mark and its word, the tallest it gets.
  const pair = ((await root.getAttribute('data-e2e-answer')) ?? '').split(',');
  const wrongTwo = ['1', '2', '3', '4', '5'].filter((k) => !pair.includes(k)).slice(0, 2);
  await page.keyboard.press('2');
  await expect(page.locator('.choices li[aria-checked="true"]')).toHaveCount(0);
  for (const k of wrongTwo) await page.keyboard.press(k);
  await expect(page.locator('.choices li[aria-checked="true"]')).toHaveCount(2);
  await shot(page, 'taskset-pick2');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'the longest «two of five»');
  await page.keyboard.press('Enter');
  await expect(page.locator('.fb-live')).toHaveText('Неверно');
  await expect(page.locator('.choices li[data-mark]')).toHaveCount(4);
  await expect(page.locator('[data-action="primary"]')).toBeInViewport({ ratio: 1 });
  await shot(page, 'feedback-wrong-pick2-720');
  await expectFitsViewport(page, 'the feedback of the longest «two of five»');
  await page.setViewportSize({ width: 1280, height: 800 });

  // Pairs: the most and the longest names in two columns, at 1280 × 720 too; Space skips.
  await openTask(page, 'd_names:1:1300');
  await expect(page.locator('.pairs li')).toHaveCount(8);
  await shot(page, 'taskset-pairs');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'taskset-pairs-720');
  await expectFitsViewport(page, 'the longest pairs');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('textbox', { name: 'Ответ' })).toBeFocused();
  await pressUntil(page, ' ', async () => (await root.getAttribute('data-phase')) === 'feedback');
  await expect(page.locator('.fb-live')).toHaveText('Пропущено');
  // Space on the feedback does not press «Дальше».
  await page.keyboard.press(' ');
  await phaseIs(page, 'feedback');

  // «Счёт на бумаге» after a mistake: the written work beside the task (frame 3б); the division fits 1280 × 720.
  await openTask(page, 'w_div:1:1440');
  await expectOnGrid(page, 'a division');
  await answerField(page, '1');
  await expect(page.getByRole('img', { name: 'Запись в столбик: деление' })).toBeVisible();
  await shot(page, 'feedback-wrong-column-division');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'feedback-wrong-column-division-720');
  await expectFitsViewport(page, 'a division after a mistake');
  await page.setViewportSize({ width: 1280, height: 800 });
  await openTask(page, 'w_mul:1:1360');
  await answerField(page, '1');
  await expect(page.getByRole('img', { name: 'Запись в столбик: умножение' })).toBeVisible();
  await shot(page, 'feedback-wrong-column-multiplication');

  // The gallery's longest tasks, the last of their sets: they fit 1280 × 720.
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const name of ['taskset-longest-syllogism', 'taskset-longest-pairs']) {
    await page.goto(`/?e2e=1&probe=gallery:${name}`);
    await expect(page.locator('.session.app-chrome > [data-screen="taskset"]')).toBeVisible();
    await expectFitsViewport(page, name);
  }
});

test('screens: a set — the time runs out (spec §8.6)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await openTask(page, 'd_numbers:3:850');
  await page.getByRole('textbox', { name: 'Ответ' }).fill('2');
  // The window losing focus does not stop the task; its time runs out.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.clock.runFor(31_000);
  await expect(page.locator('.fb-live')).toHaveText('Время вышло');
  await expect(page.locator('.ans .ask')).toHaveText(['Верный ответ']);
  await shot(page, 'feedback-timeout');
});

// ---------- the paper screens of a set: the rule, the result page, the end of the card (task I2b2) ----------

/** Opens one screen of the gallery in the notebook (`?e2e=1&probe=gallery:{name}`). */
async function openPaperGallery(page: Page, name: string): Promise<void> {
  await page.goto(`/?e2e=1&probe=gallery:${name}`);
  await expect(page.locator('.session.app-chrome > [data-screen]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
}

test('screens: the paper screens of a set from the gallery — the rule, the result page, the end of the card (mockup frames 5а, 7)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The rule of a set: its lines kept, the keys a list; five keys, the longest rule and the three lines of «Счёт на бумаге»
  // fit 1280 × 720 inside the column.
  for (const name of ['instruction-paper', 'instruction-paper-longest', 'instruction-paper-written']) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openPaperGallery(page, name);
    const start = page.locator('[data-screen="instruction"] [data-action="primary"]');
    await expect(start).toBeFocused();
    if (name === 'instruction-paper') await shot(page, name);
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot(page, `${name}-720`);
    await expectFitsViewport(page, name);
    await expect(start).toBeInViewport({ ratio: 1 });
    // Every key line stays inside the 720 px column.
    const overflow = await page.locator('[data-screen="instruction"]').evaluate((root) => {
      const right = root.getBoundingClientRect().right;
      return [...root.querySelectorAll('.keycaps li')].filter((li) => li.getBoundingClientRect().right > right + 0.5).length;
    });
    expect(overflow, `${name}: key lines past the column`).toBe(0);
  }

  // The result page: the margin line, the verdict in the red hand, «Подробнее» folded; folded each fits 1280 × 720.
  for (const name of ['result-paper-better', 'result-paper-first', 'result-paper-details']) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openPaperGallery(page, name);
    const card = page.locator('.page[data-screen="result"]');
    await expect(card.locator('details')).not.toHaveAttribute('open');
    await expect(card.locator('[data-action="primary"]')).toBeFocused();
    expect(await card.locator('.verdict').evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^Caveat/);
    expect(await card.locator('.verdict').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(200, 55, 45)');
    if (name !== 'result-paper-details') await shot(page, name);
    await page.setViewportSize({ width: 1280, height: 720 });
    if (name === 'result-paper-better') await shot(page, `${name}-720`);
    await expectFitsViewport(page, name);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  // «Подробнее» of a set from the keyboard: Tab from the main button, Enter opens it.
  const details = page.locator('.page[data-screen="result"]');
  await page.keyboard.press('Tab');
  await expect(details.locator('summary')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(details.locator('details')).toHaveAttribute('open');
  await expect(details.getByRole('list', { name: 'Подробнее' }).getByRole('listitem').first()).toHaveText('Верно: 6 из 8');
  await shot(page, 'result-paper-details');

  // The end of the card «Счёт и логика»: the verdicts on the right in the hand, the focus on the heading (frame 7).
  await openPaperGallery(page, 'card-done-paper');
  await expect(page.locator('[data-screen="done"] h2')).toBeFocused();
  expect(await page.locator('.page .day-verdict').first().evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^Caveat/);
  await shot(page, 'card-done-paper');
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot(page, 'card-done-paper-720');
  await expectFitsViewport(page, 'the end of the card «Счёт и логика»');
});

test('screens: a set in the dark notebook — the task and its result page (mockup frame 15а)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page, E2E_URL);
  await goTo(page, 'settings');
  await page.getByRole('group', { name: 'Оформление' }).getByRole('button', { name: 'Светлое' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await startExercise(page, 'percent');
  await playSession(page, { stopAt: 'taskset' });
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
  await expect(page.locator('[data-screen="taskset"]')).toHaveAttribute('data-phase', 'task');
  // The dark notebook keeps its grid and its pens (§9.2): the field in the lighter blue.
  expect(await computedStyles(page, '.sheet', ['background-color'])).toMatchObject({ 'background-color': 'rgb(43, 43, 43)' });
  await shot(page, 'taskset-dark');
  await playSession(page, { stopAt: 'result' });
  await expect(page.locator('.page[data-screen="result"] .verdict')).toBeVisible();
  expect(await page.locator('.page .verdict').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(240, 137, 126)');
  await shot(page, 'result-paper-dark');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'the result page in the dark');
});

// ---------- the mistakes (task I4a; mockup frames 5б, 15б; spec §8.8, §3.9) ----------

/** Opens a mistakes screen of the gallery and waits for the focus on its heading. */
async function openMistakes(page: Page, name: string): Promise<void> {
  await page.goto(`/?e2e=1&probe=gallery:${name}`);
  await expect(page.locator('.session.app-chrome > [data-screen="mistakes"] h1')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
}

test('screens: the mistakes from the gallery — the page, the link from the keyboard, dark, a flagged task, the written work', async ({ page }) => {
  await openMistakes(page, 'mistakes');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('[data-screen="mistakes"] .err')).toHaveCount(2);
  await shot(page, 'mistakes');

  // Tab from the heading reaches the first link; Enter on it flags the task, and the screen stays with the focus there.
  const first = page.locator('[data-screen="mistakes"] .err').first();
  await page.keyboard.press('Tab');
  await expect(first.getByRole('button', { name: 'Задание с ошибкой?' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(first.locator('.flag')).toHaveText('Отмечено. Это задание больше не появится.');
  await expect(first.locator('.flag')).toBeFocused();
  await screenIs(page, 'mistakes');
  // The next Tab goes on to the link of the next task, then to the main button.
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-screen="mistakes"] .err').nth(1).getByRole('button', { name: 'Задание с ошибкой?' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-screen="mistakes"] [data-action="primary"]')).toBeFocused();

  // Dark: the sheet, the grid and both pens of the dark notebook (frame 15б).
  await openMistakes(page, 'mistakes-dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.locator('[data-screen="mistakes"]').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(43, 43, 43)');
  expect(await page.locator('[data-screen="mistakes"] .fix').first().evaluate((el) => getComputedStyle(el).color)).toBe('rgb(240, 137, 126)');
  await shot(page, 'mistakes-dark');

  await openMistakes(page, 'mistakes-flagged');
  await expect(page.locator('[data-screen="mistakes"] .err').first().locator('.flag')).toHaveText('Отмечено. Это задание больше не появится.');
  await shot(page, 'mistakes-flagged');

  // The written work under the steps; the page is longer than the window and scrolls (§8.8).
  await openMistakes(page, 'mistakes-column');
  await expect(page.getByRole('img', { name: /^Запись в столбик/ })).toHaveCount(2);
  await shot(page, 'mistakes-column');
  await page.setViewportSize({ width: 1280, height: 720 });
  const scrolls = await page.locator('.session').evaluate((el) => el.scrollHeight > el.clientHeight);
  expect(scrolls, 'the mistakes page scrolls in 1280 × 720').toBe(true);
  await page.locator('[data-screen="mistakes"] [data-action="primary"]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-screen="mistakes"] [data-action="primary"]')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// ---------- «Как на тесте» (task I5b; mockup frames 1в, 6, 8; spec §5.3, §5.5, §7.11, §8.2, §8.9) ----------

test('screens: «Как на тесте» — its day on «Сегодня», the start screen in 1280 × 800 and 720 (mockup frame 1в; spec §8.2, §8.9)', async ({ page }) => {
  await openApp(page, E2E_URL);
  await restoreBundle(page, await historyBundle(page, { sessions: [{ daysAgo: 2, kind: 'logic' }, { daysAgo: 1, kind: 'logic' }] }));
  const logic = dayCard(page, 'logic');
  await expect(logic.locator('h2')).toHaveText('Как на тесте');
  await expect(logic.locator('[data-postpone]')).toBeVisible();
  await shot(page, 'home-mock-day');
  await pressUntil(page, 'Enter', () => page.locator('[data-screen="intro"]').isVisible());
  await expect(page.getByRole('button', { name: 'Начать (Enter)' })).toBeFocused();
  await shot(page, 'mock-intro');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'the start screen of the test');
  await shot(page, 'mock-intro-720');
  await page.setViewportSize({ width: 1280, height: 800 });
  // Esc goes back to «Сегодня»: the test was not started.
  await pressUntil(page, 'Escape', () => page.locator('[data-screen="home"]').isVisible());
  await expect(logic).toHaveAttribute('data-state', 'todo');
});

test('screens: «Как на тесте» — the test of fifty tasks: options, a number, skipped tasks, «Закончить?»; every task fits 1280 × 720 (spec §5.3, §9.7 p. 5)', async ({ page }) => {
  await openPaperGallery(page, 'mock-test');
  const test = page.locator('[data-screen="mock"]');
  const cell = (n: number) => test.locator('.strip-cell').nth(n - 1);
  await expect(test.locator('.strip-row')).toHaveCount(2);
  await expect(test.locator('.strip-cell')).toHaveCount(50);
  await expect(test).toHaveAttribute('data-answer-kind', 'choice');
  await shot(page, 'mock-item-choice');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'task 1 of the test');
  await shot(page, 'mock-item-choice-720');
  await page.setViewportSize({ width: 1280, height: 800 });
  await cell(10).click();
  await expect(test).toHaveAttribute('data-item', '10');
  await expect(test).toHaveAttribute('data-answer-kind', 'number');
  await expect(test.getByRole('textbox', { name: 'Ответ' })).toBeFocused();
  await shot(page, 'mock-item-number');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'task 10 of the test');
  await shot(page, 'mock-item-number-720');
  // Every task of the test, the longest pairs and conclusions among them, fits the lower window.
  for (let n = 1; n <= 50; n++) {
    await cell(n).click();
    await expect(test).toHaveAttribute('data-item', String(n));
    await expectFitsViewport(page, `task ${String(n)} of the test`);
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  // A fresh test (each task opened above has its dot now): tasks 1–9, 3 and 6 skipped with Space (a dot), the others
  // answered (filled), 10 on screen (ringed).
  await openPaperGallery(page, 'mock-test');
  for (let n = 1; n <= 9; n++) {
    await expect(test).toHaveAttribute('data-item', String(n));
    if (n === 3 || n === 6) await pressUntil(page, ' ', () => test.getAttribute('data-item').then((i) => i !== String(n)));
    else await answerMockTask(page);
  }
  await expect(test).toHaveAttribute('data-item', '10');
  await expect(test.locator('.strip-cell[data-state="skipped"]')).toHaveCount(2);
  await expect(test.locator('.strip-cell[data-state="answered"]')).toHaveCount(7);
  await expect(test.locator('.strip-cell[aria-current="step"]')).toHaveText('10');
  await shot(page, 'mock-strip-skipped');
  // «Закончить»: how many are left, «Вернуться» the main button.
  await test.locator('.actions [data-action="secondary"]').click();
  const ask = test.getByRole('alertdialog');
  await expect(ask).toContainText('Закончить? Без ответа осталось 43 задания.');
  await expect(ask.locator('[data-action="primary"]')).toBeFocused();
  await shot(page, 'mock-finish-confirm');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'the question of «Закончить»');
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('screens: «Как на тесте» — the result after an earlier test, the first one, «Подробнее» (mockup frame 6; spec §5.5)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPaperGallery(page, 'mock-result');
  const result = page.locator('[data-screen="mock-result"]');
  await expect(result.locator('.keyline')).toHaveText('27 из 50 · в прошлый раз 24');
  await expect(result.getByRole('img', { name: 'Уровень: выше среднего, 27 баллов. Цель — 25 и больше.' })).toBeVisible();
  await expect(result.locator('[data-action="primary"]')).toBeFocused();
  await shot(page, 'mock-result');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'the result of the test with «Подробнее» folded');
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPaperGallery(page, 'mock-result-first');
  await expect(page.locator('[data-screen="mock-result"] .keyline')).toHaveText('19 из 50');
  await expect(page.locator('[data-screen="mock-result"] .goal-short')).toHaveText('До цели не хватает 6.');
  await shot(page, 'mock-result-first');
  await openPaperGallery(page, 'mock-result-details');
  const more = page.locator('[data-screen="mock-result"] details');
  await more.locator('summary').click();
  await expect(more).toHaveAttribute('open', '');
  await expect(more.locator('.kv').first()).toContainText('верно');
  await more.locator('.kv').last().scrollIntoViewIfNeeded();
  await shot(page, 'mock-result-details');
});

test('screens: «Результаты» with tests — section 1, the last one and the chart of the scores (mockup frame 8; spec §7.11)', async ({ page }) => {
  await openApp(page, E2E_URL);
  const test = (daysAgo: number, score: number) => ({ daysAgo, kind: 'mock' as const, blocks: [{ module: 'mock' as const, summaryJson: JSON.stringify({ score, total: 50 }) }] });
  await restoreBundle(page, await historyBundle(page, { sessions: [test(28, 19), test(21, 22), test(14, 21), test(7, 24), test(0, 27)] }));
  await goTo(page, 'results');
  const section = page.getByRole('region', { name: 'Как на тесте' });
  await expect(section.locator('.mock-last')).toHaveText('Последний раз: 27 из 50 — уровень выше среднего (сегодня)');
  await expect(section.getByRole('img', { name: 'Баллы 5 тестов: 19, 22, 21, 24, 27. Цель — 25 и больше.' })).toBeVisible();
  await expect(section.locator('circle')).toHaveCount(5);
  await shot(page, 'results-mock');
});
