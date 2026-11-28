import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { exportBundle } from '../../src/data/export';
import { MemoryRepository } from '../../src/data/memoryRepository';
import type { BlockRow } from '../../src/data/rows';
import type { SessionKind } from '../../src/engine/types';
import { LETTER_KEY_CODES } from '../../src/modules/numseries/letters';
import type { StimulusEvent } from '../../src/testing/e2eHooks';
import { SCREEN_IDS, type ScreenId } from '../../src/ui/screenIds';

/**
 * A bot that plays the app perfectly in e2e mode (`?e2e=1`).
 *
 * - Reaction blocks are played inside the page: a `window.__trainer.onStimulus` subscriber dispatches the
 *   expected key (or mouse button) 280 ms after the onset, at onset + targetOffsetMs for timed (RDO) trials,
 *   and nothing on no-go trials. The runner stamps presses with `event.timeStamp`, so the synthetic events
 *   are timed like real ones.
 * - Tables are clicked in task order with real mouse clicks, number series, memory rows and the tasks of a set are
 *   answered from `data-e2e-answer`, and every other screen is driven through its buttons, like a user.
 * - Screens are told apart by `data-screen` on their root and buttons by `data-action` (spec §8.14), never by
 *   their texts: texts and looks may change, the hooks stay.
 */

interface BotState {
  delayMs: number;
  /**
   * Every stimulus seen; `answerAt` is when the bot's press is due (null: no press, a no-go trial), `cond` the
   * trial's condition (null: the module has none).
   */
  stimuli: { module: string; kind: string; onset: number; answerAt: number | null; cond: string | null }[];
  /** Presses scheduled but not yet sent. */
  pending: Set<number>;
}

declare global {
  interface Window {
    __bot?: BotState;
    /** Screen roots the driver has already acted on (a new screen is a new element). */
    __botSeen?: WeakSet<Element>;
  }
}

/** Subscribes the in-page reaction player (once per page load). */
export async function installReactionBot(page: Page, delayMs = 280): Promise<void> {
  await page.waitForFunction(() => window.__trainer !== undefined);
  await page.evaluate((delay) => {
    if (window.__bot !== undefined) {
      window.__bot.delayMs = delay;
      return;
    }
    const bot: BotState = { delayMs: delay, stimuli: [], pending: new Set() };
    window.__bot = bot;
    const keyName = (code: string): string => {
      if (code === 'Space') return ' ';
      if (code.startsWith('Key')) return code.slice(3).toLowerCase();
      if (code.startsWith('Digit')) return code.slice(5);
      return code;
    };
    const fire = (key: string): void => {
      if (key === 'MouseLeft' || key === 'MouseRight') {
        const button = key === 'MouseLeft' ? 0 : 2;
        const target = document.querySelector('.reaction canvas') ?? document.body;
        target.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true, cancelable: true }));
        target.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true, cancelable: true }));
        return;
      }
      const target = document.activeElement ?? document.body;
      const init = { code: key, key: keyName(key), bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent('keydown', init));
      target.dispatchEvent(new KeyboardEvent('keyup', init));
    };
    const later = (key: string, ms: number): void => {
      const id = window.setTimeout(() => {
        bot.pending.delete(id);
        fire(key);
      }, ms);
      bot.pending.add(id);
    };
    window.__trainer?.onStimulus((e: StimulusEvent) => {
      const x = e.expected;
      const now = performance.now();
      const answerAt = x.kind === 'press' ? now + bot.delayMs : x.kind === 'timed' ? e.onset + x.targetOffsetMs : null;
      bot.stimuli.push({ module: e.module, kind: x.kind, onset: e.onset, answerAt, cond: e.cond ?? null });
      if (x.kind !== 'withhold' && answerAt !== null) later(x.key, Math.max(0, answerAt - now));
    });
  }, delayMs);
}

/** Changes the delay of later `press` answers (a longer one keeps a stimulus on screen for a screenshot). */
export async function setPressDelay(page: Page, delayMs: number): Promise<void> {
  await page.evaluate((ms) => {
    if (window.__bot !== undefined) window.__bot.delayMs = ms;
  }, delayMs);
}

