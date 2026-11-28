import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeAnswer } from '../../modules/tasks/answer';
import { generateTask } from '../../modules/tasks/select';
import type { AnswerSpec, TaskItem } from '../../modules/tasks/types';
import { setActiveBanks } from '../../modules/verbal/source';
import type { MockAnswer, StepOf } from '../../session/steps';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { keysFor } from '../keypad';
import { ProfileContext } from '../profile';
import MockView from './MockView';
import { NEXT_GUARD_MS } from './TaskSetView';

/**
 * The second tap of a double tap on the phone test (review A4, Important 1 and 2; plan Review Focus 4): for NEXT_GUARD_MS
 * (A3's guard, 400 ms) after what is on screen changes, a tap on the control that now stands under the finger does
 * nothing — a question coming up or going, «Все задания» opening or closing guard every control on screen; a new task
 * after «Ответить» or «Пропустить» guards only those two buttons, never the keypad, the row or the options. The keys
 * (Back, Enter of an outer keyboard), the clock and the laptop are not touched.
 */

const HOURS: AnswerSpec = { kind: 'number', value: { n: 4, d: 1 }, forms: ['integer', 'decimal', 'fraction', 'mixed'], reduced: false, display: 'integer', places: null, unitLabel: 'ч' };

function task(n: number, over: Partial<TaskItem> = {}): TaskItem {
  return {
    id: `t_towards:${String(n)}`,
    exercise: 'problems',
    pattern: 't_towards',
    seed: n,
    targetD: 1100,
    difficulty: 1100,
    prompt: { kind: 'text', text: `Задача ${String(n)}: между городами 480 км, скорости 64 и 56 км/ч. Через сколько часов они встретятся?`, lines: [] },
    answer: HOURS,
    solution: ['Ответ: 4 ч.'],
    column: null,
    baseLimitMs: 90_000,
    params: {},
    ...over,
  };
}

const CHOICE = task(2, {
  id: 'v_odd:2',
  exercise: 'words',
  pattern: 'v_odd',
  prompt: { kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['груша', 'огурец', 'абрикос', 'слива', 'персик'], order: [2, 0, 1, 4, 3] },
  answer: { kind: 'choice', key: 0, options: 5 },
});
const PAIRS = generateTask('d_numbers', 3, 1260);
/** A number, one of five, pairs of numbers, a number. */
const FOUR: TaskItem[] = [task(1), CHOICE, PAIRS, task(4)];
/** Two numbers. */
const TWO: TaskItem[] = [task(1), task(4)];

function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function show(items: TaskItem[] = FOUR, phone = true) {
  const onSubmit = vi.fn<(answers: MockAnswer[], usedMs: number) => void>();
  const onAbort = vi.fn<() => void>();
  const step: StepOf<'mock_block'> = { kind: 'mock_block', items, limitMs: 900_000 };
  const view = <MockView step={step} exposeAnswer={false} busy={false} onSubmit={onSubmit} onAbort={onAbort} />;
  render(phone ? <ProfileContext.Provider value="mobile">{view}</ProfileContext.Provider> : view);
  pass(0);
  return { onSubmit, onAbort };
}

function tap(el: Element | null): void {
  if (el === null) throw new Error('nothing to tap');
  act(() => {
    fireEvent.click(el);
  });
}
const q = (sel: string): HTMLElement | null => document.querySelector(sel);
const dock = (id: string): HTMLElement | null => q(`.ph-mock .ph-dock [data-action="${id}"]`);
const inPanel = (id: string): HTMLElement | null => q(`[data-panel="all"] [data-action="${id}"]`);
const inAsk = (id: string): HTMLElement | null => q(`[role="alertdialog"] [data-action="${id}"]`);
const cell = (i: number): HTMLElement | null => document.querySelectorAll<HTMLElement>('[data-panel="all"] .strip-cell')[i] ?? null;
const key = (k: string): HTMLElement | null => q(`.keypad [data-key="${k}"]`);
const item = (): number => Number(q('[data-screen="mock"]')?.getAttribute('data-item'));
const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Ответ' });
function typeKeys(text: string): void {
  for (const k of keysFor(text)) tap(key(k));
}
const press = (k: string, target: Window | Element = window): void => {
  pass(0);
  act(() => {
    fireEvent.keyDown(target, { key: k, code: k });
  });
};
/** Long enough for the guard to have passed. */
const settle = (): void => {
  pass(NEXT_GUARD_MS);
};

