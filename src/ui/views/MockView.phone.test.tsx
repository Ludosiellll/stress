import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_E2E_SLOTS } from '../../engine/mockPlan';
import { hashString } from '../../engine/rng';
import { patternOwner } from '../../engine/types';
import { buildMock } from '../../modules/mock/compose';
import { checkAnswer, encodeAnswer } from '../../modules/tasks/answer';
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
 * «Как на тесте» on the phone (phone spec §4.13, D5, D7, D9; plan A4; mockup a-mock-item, a-mock-strip, a-mock-finish):
 * a task with «Все задания» and the time at the top, the panel of a set at the bottom; «Все задания» its own screen
 * (`data-panel="all"`) with the legend and the cells; the questions from the bottom; the system Back is Esc. The same state
 * and rules as on the laptop: one answer per task, in order, never a time above the limit.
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

/** Shown order: груша, огурец, абрикос, слива, персик — «огурец» (original 0) is place 2. */
const CHOICE = task(2, {
  id: 'v_odd:2',
  exercise: 'words',
  pattern: 'v_odd',
  prompt: { kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['груша', 'огурец', 'абрикос', 'слива', 'персик'], order: [2, 0, 1, 4, 3] },
  answer: { kind: 'choice', key: 0, options: 5 },
});
const PAIRS = generateTask('d_numbers', 3, 1260);

/** Four tasks: a number, one of five, pairs of numbers, a number. */
const FOUR: TaskItem[] = [task(1), CHOICE, PAIRS, task(4)];
const LIMIT = 900_000;
const step = (items: TaskItem[] = FOUR, limitMs = LIMIT): StepOf<'mock_block'> => ({ kind: 'mock_block', items, limitMs });

function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function show(s: StepOf<'mock_block'> = step(), phone = true) {
  const onSubmit = vi.fn<(answers: MockAnswer[], usedMs: number) => void>();
  const onAbort = vi.fn<() => void>();
  const view = <MockView step={s} exposeAnswer={false} busy={false} onSubmit={onSubmit} onAbort={onAbort} />;
  const r = render(phone ? <ProfileContext.Provider value="mobile">{view}</ProfileContext.Provider> : view);
  pass(0);
  return { onSubmit, onAbort, unmount: r.unmount, root: () => document.querySelector('[data-screen="mock"]') as HTMLElement };
}

const act$ = (id: string): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(`[data-action="${id}"]`);
/**
 * A tap, NEXT_GUARD_MS after the one before: a finger, not the second tap of a double tap (MockView.taps.phone.test.tsx
 * covers those).
 */
function tap(el: Element | null): void {
  if (el === null) throw new Error('nothing to tap');
  pass(NEXT_GUARD_MS);
  act(() => {
    fireEvent.click(el);
  });
}
const panel = (): HTMLElement | null => document.querySelector('[data-panel="all"]');
const inPanel = (id: string): HTMLButtonElement | null => panel()?.querySelector<HTMLButtonElement>(`[data-action="${id}"]`) ?? null;
const ask = (): HTMLElement | null => document.querySelector('[role="alertdialog"]');
const inAsk = (id: string): HTMLButtonElement | null => ask()?.querySelector<HTMLButtonElement>(`[data-action="${id}"]`) ?? null;
const item = (): number => Number(document.querySelector('[data-screen="mock"]')?.getAttribute('data-item'));
const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Ответ' });
const hint = (): string => [...document.querySelectorAll('.sheet-hint')].map((h) => h.textContent).join('');
const cells = (): HTMLButtonElement[] => [...(panel()?.querySelectorAll<HTMLButtonElement>('.strip-cell') ?? [])];
const press = (key: string): void => {
  pass(0);
  act(() => {
    fireEvent.keyDown(window, { key, code: key });
  });
};
/** Taps the keys of `text` on the keypad. */
function typeKeys(text: string): void {
  for (const k of keysFor(text)) tap(document.querySelector(`.keypad [data-key="${k}"]`));
}
const answer = (): void => {
  tap(act$('primary'));
};
const openAll = (): void => {
  tap(act$('all'));
};
const answersOf = (f: ReturnType<typeof show>): MockAnswer[] => f.onSubmit.mock.calls[0]?.[0] ?? [];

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