/**
 * Drops the presses the bot has scheduled but not sent. Call it before interrupting a block: a press
 * left over from the interrupted block would land in the fresh one as a false start.
 */
export async function cancelPendingPresses(page: Page): Promise<void> {
  await page.evaluate(() => {
    const bot = window.__bot;
    if (bot === undefined) return;
    for (const id of bot.pending) clearTimeout(id);
    bot.pending.clear();
  });
}

/**
 * A screen by its `data-screen` (spec §8.14); `none` — nothing on screen yet (a session between two steps), `unknown` —
 * a session screen without a known `data-screen`: the bot stops on it.
 */
export type Screen = ScreenId | 'none' | 'unknown';

/**
 * Screens the driver acts on; it waits through the others (`checking`, `loading`, `reaction`). A `notice` is acted on
 * only for a diagnostic replay (`data-reason` `timing` or `restart`).
 */
const ACTIONABLE: readonly Screen[] = ['intro', 'warn', 'instruction', 'rest', 'table', 'series', 'memory', 'taskset', 'mock', 'lesson', 'result', 'mock-result', 'mistakes', 'fatigue', 'notice', 'done'];
/** Notices a perfect player still meets: a diagnostic block replayed after dropped frames or restarted by the first Esc. */
const PASSED_NOTICES: readonly string[] = ['timing', 'restart'];
/** The sections a session returns to: a free session ends on one of them, without an end screen (§7.9). */
const SECTIONS: readonly Screen[] = ['home', 'exercises'];
/** Screens a perfect player never sees: the bot fails on them. */
const STOPPERS: readonly Screen[] = ['notice', 'pause', 'save-error', 'history-error', 'crash', 'start-failed', 'boot-error', 'load-error', 'unknown'];

/**
 * The current screen: inside a session its screen (`.session [data-screen]`), otherwise the page's. A screen that needs
 * an action is returned once (`fresh`): the call marks its root element, so the same screen is not acted on twice while
 * the app is still busy with the first action. `stopAt` is never marked.
 */
async function claimScreen(page: Page, stopAt: Screen): Promise<{ kind: Screen; reason: string | null; exercise: string | null; fresh: boolean }> {
  type Lists = { ids: readonly string[]; actionable: readonly string[]; passed: readonly string[]; stopAt: string };
  const found = await page.evaluate(({ ids, actionable, passed, stopAt }: Lists) => {
    const session = document.querySelector('.session');
    const root = session === null ? document.querySelector('[data-screen]') : session.querySelector('[data-screen]');
    if (root === null) {
      // An empty session screen is between two steps; anything else in it without a mark is a screen the bot cannot know.
      const kind = session === null || session.firstElementChild === null ? 'none' : 'unknown';
      return { kind, reason: null, exercise: null, fresh: false };
    }
    const id = root.getAttribute('data-screen') ?? '';
    const kind = ids.includes(id) ? id : 'unknown';
    const reason = root.getAttribute('data-reason');
    const exercise = root.getAttribute('data-exercise');
    if (!actionable.includes(kind) || (kind === 'notice' && !passed.includes(reason ?? ''))) return { kind, reason, exercise, fresh: false };
    const seen = (window.__botSeen ??= new WeakSet());
    const fresh = !seen.has(root);
    // The screen the caller stops at is left unclaimed: the next playSession acts on it.
    if (kind !== stopAt) seen.add(root);
    return { kind, reason, exercise, fresh };
  }, { ids: SCREEN_IDS, actionable: ACTIONABLE, passed: PASSED_NOTICES, stopAt });
  return { ...found, kind: found.kind as Screen };
}

/** A card of the day: Home has loaded (a done card has no button). */
const HOME_LOADED = '[data-screen="home"] [data-part]';

/** Clicks the button with this `data-action` on the session screen. */
async function act(page: Page, action: 'primary' | 'secondary'): Promise<void> {
  await page.locator(`.session [data-action="${action}"]`).click();
}

type TableTask = 'black_up' | 'red_down' | 'alternate' | 'schulte';
interface Cell {
  value: number;
  color: 'red' | 'black';
}

