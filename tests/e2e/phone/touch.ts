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
