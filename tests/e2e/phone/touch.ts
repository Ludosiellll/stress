import type { Page } from '@playwright/test';
import { keysFor } from '../../../src/ui/keypad';
import { wrongNumber } from '../bot';
import { expect } from './fixtures';

/**
 * A set by touch (phone spec §4.7, §4.8): the answer of the task on screen read from the e2e hooks (`data-answer-kind`,
 * `data-e2e-answer`) and given the way a finger gives it — the keys of the keypad (`data-key`), the system keyboard for a
 * letter, a tap on the row «0…N» (`data-count`) or on the options — then «Ответить». Taps work from the moment a control
 * shows (React's handlers, not the window's keys), so no press-until is needed for them; «Дальше» after a mistake ignores
 * a tap in its first 400 ms (the second tap of a double tap), so it is tapped until the task leaves.
 */

/** How the task on screen is answered on the phone. */
export type TouchInput = 'keypad' | 'letter' | 'count' | 'choice' | 'pick2';

interface OnScreen {
  kind: string;
  answer: string;
  header: string;
  options: number;
  pairs: number;
}

const SET = '.session [data-screen="taskset"]';

/** The task on screen, once its buttons are on: its kind, its answer, the text of its header, its options and pairs. */
async function taskOnScreen(page: Page): Promise<OnScreen | null> {
  const handle = await page.waitForFunction(() => {
    const el = document.querySelector('.session [data-screen]');
    if (el?.getAttribute('data-screen') !== 'taskset') return { done: true };
    if (el.getAttribute('data-phase') !== 'task' || el.querySelector('[data-action="primary"]:disabled') !== null) return null;
    return {
      done: false,
      kind: el.getAttribute('data-answer-kind') ?? '',
      answer: el.getAttribute('data-e2e-answer') ?? '',
      header: el.querySelector('h2')?.textContent ?? '',
      options: el.querySelectorAll('.choices li').length,
      pairs: el.querySelectorAll('[data-count]').length - 1,
    };
  });
  const t = (await handle.jsonValue()) as (OnScreen & { done: boolean }) | null;
  return t === null || t.done ? null : t;
}

/** The input of a task by what its screen shows. */
function inputOf(t: OnScreen): TouchInput {
  if (t.kind === 'choice' || t.kind === 'pick2') return t.kind;
  if (t.kind === 'letter') return 'letter';
  return t.pairs >= 0 ? 'count' : 'keypad';
}

/**
 * Answers the task on screen by touch and taps «Ответить»: right, or (`wrong`) wrong — a number plus 1 (bot.wrongNumber),
 * another letter, the next number of the row, each option the next one round. Returns how it was answered.
 */
export async function tapAnswer(page: Page, wrong = false): Promise<TouchInput> {
  const t = await taskOnScreen(page);
  if (t === null) throw new Error('tapAnswer: no task on screen');
  expect(t.answer, 'a set exposes data-e2e-answer in e2e mode').not.toBe('');
  const root = page.locator(SET);
  const input = inputOf(t);
  switch (input) {
    case 'keypad': {
      const text = wrong ? wrongNumber(t.answer) : t.answer;
      for (const key of keysFor(text)) await root.locator(`.keypad [data-key="${key}"]`).tap();
      break;
    }
    case 'letter': {
      const field = root.getByRole('textbox', { name: 'Ответ' });
      await expect(field).toHaveAttribute('inputmode', 'text');
      await field.fill(wrong ? (t.answer === 'А' ? 'Б' : 'А') : t.answer);
      break;
    }
    case 'count': {
      const n = Number(t.answer);
      await root.locator(`[data-count="${String(wrong ? (n + 1) % (t.pairs + 1) : n)}"]`).tap();
      break;
    }
    case 'choice':
    case 'pick2': {
      const right = t.answer.split(',').map(Number);
      const places = wrong ? right.map((k) => (k % t.options) + 1) : right;
      for (const place of places) await root.locator(`.choices li:nth-child(${String(place)})`).tap();
      await expect(root.locator('.choices li[aria-checked="true"]')).toHaveCount(places.length);
      break;
    }
  }
  await root.locator('[data-action="primary"]').tap();
  await expect(root, `${t.header}: «${t.answer}» was read (no hint about the notation)`).toHaveAttribute('data-phase', 'feedback');
  return input;
}