/** The click order of a table task (same rules as src/modules/tables/gorbov.ts taskSequence). */
export function tableOrder(task: TableTask, cellCount: number): Cell[] {
  switch (task) {
    case 'black_up':
      return Array.from({ length: 24 }, (_, i) => ({ value: i + 1, color: 'black' }));
    case 'red_down':
      return Array.from({ length: 25 }, (_, i) => ({ value: 25 - i, color: 'red' }));
    case 'alternate': {
      const seq: Cell[] = [];
      for (let i = 1; i <= 24; i++) seq.push({ value: i, color: 'black' }, { value: 26 - i, color: 'red' });
      seq.push({ value: 1, color: 'red' });
      return seq;
    }
    case 'schulte':
      return Array.from({ length: cellCount }, (_, i) => ({ value: i + 1, color: 'black' }));
  }
}

/** Clicks every cell of the table on screen in task order (the grid may reshuffle: each cell is looked up anew). */
export async function playTable(page: Page): Promise<void> {
  const grid = page.locator('.table-grid');
  const task = (await grid.getAttribute('data-task')) as TableTask | null;
  expect(task, 'table grid exposes data-task').not.toBeNull();
  const cellCount = await grid.locator('.table-cell').count();
  // The run starts at the first frame with the grid on screen; clicks before it are ignored.
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => { requestAnimationFrame(() => { r(); }); })));
  for (const cell of tableOrder(task as TableTask, cellCount)) {
    await grid.locator(`.table-cell[data-value="${String(cell.value)}"][data-color="${cell.color}"]`).click();
  }
}

/**
 * Answers every item of the number-series block on screen with the exposed answer: a number typed, a letter item
 * (`data-answer-kind="letter"`) by the key event of the letter's ЙЦУКЕН key (F12). Returns the kinds of the items it
 * answered, in order.
 */
export async function playSeries(page: Page): Promise<string[]> {
  const input = page.getByRole('textbox', { name: 'Ответ' });
  const kinds: string[] = [];
  for (;;) {
    const item = await page.evaluate(() => {
      const el = document.querySelector('.series-item');
      if (el === null) return null;
      return {
        answer: el.getAttribute('data-e2e-answer'),
        kind: el.getAttribute('data-answer-kind'),
        counter: document.querySelector('.series .muted')?.textContent ?? '',
      };
    });
    if (item === null) return kinds;
    expect(item.answer, 'number series exposes data-e2e-answer in e2e mode').not.toBeNull();
    kinds.push(item.kind ?? '');
    const answer = item.answer ?? '';
    if (item.kind === 'letter') {
      await input.focus();
      await pressLetterKeys(page, [answer]);
      await expect(input).toHaveValue(answer);
    } else {
      await input.fill(answer);
    }
    await input.press('Enter');
    await page.waitForFunction(
      (counter) => document.querySelector('.series-item') === null || document.querySelector('.series .muted')?.textContent !== counter,
      item.counter,
    );
  }
}

/**
 * A wrong number for the exposed answer of a set (§11.6: the right one plus 1): an integer or a decimal plus 1, a common
 * fraction a/b as (a + b)/b, a mixed number with its whole part plus 1 — the same notation, so the answer reads and is
 * wrong; a negative answer without its minus.
 */
export function wrongNumber(answer: string): string {
  if (answer.startsWith('-')) return answer.slice(1);
  const fraction = /^(\d+)\/(\d+)$/u.exec(answer);
  if (fraction !== null) return `${String(Number(fraction[1]) + Number(fraction[2]))}/${fraction[2] ?? ''}`;
  const lead = /^(\d+)(.*)$/u.exec(answer);
  if (lead === null) throw new Error(`wrongNumber: ${answer} is not a number`);
  return `${String(Number(lead[1]) + 1)}${lead[2] ?? ''}`;
}

/** The options of a wrong choice (§11.6: each the next one round): `keys` of `count`, each moved one on. */
function nextOptions(keys: readonly number[], count: number): number[] {
  return keys.map((k) => (k % count) + 1);
}

export interface TaskSetOptions {
  /** The tasks to answer wrong, by their place in this set screen (1 — the first task the bot meets). */
  wrongAt?: readonly number[];
  /** The tasks to skip with Space, by the same places. */
  skipAt?: readonly number[];
  /** Called on the feedback of a wrong or skipped task, before its main button (checks, screenshots). */
  onFeedback?: (place: number) => Promise<void>;
}