beforeAll(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterAll(() => {
  setActiveBanks(null);
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-28T10:00:00'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a double tap on the phone test (review A4, Important 1 and 2)', () => {
  it('uses A3’s guard of the set screen, 400 ms', () => {
    expect(NEXT_GUARD_MS).toBe(400);
  });

  it('(a) the last «Ответить» tapped twice: the question that came up stays; its «Закончить» after 400 ms sends the answers, once', () => {
    const s = show();
    typeKeys('4');
    tap(dock('primary'));
    settle();
    tap(document.querySelectorAll('.choices li')[1] ?? null);
    tap(dock('primary'));
    settle();
    tap(q(`[data-count="${encodeAnswer(PAIRS.answer)}"]`));
    tap(dock('primary'));
    settle();
    typeKeys('4');
    tap(dock('primary'));
    expect(q('[role="alertdialog"]')?.textContent).toContain('На все задания есть ответ.');
    // The second tap lands on «Закончить» of the question, at the place of «Ответить».
    tap(inAsk('primary'));
    pass(NEXT_GUARD_MS - 50);
    tap(inAsk('primary'));
    tap(q('.ph-scrim'));
    expect(s.onSubmit).not.toHaveBeenCalled();
    expect(q('[role="alertdialog"]')).not.toBeNull();
    pass(50);
    tap(inAsk('primary'));
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('(b) «Закончить» on «Все задания» tapped twice: the question «Закончить?» stays, nothing is sent', () => {
    const s = show();
    tap(q('[data-action="all"]'));
    settle();
    tap(inPanel('secondary'));
    expect(q('[role="alertdialog"] h2')?.textContent).toBe('Закончить?');
    tap(inAsk('secondary'));
    expect(s.onSubmit).not.toHaveBeenCalled();
    expect(q('[role="alertdialog"]')).not.toBeNull();
    settle();
    tap(inAsk('secondary'));
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('(c) a cell, then a key within 400 ms: the answer stays as recorded; a key after it types', () => {
    show();
    typeKeys('4');
    tap(dock('primary'));
    expect(item()).toBe(2);
    tap(q('[data-action="all"]'));
    // Opening «Все задания» guards its cells too.
    tap(cell(0));
    expect(q('[data-panel="all"]')).not.toBeNull();
    settle();
    tap(cell(0));
    expect(item()).toBe(1);
    expect(field().value).toBe('4');
    tap(key('8'));
    expect(field().value).toBe('4');
    tap(dock('skip'));
    expect(item()).toBe(1);
    settle();
    tap(key('8'));
    expect(field().value).toBe('48');
  });

  it('(d) «К заданию i», then «Ответить» within 400 ms: nothing recorded, the task stays', () => {
    show();
    typeKeys('7');
    tap(q('[data-action="all"]'));
    settle();
    tap(inPanel('primary'));
    expect(q('[data-panel="all"]')).toBeNull();
    tap(dock('primary'));
    expect(item()).toBe(1);
    settle();
    tap(q('[data-action="all"]'));
    expect(cell(0)?.dataset.state).toBe('blank');
  });

  it('(e) «Продолжить» (or «Вернуться»), then a tap within 400 ms on what is beneath: nothing happens', () => {
    show();
    typeKeys('4');
    press('Escape');
    settle();
    tap(inAsk('primary'));
    expect(q('[role="alertdialog"]')).toBeNull();
    tap(dock('primary'));
    tap(key('5'));
    expect(item()).toBe(1);
    expect(field().value).toBe('4');
    // «Вернуться» over «Все задания»: the cells beneath are guarded the same way.
    tap(q('[data-action="all"]'));
    settle();
    tap(inPanel('secondary'));
    settle();
    tap(inAsk('primary'));
    tap(cell(3));
    tap(inPanel('primary'));
    expect(q('[data-panel="all"]')).not.toBeNull();
    expect(item()).toBe(1);
  });

  it('(f) «Пропустить» tapped twice moves one task, not two', () => {
    show();
    tap(dock('skip'));
    tap(dock('skip'));
    expect(item()).toBe(2);
    tap(document.querySelectorAll('.choices li')[1] ?? null);
    tap(dock('primary'));
    expect(item()).toBe(2);
    settle();
    tap(dock('skip'));
    expect(item()).toBe(3);
  });

  it('(g) after a task change the keypad, the row and the options take a tap at once', () => {
    show(TWO);
    typeKeys('4');
    tap(dock('primary'));
    expect(item()).toBe(2);
    pass(100);
    tap(key('5'));
    expect(field().value).toBe('5');
  });

  it('the row and the options at once after a task change too', () => {
    show();
    tap(dock('skip'));
    tap(document.querySelectorAll('.choices li')[1] ?? null);
    expect(document.querySelectorAll('.choices li[aria-checked="true"]')).toHaveLength(1);
    settle();
    tap(dock('skip'));
    tap(q('[data-count="2"]'));
    expect(q('[data-count="2"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('the keys are not guarded: Back closes a question it just opened; Enter of an outer keyboard answers at once', () => {
    const s = show(TWO);
    typeKeys('4');
    press('Escape');
    press('Escape');
    expect(q('[role="alertdialog"]')).toBeNull();
    press('Enter', field());
    expect(item()).toBe(2);
    // The keypad beneath the question that just went waits for the guard; Enter did not.
    settle();
    typeKeys('4');
    press('Enter', field());
    expect(q('[role="alertdialog"]')).not.toBeNull();
    press('Enter');
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('the clock is not guarded: the time out with a question just up sends the answers', () => {
    const s = show(TWO);
    tap(q('[data-action="all"]'));
    pass(900_000);
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('(h) the laptop: no guard', () => {
  it('Enter twice in a row on the last answer: the question that came up and «Закончить» at once, as before', () => {
    const s = show(TWO, false);
    act(() => {
      fireEvent.change(field(), { target: { value: '4' } });
      fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    });
    act(() => {
      fireEvent.change(field(), { target: { value: '4' } });
      fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    });
    expect(q('[role="alertdialog"]')).not.toBeNull();
    press('Enter');
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('a click on the question’s button right after it came up acts at once', () => {
    const s = show(TWO, false);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Закончить' }));
    });
    act(() => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Закончить' }).at(-1) as HTMLElement);
    });
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
  });
});