describe('the task of the test on the phone (§4.13; frame a-mock-item)', () => {
  it('«Все задания» and «Осталось 15:00» at the top, «Задание 1 из 4» on the sheet, the field and the keypad, «Пропустить» and «Ответить»; no strip, no key named', () => {
    const s = show();
    const all = act$('all');
    expect(all?.textContent).toBe('Все задания');
    expect(s.root().querySelector('.mock-time')?.textContent).toBe('Осталось 15:00');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Задание 1 из 4');
    expect(s.root().querySelector('.strip')).toBeNull();
    expect(panel()).toBeNull();
    expect(field().inputMode).toBe('none');
    expect(document.querySelectorAll('.keypad [data-key]').length).toBeGreaterThanOrEqual(15);
    expect(act$('skip')?.textContent).toBe('Пропустить');
    expect(act$('primary')?.textContent).toBe('Ответить');
    expect(s.root().querySelectorAll('kbd')).toHaveLength(0);
    expect(s.root().textContent).not.toMatch(/Enter|Пробел|Esc/u);
    // Options keep their numbers (they are not keys on the phone), nothing else.
    tap(act$('skip'));
    expect(item()).toBe(2);
    expect([...s.root().querySelectorAll('kbd')].every((k) => k.closest('.choices') !== null)).toBe(true);
  });

  it('the keypad writes the answer, «Ответить» records it as the laptop does and goes to the next task without an answer', () => {
    const s = show(step(FOUR, 60_000));
    typeKeys('4');
    expect(field().value).toBe('4');
    answer();
    expect(item()).toBe(2);
    pass(60_000);
    expect(answersOf(s).map((a) => a.given)).toEqual(['4', null, null, null]);
  });

  it('«Ответить» with nothing entered: «Введи ответ или нажми „Пропустить“.»; nothing recorded', () => {
    show();
    answer();
    expect(item()).toBe(1);
    expect(hint()).toBe('Введи ответ или нажми „Пропустить“.');
    tap(act$('skip'));
    answer();
    expect(hint()).toBe('Введи ответ или нажми „Пропустить“.');
  });

  it('options are tapped; «Ответить» answers; the row «0…N» chooses the number of pairs and gives it as typed', () => {
    const s = show(step(FOUR, 60_000));
    tap(act$('skip'));
    tap(document.querySelectorAll('.choices li')[1] ?? null);
    expect(item()).toBe(2);
    answer();
    expect(item()).toBe(3);
    const right = encodeAnswer(PAIRS.answer);
    tap(document.querySelector(`[data-count="${right}"]`));
    expect(document.querySelector(`[data-count="${right}"]`)?.getAttribute('aria-pressed')).toBe('true');
    answer();
    expect(item()).toBe(4);
    pass(60_000);
    const answers = answersOf(s);
    expect(FOUR.map((t, i) => (answers[i]?.given === null ? 'none' : checkAnswer(t.answer, answers[i]?.given ?? null, 'mock').result))).toEqual(['none', 'correct', 'correct', 'none']);
  });

  it('«Пропустить» leaves the task with its dot and goes to the next one without an answer, round', () => {
    show();
    typeKeys('4');
    answer();
    expect(item()).toBe(2);
    tap(act$('skip'));
    expect(item()).toBe(3);
    tap(act$('skip'));
    tap(act$('skip'));
    // Task 1 has its answer: the round goes on to task 2.
    expect(item()).toBe(2);
    openAll();
    expect(cells().map((c) => c.dataset.state)).toEqual(['answered', 'skipped', 'skipped', 'skipped']);
  });

  it('a task opens with its recorded answer, never with one typed and not recorded', () => {
    show();
    typeKeys('12');
    tap(act$('skip'));
    openAll();
    tap(cells()[0] ?? null);
    expect(item()).toBe(1);
    expect(field().value).toBe('');
    typeKeys('4');
    answer();
    openAll();
    tap(cells()[0] ?? null);
    expect(field().value).toBe('4');
    // Erased and «Ответить»: the answer goes, as an emptied field and Enter on the laptop.
    act(() => {
      fireEvent.change(field(), { target: { value: '' } });
    });
    answer();
    openAll();
    expect(cells()[0]?.dataset.state).toBe('skipped');
  });
});