/**
 * Plays the set on screen (§8.6, §11.6) until another screen comes: reads `data-answer-kind` and `data-e2e-answer` of
 * each task; a number or a letter is typed into the field and sent with Enter; one option is its key and Enter, two
 * options their two keys and Enter. At the places of `wrongAt` it answers wrong (a number plus 1, another letter, each
 * option the next one round) and on the feedback presses the main button; at the places of `skipAt` it presses Space and
 * goes on from the feedback the same way. A right answer goes on by itself. Keys are pressed only once the screen
 * listens (the press-until idiom). Returns the kind of every task it answered, in order.
 */
export async function playTaskSet(page: Page, o: TaskSetOptions = {}): Promise<string[]> {
  const root = page.locator('.session [data-screen="taskset"]');
  const kinds: string[] = [];
  for (let place = 1; ; place++) {
    const task = await page.waitForFunction(() => {
      const el = document.querySelector('.session [data-screen]');
      if (el?.getAttribute('data-screen') !== 'taskset') return { done: true, kind: '', answer: '', header: '', options: 0 };
      if (el.getAttribute('data-phase') !== 'task' || el.querySelector('[data-action="primary"]:disabled') !== null) return null;
      return {
        done: false,
        kind: el.getAttribute('data-answer-kind') ?? '',
        answer: el.getAttribute('data-e2e-answer') ?? '',
        header: el.querySelector('h2')?.textContent ?? '',
        options: el.querySelectorAll('.choices li').length,
      };
    });
    const t = await task.jsonValue();
    if (t === null || t.done) return kinds;
    expect(t.answer, 'a set exposes data-e2e-answer in e2e mode').not.toBe('');
    kinds.push(t.kind);
    const wrong = o.wrongAt?.includes(place) === true;
    const skip = o.skipAt?.includes(place) === true;
    const feedback = (): Promise<boolean> => root.evaluate((el) => el.getAttribute('data-phase') === 'feedback').catch(() => false);
    if (skip) {
      await pressUntil(page, ' ', feedback);
    } else if (t.kind === 'choice' || t.kind === 'pick2') {
      const right = t.answer.split(',').map(Number);
      const keys = wrong ? nextOptions(right, t.options) : right;
      for (const [i, key] of keys.entries()) {
        await pressUntil(page, String(key), () => root.locator('.choices li[aria-checked="true"]').count().then((n) => n === i + 1));
      }
      await pressUntil(page, 'Enter', feedback);
    } else {
      const field = root.getByRole('textbox', { name: 'Ответ' });
      await expect(field).toBeFocused();
      const given = !wrong ? t.answer : t.kind === 'letter' ? (t.answer === 'А' ? 'Б' : 'А') : wrongNumber(t.answer);
      await field.fill(given);
      await field.press('Enter');
      await expect(root, `${t.header}: «${given}» was read (no hint about the notation)`).toHaveAttribute('data-phase', 'feedback');
    }
    if (wrong || skip) {
      await o.onFeedback?.(place);
      await root.locator('[data-action="primary"]').click();
    }
    // This task leaves the screen: the next one comes (another header), or another screen.
    await page.waitForFunction(
      (header) => {
        const el = document.querySelector('.session [data-screen]');
        return el?.getAttribute('data-screen') !== 'taskset' || (el.getAttribute('data-phase') === 'task' && el.querySelector('h2')?.textContent !== header);
      },
      t.header,
    );
  }
}

export interface MockOptions {
  /** The first tasks to skip with Space on their first visit (they are answered when Enter brings them back round). */
  skipFirst?: number;
  /** Tasks never answered, by their number (Space on every visit): they stay without an answer. */
  leaveBlank?: readonly number[];
  /** Tasks answered wrong, by their number (a number plus 1, another letter, each option the next one round). */
  wrongAt?: readonly number[];
  /** How the test ends once every task to answer has its answer: «Закончить» clicked (default), or the keys only. */
  finish?: 'click' | 'keys';
}