export interface TouchSetOptions {
  /** The tasks to answer wrong, by their place in this set screen (1 — the first task met). */
  wrongAt?: readonly number[];
  /** The tasks to skip with «Пропустить», by the same places. */
  skipAt?: readonly number[];
  /** Called with each task on screen before it is answered (checks, screenshots). */
  onTask?: (place: number, input: TouchInput) => Promise<void>;
  /** Called on the feedback of a wrong or skipped task, before «Дальше». */
  onFeedback?: (place: number) => Promise<void>;
}

/** Taps «Дальше» until the feedback is gone (the next task, or the next screen). */
async function tapNext(page: Page): Promise<void> {
  await expect(async () => {
    const next = page.locator(`${SET}[data-phase="feedback"] [data-action="primary"]`);
    if ((await next.count()) > 0) await next.tap({ timeout: 1_000 });
    await expect(page.locator(`${SET}[data-phase="feedback"]`)).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * Plays the set on screen by touch until another screen comes: each task answered by tapAnswer (right, or wrong at
 * `wrongAt`), or skipped with «Пропустить» at `skipAt`; after a mistake or a skip «Дальше»; a right answer goes on by
 * itself. Returns how each task was answered, in order.
 */
export async function playSetByTouch(page: Page, o: TouchSetOptions = {}): Promise<string[]> {
  const inputs: string[] = [];
  for (let place = 1; ; place++) {
    const t = await taskOnScreen(page);
    if (t === null) return inputs;
    const input = inputOf(t);
    inputs.push(input);
    await o.onTask?.(place, input);
    const wrong = o.wrongAt?.includes(place) === true;
    const skip = o.skipAt?.includes(place) === true;
    if (skip) {
      await page.locator(`${SET} [data-action="skip"]`).tap();
      await expect(page.locator(SET)).toHaveAttribute('data-phase', 'feedback');
    } else {
      await tapAnswer(page, wrong);
    }
    if (wrong || skip) {
      await o.onFeedback?.(place);
      await tapNext(page);
    }
    // This task leaves the screen: the next one comes (another header), or another screen.
    await page.waitForFunction((header) => {
      const el = document.querySelector('.session [data-screen]');
      return el?.getAttribute('data-screen') !== 'taskset' || (el.getAttribute('data-phase') === 'task' && el.querySelector('h2')?.textContent !== header);
    }, t.header);
  }
}

// ---------- «Как на тесте» by touch (phone spec §4.13) ----------

export interface TouchMockOptions {
  /** The first tasks to skip with «Пропустить» on their first visit; each is opened again from «Все задания» and answered. */
  skipFirst?: number;
  /** Tasks never answered, by their number («Пропустить» on every visit): they stay without an answer. */
  leaveBlank?: readonly number[];
  /** Tasks answered wrong, by their number (a number plus 1, another letter, the next number of the row, each option the next one round). */
  wrongAt?: readonly number[];
  /** Called with the number of each task on screen before it is answered (checks, screenshots). */
  onTask?: (item: number, input: TouchInput) => Promise<void>;
}

const MOCK = '.session [data-screen="mock"]';

interface MockOnScreen {
  item: number;
  of: number;
  kind: string;
  answer: string;
  input: TouchInput;
  options: number;
  pairs: number;
  asking: boolean;
  all: boolean;
}

/** What the test screen shows now. */
async function mockOnScreen(page: Page): Promise<MockOnScreen> {
  await expect(page.locator(MOCK)).toBeVisible();
  return page.locator(MOCK).evaluate((el): MockOnScreen => {
    const kind = el.getAttribute('data-answer-kind') ?? '';
    const pairs = el.querySelectorAll('[data-count]').length - 1;
    const input = kind === 'choice' || kind === 'pick2' ? kind : kind === 'letter' ? 'letter' : pairs >= 0 ? 'count' : 'keypad';
    return {
      item: Number(el.getAttribute('data-item')),
      of: Number(/из (\d+)/u.exec(el.querySelector('.ph-mock-place h2')?.textContent ?? '')?.[1] ?? '0'),
      kind,
      answer: el.getAttribute('data-e2e-answer') ?? '',
      input,
      options: el.querySelectorAll('.choices li').length,
      pairs,
      asking: el.querySelector('[role="alertdialog"]') !== null,
      all: el.querySelector('[data-panel="all"]') !== null,
    };
  });
}

/** Waits until the screen has moved on from task `item` (another task, or a question). */
async function movedFrom(page: Page, item: number): Promise<void> {
  await page.waitForFunction(
    ([sel, from]) => {
      const el = document.querySelector(sel);
      return el === null || el.querySelector('[role="alertdialog"]') !== null || el.getAttribute('data-item') !== String(from);
    },
    [MOCK, item] as const,
  );
}

/** Enters the answer of the task on screen by touch (right, or `wrong`) without «Ответить». */
async function enterMockAnswer(page: Page, t: MockOnScreen, wrong: boolean): Promise<void> {
  const root = page.locator(MOCK);
  switch (t.input) {
    case 'keypad': {
      for (const key of keysFor(wrong ? wrongNumber(t.answer) : t.answer)) await root.locator(`.keypad [data-key="${key}"]`).tap();
      break;
    }
    case 'letter':
      await root.getByRole('textbox', { name: 'Ответ' }).fill(wrong ? (t.answer === 'А' ? 'Б' : 'А') : t.answer);
      break;
    case 'count': {
      const n = Number(t.answer);
      await root.locator(`[data-count="${String(wrong ? (n + 1) % (t.pairs + 1) : n)}"]`).tap();
      break;
    }
    case 'choice':
    case 'pick2': {
      const right = t.answer.split(',').map(Number);
      const places = wrong ? right.map((k) => (k % t.options) + 1) : right;
      for (const place of places) await root.locator(`.choices li:nth-child(${String(place)})`).tap();
      await expect(root.locator('.choices li[aria-checked="true"]')).toHaveCount(places.length);
      break;
    }
  }
}

/** Opens «Все задания» and taps the cell of task `item`; waits for that task. */
export async function openTaskFromAll(page: Page, item: number): Promise<void> {
  const root = page.locator(MOCK);
  await root.locator('[data-action="all"]').tap();
  const panel = root.locator('[data-panel="all"]');
  await expect(panel).toBeVisible();
  await panel.locator('.strip-cell').nth(item - 1).tap();
  await expect(panel).toHaveCount(0);
  await expect(root).toHaveAttribute('data-item', String(item));
}

/**
 * Plays «Как на тесте» by touch to its result (phone spec §4.13): every task answered on the keypad, the system keyboard,
 * the row «0…N» or the options, then «Ответить»; the first `skipFirst` tasks skipped with «Пропустить» and, after the
 * next answer, opened again from «Все задания» and answered; the `leaveBlank` ones skipped every time; the `wrongAt`
 * ones answered wrong. Then «Все задания» → «Закончить» and the question's «Закончить» (with tasks left), or, when
 * every task has its answer, the question that came by itself and its «Закончить». Returns how each task was answered,
 * in the order answered.
 */
export async function playMockByTouch(page: Page, o: TouchMockOptions = {}): Promise<TouchInput[]> {
  const root = page.locator(MOCK);
  const blank = new Set(o.leaveBlank ?? []);
  const answered = new Set<number>();
  const skipped: number[] = [];
  const inputs: TouchInput[] = [];
  for (;;) {
    const t = await mockOnScreen(page);
    if (t.asking || answered.size + blank.size >= t.of) break;
    if (blank.has(t.item) || (t.item <= (o.skipFirst ?? 0) && !answered.has(t.item) && !skipped.includes(t.item))) {
      if (!blank.has(t.item)) skipped.push(t.item);
      await root.locator('[data-action="skip"]').tap();
      await movedFrom(page, t.item);
      continue;
    }
    await o.onTask?.(t.item, t.input);
    await enterMockAnswer(page, t, o.wrongAt?.includes(t.item) === true);
    await root.locator('.ph-dock [data-action="primary"]').tap();
    await movedFrom(page, t.item);
    answered.add(t.item);
    inputs.push(t.input);
    // A task skipped first: back to it through «Все задания», unless the question is up.
    const back = skipped.find((i) => !answered.has(i));
    if (back !== undefined && !(await mockOnScreen(page)).asking && (await root.getAttribute('data-item')) !== String(back)) await openTaskFromAll(page, back);
  }
  const ask = root.getByRole('alertdialog');
  if (!(await mockOnScreen(page)).asking) {
    await root.locator('[data-action="all"]').tap();
    await root.locator('[data-panel="all"] [data-action="secondary"]').tap();
    await expect(ask).toBeVisible();
  }
  // With tasks left, «Закончить» is the second button of the question; with every answer given, its main one.
  await ask.locator(blank.size > 0 ? '[data-action="secondary"]' : '[data-action="primary"]').tap();
  await expect(page.locator('.session [data-screen="mock-result"]')).toBeVisible();
  return inputs;
}