describe('«Все задания» (§4.13; frame a-mock-strip)', () => {
  it('its own screen: the title, the time, the legend with its counts, a button per task, «Закончить» and «К заданию {i}»', () => {
    const s = show();
    typeKeys('4');
    answer();
    tap(act$('skip'));
    openAll();
    const p = panel() as HTMLElement;
    expect(p.closest('[data-screen="mock"]')).toBe(s.root());
    expect(p.querySelector('h2')?.textContent).toBe('Все задания');
    expect(p.querySelector('.mock-time')?.textContent).toMatch(/^Осталось 14:5\d$/u);
    expect([...p.querySelectorAll('.ph-legend li')].map((l) => l.textContent)).toEqual(['есть ответ · 1', 'пропущено · 1', 'не открывал', 'сейчас']);
    expect(cells().map((c) => c.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON']);
    expect(cells().map((c) => c.dataset.state)).toEqual(['answered', 'skipped', 'blank', 'blank']);
    expect(cells().map((c) => c.getAttribute('aria-current'))).toEqual([null, null, 'step', null]);
    expect(cells()[1]?.getAttribute('aria-label')).toBe('Задание 2: пропущено, вернуться');
    expect(inPanel('secondary')?.textContent).toBe('Закончить');
    expect(inPanel('primary')?.textContent).toBe('К заданию 3');
    // The task is under it, kept as it was.
    expect((s.root().querySelector('.ph-mock') as HTMLElement).hidden).toBe(true);
  });

  it('a conclusion of «Логические выводы»: its question over its statements, as in a set', () => {
    const fifty = buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [] });
    const at = fifty.findIndex((t) => patternOwner(t.pattern) === 'inference' && t.prompt.kind === 'choice' && t.prompt.context.length > 0);
    expect(at).toBeGreaterThanOrEqual(0);
    show(step(fifty));
    openAll();
    tap(cells()[at] ?? null);
    expect(document.querySelector('.sheet')?.classList.contains('is-ask-first')).toBe(true);
    openAll();
    tap(cells()[0] ?? null);
    expect(document.querySelector('.sheet')?.classList.contains('is-ask-first')).toBe(false);
  });

  it('fifty cells for the real test, twelve under the e2e scale', () => {
    const fifty = buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [] });
    const a = show(step(fifty));
    openAll();
    expect(cells()).toHaveLength(50);
    a.unmount();
    const twelve = buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [], slots: MOCK_E2E_SLOTS });
    show(step(twelve, 60_000));
    openAll();
    expect(cells()).toHaveLength(12);
  });

  it('a tap on a cell goes to its task without recording; «К заданию {i}» goes back to the task on screen', () => {
    const s = show(step(FOUR, 60_000));
    typeKeys('7');
    openAll();
    tap(cells()[3] ?? null);
    expect(panel()).toBeNull();
    expect(item()).toBe(4);
    openAll();
    tap(inPanel('primary'));
    expect(panel()).toBeNull();
    expect(item()).toBe(4);
    openAll();
    tap(cells()[3] ?? null);
    expect(item()).toBe(4);
    pass(60_000);
    expect(answersOf(s).map((a) => a.given)).toEqual([null, null, null, null]);
  });

  it('the clock goes on while it is open; Enter of an outer keyboard goes back to the task, it never answers', () => {
    const s = show();
    typeKeys('4');
    openAll();
    const before = Number(s.root().dataset.leftMs);
    pass(30_000);
    expect(Number(s.root().dataset.leftMs)).toBe(before - 30_000);
    expect(panel()?.querySelector('.mock-time')?.textContent).toMatch(/^Осталось 14:[23]\d$/u);
    press('Enter');
    expect(panel()).toBeNull();
    expect(item()).toBe(1);
    expect(s.onSubmit).not.toHaveBeenCalled();
    openAll();
    expect(cells()[0]?.dataset.state).toBe('blank');
  });

  it('«Закончить» with tasks left: «Закончить?» from the bottom, «Вернуться» the main one; its «Закончить» sends the answers', () => {
    const s = show();
    openAll();
    tap(inPanel('secondary'));
    const q = ask() as HTMLElement;
    expect(q.querySelector('h2')?.textContent).toBe('Закончить?');
    expect(q.querySelector('p')?.textContent).toBe('Без ответа осталось 4 задания.');
    expect(inAsk('primary')?.textContent).toBe('Вернуться');
    expect(inAsk('secondary')?.textContent).toBe('Закончить');
    // The main one at the right: after the other in the row.
    expect([...q.querySelectorAll('.btn-row button')].map((b) => b.textContent)).toEqual(['Закончить', 'Вернуться']);
    pass(10_000);
    tap(inAsk('primary'));
    expect(ask()).toBeNull();
    expect(panel()).not.toBeNull();
    tap(inPanel('secondary'));
    tap(inAsk('secondary'));
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
    // Ten seconds and the five taps, each NEXT_GUARD_MS after the one before.
    expect(s.onSubmit.mock.calls[0]?.[1]).toBe(10_000 + 5 * NEXT_GUARD_MS);
  });

  it('every task answered: the question comes by itself, «Вернуться к ответам» and «Закончить» (the main one)', () => {
    const s = show();
    typeKeys('4');
    answer();
    tap(document.querySelectorAll('.choices li')[1] ?? null);
    answer();
    tap(document.querySelector(`[data-count="${encodeAnswer(PAIRS.answer)}"]`));
    answer();
    typeKeys('4');
    answer();
    const q = ask() as HTMLElement;
    expect(q.textContent).toMatch(/На все задания есть ответ\. Осталось 14:5\d\./u);
    expect([...q.querySelectorAll('.btn-row button')].map((b) => b.textContent)).toEqual(['Вернуться к ответам', 'Закончить']);
    expect(inAsk('primary')?.textContent).toBe('Закончить');
    tap(inAsk('secondary'));
    expect(ask()).toBeNull();
    openAll();
    tap(inPanel('secondary'));
    expect(inAsk('primary')?.textContent).toBe('Закончить');
    tap(inAsk('primary'));
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
    expect(answersOf(s).every((a) => a.given !== null)).toBe(true);
  });
});