/** What the test screen shows: the task on screen, its kind and answer, its options, the cells, an open question. */
interface MockSeen {
  item: number;
  kind: string;
  answer: string;
  options: number;
  cells: string[];
  asking: boolean;
}

/** What the test screen shows now. */
function readMock(page: Page): Promise<MockSeen> {
  return page.locator('.session [data-screen="mock"]').evaluate((el) => ({
    item: Number(el.getAttribute('data-item')),
    kind: el.getAttribute('data-answer-kind') ?? '',
    answer: el.getAttribute('data-e2e-answer') ?? '',
    options: el.querySelectorAll('.choices li').length,
    cells: [...el.querySelectorAll('.strip-cell')].map((c) => c.getAttribute('data-state') ?? ''),
    asking: el.querySelector('[role="alertdialog"]') !== null,
  }));
}

/**
 * Answers the task of the test on screen by Enter (right, or `wrong`: a number plus 1, another letter, each option the
 * next one round) and waits until the screen moves on; returns its kind. Options by their keys once the screen listens.
 */
export async function answerMockTask(page: Page, wrong = false): Promise<string> {
  const root = page.locator('.session [data-screen="mock"]');
  const t = await readMock(page);
  expect(t.answer, 'the test exposes data-e2e-answer in e2e mode').not.toBe('');
  const moved = (): Promise<boolean> => readMock(page).then((x) => x.asking || x.item !== t.item);
  if (t.kind === 'choice' || t.kind === 'pick2') {
    const right = t.answer.split(',').map(Number);
    const keys = wrong ? nextOptions(right, t.options) : right;
    for (const [i, key] of keys.entries()) {
      await pressUntil(page, String(key), () => root.locator('.choices li[aria-checked="true"]').count().then((c) => c === i + 1));
    }
    await pressUntil(page, 'Enter', moved);
  } else {
    const field = root.getByRole('textbox', { name: 'Ответ' });
    await expect(field).toBeFocused();
    const given = !wrong ? t.answer : t.kind === 'letter' ? (t.answer === 'А' ? 'Б' : 'А') : wrongNumber(t.answer);
    await field.fill(given);
    await field.press('Enter');
    await expect.poll(moved, { message: `task ${String(t.item)}: «${given}» was taken (no hint about the notation)` }).toBe(true);
  }
  return t.kind;
}

/**
 * Plays «Как на тесте» on screen (§5.3, §11.6) to its result: every task by Enter — a number or a letter typed into the
 * field, options by their keys —, the first `skipFirst` tasks skipped with Space and answered when Enter brings them back,
 * the `leaveBlank` ones skipped every time, the `wrongAt` ones answered wrong; then «Закончить» and, with tasks left
 * without an answer, «Закончить» of its question; when every task has its answer, the question comes by itself and its
 * Enter finishes. Keys are pressed only once the screen listens (the press-until idiom). Returns the kind of every task
 * answered, in the order answered.
 */
export async function playMock(page: Page, o: MockOptions = {}): Promise<string[]> {
  const root = page.locator('.session [data-screen="mock"]');
  await expect(root).toBeVisible();
  const read = (): Promise<MockSeen> => readMock(page);
  const blank = new Set(o.leaveBlank ?? []);
  const skipped = new Set<number>();
  const kinds: string[] = [];
  /** The screen has moved on from task `item` (another task, or the question). */
  const movedFrom = (item: number) => (): Promise<boolean> => read().then((x) => x.asking || x.item !== item);
  for (;;) {
    const t = await read();
    const toAnswer = t.cells.filter((c, i) => c !== 'answered' && !blank.has(i + 1)).length;
    if (t.asking || toAnswer === 0) break;
    if (blank.has(t.item) || (t.item <= (o.skipFirst ?? 0) && !skipped.has(t.item))) {
      skipped.add(t.item);
      await pressUntil(page, ' ', movedFrom(t.item));
      continue;
    }
    kinds.push(await answerMockTask(page, o.wrongAt?.includes(t.item) === true));
  }
  const ask = root.getByRole('alertdialog');
  if (!(await read()).asking) {
    if (o.finish === 'keys') {
      // Tab from the task to «Закончить» (its main button «Ответить» first), then Enter.
      const finish = root.locator('.actions [data-action="secondary"]');
      await expect(async () => {
        await page.keyboard.press('Tab');
        await expect(finish).toBeFocused({ timeout: 500 });
      }).toPass({ timeout: 10_000 });
      await page.keyboard.press('Enter');
    } else {
      await root.locator('.actions [data-action="secondary"]').click();
    }
    await expect(ask).toBeVisible();
  }
  // With tasks left, «Закончить» is the second button of the question; with every answer given, its main one (Enter).
  const left = (await read()).cells.some((c) => c !== 'answered');
  if (left) {
    if (o.finish === 'keys') {
      await page.keyboard.press('Tab');
      await expect(ask.locator('[data-action="secondary"]')).toBeFocused();
      await page.keyboard.press('Enter');
    } else await ask.locator('[data-action="secondary"]').click();
  } else {
    await expect(ask.locator('[data-action="primary"]')).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.session [data-screen="mock-result"]')).toBeVisible();
  return kinds;
}

/**
 * Presses `key` until `done` holds: a set screen listens to the window from the task after it came up (useKeyDown), so
 * a key sent at once can be lost. Only for keys a further press does not undo once `done` holds.
 */
export async function pressUntil(page: Page, key: string, done: () => Promise<boolean>): Promise<void> {
  await expect(async () => {
    if (!(await done())) await page.keyboard.press(key);
    expect(await done()).toBe(true);
  }).toPass({ timeout: 10_000 });
}

/** What an English layout prints on the ЙЦУКЕН letter keys that are not letter keys there. */
const ENGLISH_PUNCTUATION: Readonly<Record<string, string>> = {
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
};

/**
 * The physical key of a letter on a ЙЦУКЕН keyboard (src/modules/numseries/letters.ts, the one letters source), with
 * what an English layout prints on it: the bot types like a user who never switched the layout (Review focus 1).
 */
function letterKey(letter: string): { code: string; key: string } | null {
  const code = LETTER_KEY_CODES[letter];
  if (code === undefined) return null;
  return { code, key: ENGLISH_PUNCTUATION[code] ?? code.replace(/^Key/, '').toLowerCase() };
}

/** Key events of the letters' keys on the focused element: `keyboard.type` sends no keydown for Cyrillic. */
async function pressLetterKeys(page: Page, letters: readonly string[]): Promise<void> {
  const keys = letters.flatMap((x) => letterKey(x) ?? []);
  expect(keys, `letters ${letters.join(',')} have keys`).toHaveLength(letters.length);
  await page.evaluate((events) => {
    for (const init of events) {
      const target = document.activeElement ?? document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
      target.dispatchEvent(new KeyboardEvent('keyup', { ...init, bubbles: true, cancelable: true }));
    }
  }, keys);
}

/**
 * Plays the memory block on screen: waits for each response screen, reproduces the exposed row (digits and the 3×3
 * card, `data-mode="card3x3"`, typed; letters as key events of their ЙЦУКЕН keys — `keyboard.type` sends no keydown for
 * Cyrillic — cells clicked), sends it with Enter, and returns when the block's screen is gone.
 */
export async function playMemory(page: Page): Promise<void> {
  for (;;) {
    const next = await page.waitForFunction(() => {
      const root = document.querySelector('.session [data-screen]');
      if (root?.getAttribute('data-screen') !== 'memory') return { done: true, answer: '', mode: '', counter: '' };
      const r = root.querySelector('.memory-response[data-e2e-answer]');
      if (r === null) return null;
      return {
        done: false,
        answer: r.getAttribute('data-e2e-answer') ?? '',
        mode: r.getAttribute('data-mode') ?? '',
        counter: r.querySelector('.muted')?.textContent ?? '',
      };
    });
    const trial = await next.jsonValue();
    // waitForFunction resolves on a truthy value only.
    if (trial === null || trial.done) return;
    const items = trial.answer.split(',');
    // Keys are listened to from the task after the response screen mounts.
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => { requestAnimationFrame(() => { r(); }); })));
    if (trial.mode === 'positions') {
      for (const cell of items) await page.locator(`.memory-cell[data-cell="${cell}"]`).click();
    } else if (trial.mode === 'letters') {
      await pressLetterKeys(page, items);
    } else {
      await page.keyboard.type(items.join(''));
    }
    await page.keyboard.press('Enter');
    // This response leaves the screen: the next trial is shown, or (after the last one, once it is saved) the next screen.
    await page.waitForFunction(
      (counter) => document.querySelector('.memory-response .muted')?.textContent !== counter,
      trial.counter,
    );
  }
}