describe('the system Back on the test (§5, D7)', () => {
  it('Esc (Back) asks «Прервать? …» with «Продолжить» the main one; Back again closes the question; the clock goes on', () => {
    const s = show();
    press('Escape');
    const q = ask() as HTMLElement;
    expect(q.querySelector('h2')?.textContent).toBe('Прервать?');
    expect(q.querySelector('p')?.textContent).toBe('Результат не сохранится. Время идёт.');
    expect(inAsk('primary')?.textContent).toBe('Продолжить');
    expect(inAsk('secondary')?.textContent).toBe('Прервать');
    pass(60_000);
    expect(s.root().querySelector('.mock-time')?.textContent).toBe('Осталось 14:00');
    press('Escape');
    expect(ask()).toBeNull();
    expect(s.onAbort).not.toHaveBeenCalled();
    press('Escape');
    tap(inAsk('secondary'));
    expect(s.onAbort).toHaveBeenCalledTimes(1);
    expect(s.onSubmit).not.toHaveBeenCalled();
  });

  it('Back on «Все задания» asks too; a tap on the dimmed screen closes the question, as «Продолжить»', () => {
    const s = show();
    openAll();
    press('Escape');
    expect(ask()).not.toBeNull();
    tap(document.querySelector('.ph-scrim'));
    expect(ask()).toBeNull();
    expect(panel()).not.toBeNull();
    expect(s.onAbort).not.toHaveBeenCalled();
  });

  it('no button on screen stops the test: the only «Прервать» is in the question of Back', () => {
    show();
    expect(screen.queryByRole('button', { name: /Прервать/u })).toBeNull();
    openAll();
    expect(screen.queryByRole('button', { name: /Прервать/u })).toBeNull();
  });
});

describe('the end of the test on the phone (§5.3)', () => {
  it('time out with the keypad typed and not entered: it is given; one answer per task, in order, no time above the limit', () => {
    const s = show(step(FOUR, 60_000));
    pass(5000);
    typeKeys('4');
    answer();
    pass(3000);
    tap(act$('skip'));
    pass(2000);
    // Task 3 (pairs): a number chosen and left without «Ответить» — not taken: another task was opened.
    tap(document.querySelector('[data-count="1"]'));
    openAll();
    tap(cells()[3] ?? null);
    typeKeys('12,5');
    pass(80_000);
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
    const [answers, usedMs] = s.onSubmit.mock.calls[0] ?? [[], 0];
    expect(usedMs).toBe(60_000);
    expect(answers.map((a) => a.itemId)).toEqual(FOUR.map((t) => t.id));
    expect(answers.map((a) => a.given)).toEqual(['4', null, null, '12,5']);
    for (const a of answers) expect(a.timeMs).toBeLessThanOrEqual(60_000);
    expect(answers.reduce((sum, a) => sum + a.timeMs, 0)).toBe(usedMs);
    // The input is closed.
    expect(act$('primary')?.disabled).toBe(true);
    expect(act$('all')?.disabled).toBe(true);
  });

  it('the time runs out with «Все задания» open or a question up: the answers go once', () => {
    const s = show(step(FOUR, 60_000));
    openAll();
    tap(inPanel('secondary'));
    pass(61_000);
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
    expect(inAsk('secondary')?.disabled).toBe(true);
  });

  it('the field stops at 32 signs on the keypad', () => {
    show();
    typeKeys('1'.repeat(40));
    expect(field().value).toHaveLength(32);
  });
});

describe('the screen is kept on while the test is on screen (§4.13)', () => {
  it('the Wake Lock is asked at the start and let go at the end; not on the laptop', async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ released: false, release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    try {
      const laptop = show(step(), false);
      expect(request).not.toHaveBeenCalled();
      laptop.unmount();
      const s = show();
      expect(request).toHaveBeenCalledWith('screen');
      await act(async () => {
        await Promise.resolve();
      });
      s.unmount();
      expect(release).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(navigator, 'wakeLock');
    }
  });
});

describe('without a provider: the laptop’s test screen of 0.4.0', () => {
  it('the header, the strip of cells, «Ответить» with its key, the line of keys and «Закончить»; no «Все задания»', () => {
    const s = show(step(), false);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Как на тесте · задание 1 из 4');
    expect(s.root().querySelectorAll('.strip-cell')).toHaveLength(4);
    expect(s.root().querySelector('.keys-line')).not.toBeNull();
    expect(act$('all')).toBeNull();
    expect(act$('skip')).toBeNull();
    expect(s.root().querySelector('.keypad')).toBeNull();
    expect(act$('primary')?.querySelector('kbd')?.textContent).toBe('Enter');
  });
});