/** From Home to Settings by its navigation item. */
async function openSettings(page: Page): Promise<void> {
  await page.locator('[data-nav="settings"]').click();
  await expect(page.locator('[data-screen="settings"]')).toBeVisible();
}

/** From Settings back to Home by its navigation item. */
async function backHome(page: Page): Promise<void> {
  await page.locator('[data-nav="home"]').click();
  await expect(page.locator(HOME_LOADED).first()).toBeVisible();
}

/** On Settings: opens «Дополнительно» (spec §8.11), where the copy of the data is; an open one stays open. */
export async function openMore(page: Page): Promise<void> {
  const more = page.locator('[data-screen="settings"] details');
  if (!(await more.evaluate((d) => (d as HTMLDetailsElement).open))) await more.locator('summary').click();
  await expect(more).toHaveAttribute('open', '');
}

/** «Сохранить копию данных» in Settings; returns the text of the trainer-export-*.json download (from Home, back on Home after). */
export async function exportedFile(page: Page): Promise<string> {
  await openSettings(page);
  await openMore(page);
  const download = page.waitForEvent('download', { predicate: (d) => /^trainer-export-.*\.json$/.test(d.suggestedFilename()) });
  await page.getByRole('button', { name: 'Сохранить копию данных' }).click();
  const path = await (await download).path();
  await backHome(page);
  return readFileSync(path, 'utf8');
}

/** On Settings: picks `text` as the copy through the file dialog of «Восстановить из копии» (in «Дополнительно»). */
export async function chooseExportFile(page: Page, text: string): Promise<void> {
  await openMore(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Восстановить из копии' }).click();
  await (await chooser).setFiles({ name: 'trainer-export.json', mimeType: 'application/json', buffer: Buffer.from(text, 'utf8') });
}

/**
 * An export file with a training history: each session (a training unless `kind` says otherwise) at local noon `daysAgo`
 * local calendar days before the page's today, in the page's time zone (the app counts days there, whatever this
 * process's zone is), ended 10 minutes later, with its blocks a minute apart. A block takes the given fields over a ПЗМР block at level 0. Written by the
 * app's own exportBundle, so a restore reads it as a real file.
 */
export async function historyBundle(page: Page, o: { sessions: { daysAgo: number; kind?: SessionKind; blocks?: Partial<BlockRow>[] }[] }): Promise<string> {
  const noons = await page.evaluate(
    (days) =>
      days.map((n) => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        d.setHours(12, 0, 0, 0);
        return d.getTime();
      }),
    o.sessions.map((s) => s.daysAgo),
  );
  const repo = new MemoryRepository();
  for (const [i, s] of o.sessions.entries()) {
    const start = noons[i] as number;
    const at = (minutes: number): string => new Date(start + minutes * 60_000).toISOString();
    const sessionId = `e2e-session-${String(i)}`;
    const kind = s.kind ?? 'training';
    await repo.createSession({ id: sessionId, startedAt: at(0), endedAt: at(10), kind, phase: kind === 'mock' ? 'none' : 'base', appVersion: '0.2.0' });
    for (const [k, over] of (s.blocks ?? []).entries()) {
      const row: BlockRow = {
        id: `${sessionId}-block-${String(k)}`,
        sessionId,
        module: 'pzmr',
        lBefore: 0,
        lAfter: 0,
        paramsJson: '{}',
        score: 1,
        flags: [],
        startedAt: at(k + 1),
        summaryJson: '{}',
        ...over,
      };
      await repo.addBlock(row, [], []);
    }
  }
  return exportBundle(repo, '0.2.0');
}

/** Home → Settings → the file → «Восстановить» → «Готово.» → Home again, with the history of `text`. */
export async function restoreBundle(page: Page, text: string): Promise<void> {
  await openSettings(page);
  await chooseExportFile(page, text);
  await page.getByRole('button', { name: 'Восстановить', exact: true }).click();
  await expect(page.getByText(/^Готово\./)).toBeVisible();
  await backHome(page);
}

/** The page's local date `days` from today, YYYY-MM-DD (the app counts days in the page's time zone). */
export async function pageDate(page: Page, days: number): Promise<string> {
  return page.evaluate((n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const two = (x: number): string => String(x).padStart(2, '0');
    return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  }, days);
}

export interface PlayOptions {
  /** Called once per screen before the bot acts on it (screenshots, checks). */
  onScreen?: (kind: Screen) => Promise<void>;
  /**
   * Stop (without acting) when this screen comes up; default 'done' — or the section a free session returns to after
   * the «Готово» of its last result, once a session screen was seen.
   */
  stopAt?: Screen;
  timeoutMs?: number;
}

/** A screen the bot passed, with the `data-exercise` of its root (null: the screen has none, as a block screen). */
export interface Visit {
  screen: Screen;
  exercise: string | null;
}

/** The screens a session passed, in order (a screen shown twice in a row once), and the same with their exercises. */
export type Played = Screen[] & { visits: Visit[] };

/**
 * Plays the session on screen to the end (`done`, left on screen; a free session: back on the section it was started
 * from) or until `stopAt`. Fails on an interruption notice (other than a diagnostic replay), a save or read error, a
 * pause, a crash or a screen without a known `data-screen`: a perfect player never sees them. Returns the screens it
 * passed; their `visits` carry the `data-exercise` of each (two parts of one block screen are told apart by the rest or
 * the rule between them).
 */
export async function playSession(page: Page, o: PlayOptions = {}): Promise<Played> {
  const stopAt = o.stopAt ?? 'done';
  const deadline = Date.now() + (o.timeoutMs ?? 150_000);
  const seen: Played = Object.assign<Screen[], { visits: Visit[] }>([], { visits: [] });
  let last: Visit = { screen: 'none', exercise: null };
  for (;;) {
    if (Date.now() > deadline) throw new Error(`playSession: timed out; screens so far: ${seen.join(' → ')}`);
    const { kind, reason, exercise, fresh } = await claimScreen(page, stopAt);
    if (kind !== last.screen || exercise !== last.exercise) {
      if (kind !== last.screen) seen.push(kind);
      last = { screen: kind, exercise };
      seen.visits.push(last);
    }
    if (kind === stopAt) {
      if (fresh && o.onScreen !== undefined) await o.onScreen(kind);
      return seen;
    }
    // A free session is over once its section is back (the screens before the session do not count).
    if (stopAt === 'done' && SECTIONS.includes(kind) && seen.some((k) => k !== 'none' && !SECTIONS.includes(k))) return seen;
    if (STOPPERS.includes(kind) && !(kind === 'notice' && PASSED_NOTICES.includes(reason ?? ''))) {
      const text = await page.locator('main').innerText();
      throw new Error(`playSession: unexpected ${kind} screen${reason === null ? '' : ` (${reason})`}: ${text}`);
    }
    if (!fresh) {
      await page.waitForTimeout(20);
      continue;
    }
    if (o.onScreen !== undefined) await o.onScreen(kind);
    switch (kind) {
      case 'intro':
      case 'warn':
      case 'instruction':
      case 'rest':
      case 'lesson':
      case 'result':
      case 'mock-result':
      case 'mistakes':
      case 'notice':
        await act(page, 'primary');
        break;
      case 'mock':
        await playMock(page);
        break;
      case 'table':
        await playTable(page);
        break;
      case 'series':
        await playSeries(page);
        break;
      case 'memory':
        await playMemory(page);
        break;
      case 'taskset':
        await playTaskSet(page);
        break;
      case 'fatigue':
        await act(page, 'secondary');
        break;
      case 'done':
        return seen;
      default:
        break;
    }
  }
}

/** Opens the app in e2e mode and waits for Home with the reaction bot installed. */
export async function openApp(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.locator(HOME_LOADED).first()).toBeVisible();
  await installReactionBot(page);
}
