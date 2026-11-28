import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_E2E_SLOTS } from '../../engine/mockPlan';
import { hashString } from '../../engine/rng';
import { buildMock } from '../../modules/mock/compose';
import { HINT_TEXT, checkAnswer, encodeAnswer } from '../../modules/tasks/answer';
import type { AnswerSpec, TaskItem } from '../../modules/tasks/types';
import { setActiveBanks } from '../../modules/verbal/source';
import type { MockAnswer, StepOf } from '../../session/steps';
import { sheetText } from '../../session/wording/task';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import MockView from './MockView';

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

/** Shown order: груша, огурец, абрикос, слива, персик — «огурец» (original 0) is key 2. */
const CHOICE = task(2, {
  id: 'v_odd:2',
  exercise: 'words',
  pattern: 'v_odd',
  prompt: { kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['груша', 'огурец', 'абрикос', 'слива', 'персик'], order: [2, 0, 1, 4, 3] },
  answer: { kind: 'choice', key: 0, options: 5 },
});
/** Keys 2 and 5 of the shown order are the originals 1 and 3. */
const PICK2 = task(3, {
  id: 'pr_two:3',
  exercise: 'proverbs',
  pattern: 'pr_two',
  prompt: { kind: 'pick2', stem: 'Найди две фразы, которые говорят об одном и том же.', options: ['а', 'б', 'в', 'г', 'д'], order: [0, 1, 2, 4, 3] },
  answer: { kind: 'pick2', key: [1, 3] },
});

/** Four tasks: a number, one of five, two of five, a number. */
const FOUR: TaskItem[] = [task(1), CHOICE, PICK2, task(4)];
const LIMIT = 900_000;

const step = (items: TaskItem[] = FOUR, limitMs = LIMIT): StepOf<'mock_block'> => ({ kind: 'mock_block', items, limitMs });

interface Shown {
  onSubmit: ReturnType<typeof vi.fn<(answers: MockAnswer[], usedMs: number) => void>>;
  onAbort: ReturnType<typeof vi.fn<() => void>>;
  root: () => HTMLElement;
  rerender: (busy: boolean) => void;
}

function show(s: StepOf<'mock_block'> = step(), exposeAnswer = false): Shown {
  const onSubmit = vi.fn<(answers: MockAnswer[], usedMs: number) => void>();
  const onAbort = vi.fn<() => void>();
  const view = (busy: boolean) => <MockView step={s} exposeAnswer={exposeAnswer} busy={busy} onSubmit={onSubmit} onAbort={onAbort} />;
  const { container, rerender } = render(view(false));
  // useKeyDown listens from the task after the mount.
  pass(0);
  return {
    onSubmit,
    onAbort,
    root: () => container.querySelector('[data-screen="mock"]') as HTMLElement,
    rerender: (busy) => {
      rerender(view(busy));
    },
  };
}

/** Time passes on the fake wall clock. */
function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Ответ' });
/** A key on the focused element; a screen part that came up listens from the task after it (useKeyDown): that task runs first. */
const key = (k: string, o: Partial<KeyboardEventInit> = {}): void => {
  const code = k === ' ' ? 'Space' : k === 'Enter' ? 'Enter' : /^\d$/u.test(k) ? `Digit${k}` : k;
  pass(0);
  act(() => {
    fireEvent.keyDown(document.activeElement ?? window, { key: k, code, ...o });
  });
};
function type(value: string): void {
  fireEvent.change(field(), { target: { value } });
}
function typeAndEnter(value: string): void {
  type(value);
  act(() => {
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
  });
}
/** Enter on the window: the key of a screen, not of a focused button (jsdom does not click a button on Enter). */
const enter = (): void => {
  pass(0);
  act(() => {
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
  });
};
const item = (s: Shown): number => Number(s.root().dataset.item);
const cells = (): string[] => [...document.querySelectorAll<HTMLElement>('.strip-cell')].map((c) => c.dataset.state ?? '');
const ringed = (): number => [...document.querySelectorAll('.strip-cell')].findIndex((c) => c.getAttribute('aria-current') === 'step') + 1;
const timeLeft = (): string => document.querySelector('.mock-time')?.textContent ?? '';
const hint = (): string => [...document.querySelectorAll('.sheet-hint')].map((h) => h.textContent).join('');
const button = (name: string): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string): void => {
  act(() => {
    fireEvent.click(button(name));
  });
};
const answersOf = (s: Shown): MockAnswer[] => s.onSubmit.mock.calls[0]?.[0] ?? [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-27T10:00:00'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('MockView: the screen (spec §5.3, §8.14)', () => {
  beforeAll(() => {
    setActiveBanks(FIXTURE_BANKS);
  });
  afterAll(() => {
    setActiveBanks(null);
  });

  it('its root carries data-screen, data-item and data-left-ms; the header, «Осталось 15:00», the first task and its field', () => {
    const s = show();
    expect(s.root().dataset.item).toBe('1');
    expect(s.root().dataset.leftMs).toBe('900000');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Как на тесте · задание 1 из 4');
    expect(timeLeft()).toBe('Осталось 15:00');
    expect(s.root().querySelector('.sheet .task')?.textContent).toContain('Задача 1');
    expect(document.activeElement).toBe(field());
    // The field stops at 32 characters, as on the set screen (U-R44 a).
    expect(field().maxLength).toBe(32);
    pass(10_250);
    expect(timeLeft()).toBe('Осталось 14:50');
    expect(Number(s.root().dataset.leftMs)).toBeLessThanOrEqual(890_000);
  });

  it('the strip: fifty numbered cells in two rows of 25 for the real test, twelve under the e2e scale', () => {
    const fifty = buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [] });
    const { unmount } = render(<MockView step={step(fifty)} exposeAnswer={false} busy={false} onSubmit={vi.fn()} onAbort={vi.fn()} />);
    expect([...document.querySelectorAll('.strip-row')].map((r) => r.children.length)).toEqual([25, 25]);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Как на тесте · задание 1 из 50');
    unmount();
    const twelve = buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [], slots: MOCK_E2E_SLOTS });
    render(<MockView step={step(twelve, 60_000)} exposeAnswer={false} busy={false} onSubmit={vi.fn()} onAbort={vi.fn()} />);
    expect([...document.querySelectorAll('.strip-row')].map((r) => r.children.length)).toEqual([12]);
    expect(timeLeft()).toBe('Осталось 01:00');
  });

  it('e2e mode exposes the kind and the answer of the task on screen', () => {
    const s = show(step(), true);
    expect([s.root().dataset.answerKind, s.root().dataset.e2eAnswer]).toEqual(['number', '4']);
    typeAndEnter('4');
    expect([s.root().dataset.answerKind, s.root().dataset.e2eAnswer]).toEqual(['choice', '2']);
    key('2');
    key('Enter');
    expect([s.root().dataset.answerKind, s.root().dataset.e2eAnswer]).toEqual(['pick2', '2,5']);
    const plain = show();
    expect(plain.root().dataset.e2eAnswer).toBeUndefined();
  });
});

describe('MockView: the keys (spec §5.3, the table of keys)', () => {
  it('Enter records the answer and goes to the next task without an answer by number, round; no feedback', () => {
    const s = show();
    typeAndEnter('5');
    expect(item(s)).toBe(2);
    // Nothing says right or wrong (§5.3).
    expect(document.querySelector('.fb-title, .mark')).toBeNull();
    expect(screen.queryByText(/Верно|Неверно/u)).toBeNull();
    // Task 3 skipped, task 4 answered: Enter on 2 goes round to 3, the only one left.
    key('2');
    key(' ');
    expect(item(s)).toBe(3);
    key(' ');
    expect(item(s)).toBe(4);
    typeAndEnter('7');
    expect(item(s)).toBe(2);
    key('2');
    key('Enter');
    expect(item(s)).toBe(3);
    expect(cells()).toEqual(['answered', 'answered', 'skipped', 'answered']);
  });

  it('Enter on an empty answer: «Введи ответ или нажми Пробел, чтобы пропустить.», the task stays', () => {
    const s = show();
    typeAndEnter('');
    expect(hint()).toBe('Введи ответ или нажми Пробел, чтобы пропустить.');
    expect(item(s)).toBe(1);
    typeAndEnter('   ');
    expect(item(s)).toBe(1);
    typeAndEnter('4');
    key('Enter');
    expect(hint()).toBe('Введи ответ или нажми Пробел, чтобы пропустить.');
    expect(item(s)).toBe(2);
  });

  it('an entry is checked as the controller checks it: a notation that does not read gets its hint, the task stays', () => {
    const s = show();
    typeAndEnter('4,,5');
    expect(checkAnswer(HOURS, '4,,5', 'mock')).toEqual({ result: 'hint', hint: 'syntax' });
    expect(hint()).toBe(sheetText(HINT_TEXT.syntax));
    expect(item(s)).toBe(1);
    // A near miss the training would hint about is taken in the test, as any readable answer.
    typeAndEnter('4.0');
    expect(item(s)).toBe(2);
  });

  it('Space skips: the task is marked «вернуться» (a dot) and the next one without an answer comes', () => {
    const s = show();
    key(' ');
    expect(item(s)).toBe(2);
    expect(cells()).toEqual(['skipped', 'blank', 'blank', 'blank']);
    expect(document.querySelectorAll('.strip-dot')).toHaveLength(1);
    // A space inside a typed number belongs to it («12 500»).
    key('ArrowDown');
    key('ArrowDown');
    expect(item(s)).toBe(4);
    type('12');
    key(' ');
    expect(item(s)).toBe(4);
  });

  it('↑ / ↓ and PageUp / PageDown go to the previous or next task by number, round, without recording', () => {
    const s = show();
    type('4');
    key('ArrowDown');
    expect(item(s)).toBe(2);
    expect(cells()[0]).toBe('skipped');
    key('PageDown');
    key('ArrowDown');
    expect(item(s)).toBe(4);
    key('ArrowDown');
    expect(item(s)).toBe(1);
    // The typed «4» was not recorded: the field is empty again.
    expect(field().value).toBe('');
    key('ArrowUp');
    expect(item(s)).toBe(4);
    key('PageUp');
    expect(item(s)).toBe(3);
    expect(ringed()).toBe(3);
  });

  it('1…5 choose an option and take it back; «выбери две» marks exactly two', () => {
    const s = show();
    key('ArrowDown');
    const chosen = (): string[] => [...document.querySelectorAll('.choices li[aria-checked="true"]')].map((li) => li.querySelector('kbd')?.textContent ?? '');
    key('3');
    expect(chosen()).toEqual(['3']);
    key('2');
    expect(chosen()).toEqual(['2']);
    key('2');
    expect(chosen()).toEqual([]);
    key('ArrowDown');
    expect(item(s)).toBe(3);
    key('1');
    key('Enter');
    expect(hint()).toBe('Отметь две фразы.');
    expect(item(s)).toBe(3);
    key('2');
    key('5');
    expect(chosen()).toEqual(['1', '2']);
    key('1');
    key('5');
    expect(chosen()).toEqual(['2', '5']);
    key('Enter');
    expect(item(s)).toBe(4);
  });

  it('a click on a cell goes to its task', () => {
    const s = show();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Задание 3: не открывалось' }), { detail: 1 });
    });
    expect(item(s)).toBe(3);
    expect(cells()[0]).toBe('skipped');
  });

  it('an answer can be changed and erased: an erased one is without an answer again', () => {
    const s = show();
    typeAndEnter('5');
    key('ArrowUp');
    expect(item(s)).toBe(1);
    expect(field().value).toBe('5');
    typeAndEnter('4');
    expect(cells()[0]).toBe('answered');
    key('ArrowUp');
    expect(field().value).toBe('4');
    // Erased: the field emptied and Enter.
    typeAndEnter('');
    expect(cells()[0]).toBe('skipped');
    expect(item(s)).toBe(2);
    // An option taken back and Enter erases it too.
    key('2');
    key('Enter');
    expect(item(s)).toBe(3);
    key('ArrowUp');
    expect(item(s)).toBe(2);
    key('2');
    key('Enter');
    expect(cells()[1]).toBe('skipped');
  });

  it('the cells: empty — not opened, a dot — skipped, filled — answered, ringed — the task on screen', () => {
    show();
    expect(cells()).toEqual(['blank', 'blank', 'blank', 'blank']);
    expect(ringed()).toBe(1);
    typeAndEnter('4');
    key(' ');
    expect(cells()).toEqual(['answered', 'skipped', 'blank', 'blank']);
    expect(ringed()).toBe(3);
  });

  it('a key with Ctrl, Alt or Meta is never the screen’s', () => {
    const s = show();
    key(' ', { altKey: true });
    key('ArrowDown', { ctrlKey: true });
    key('Escape', { metaKey: true });
    expect(item(s)).toBe(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('MockView: Esc and «Закончить» (spec §5.3)', () => {
  it('Esc: «Прервать? Результат не сохранится. Время идёт.» — «Продолжить» (main) goes back to the task, «Прервать» leaves', () => {
    const s = show();
    type('4');
    key('Escape');
    const ask = screen.getByRole('alertdialog');
    expect(ask.textContent).toContain('Прервать? Результат не сохранится. Время идёт.');
    expect(button('Продолжить (Enter)').dataset.action).toBe('primary');
    expect(button('Прервать').dataset.action).toBe('secondary');
    // The time goes on under the question.
    pass(5000);
    expect(timeLeft()).toBe('Осталось 14:55');
    click('Продолжить (Enter)');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // What was typed is still there.
    expect(field().value).toBe('4');
    expect(document.activeElement).toBe(field());
    key('Escape');
    key('Escape');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    key('Escape');
    click('Прервать');
    expect(s.onAbort).toHaveBeenCalledTimes(1);
    expect(s.onSubmit).not.toHaveBeenCalled();
  });

  it('«Закончить» with tasks left: «Закончить? Без ответа осталось {N} {заданий}.» — «Вернуться» (main), «Закончить»', () => {
    const s = show();
    typeAndEnter('4');
    click('Закончить');
    expect(screen.getByRole('alertdialog').textContent).toContain('Закончить? Без ответа осталось 3 задания.');
    expect(button('Вернуться (Enter)').dataset.action).toBe('primary');
    expect(document.activeElement).toBe(button('Вернуться (Enter)'));
    enter();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(item(s)).toBe(2);
    click('Закончить');
    act(() => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Закончить' }).at(-1) as HTMLElement);
    });
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('every task answered: «На все задания есть ответ. Осталось {мм:сс}.» — «Вернуться к ответам», «Закончить» (main)', () => {
    const s = show();
    pass(48_000);
    typeAndEnter('4');
    key('2');
    key('Enter');
    key('2');
    key('5');
    key('Enter');
    // The last answer: the question comes by itself.
    typeAndEnter('4');
    expect(screen.getByRole('alertdialog').textContent).toContain('На все задания есть ответ. Осталось 14:12.');
    expect(button('Закончить (Enter)').dataset.action).toBe('primary');
    click('Вернуться к ответам');
    expect(item(s)).toBe(4);
    // Reviewing: Enter on an answered task goes on by number.
    typeAndEnter('3');
    expect(item(s)).toBe(1);
    click('Закончить');
    enter();
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
    expect(answersOf(s).map((a) => a.given)).toEqual(['4', '#1', '#2+#4', '3']);
  });
});

describe('MockView: the time (spec §5.3)', () => {
  it('«Осталась минута» shows once, a minute before the end, without blinking', () => {
    show();
    const note = (): string => document.querySelector('.mock-note')?.textContent ?? '';
    pass(839_000);
    expect(note()).toBe('');
    pass(1250);
    expect(note()).toBe('Осталась минута');
    pass(5000);
    expect(note()).toBe('Осталась минута');
    pass(10_000);
    expect(note()).toBe('');
    pass(40_000);
    expect(note()).toBe('');
  });

  it('a test of a minute or less (the e2e scale) never shows it', () => {
    show(step(FOUR, 60_000));
    pass(30_000);
    expect(document.querySelector('.mock-note')?.textContent ?? '').toBe('');
  });

  it('the clock is the wall clock: questions and a lost window focus do not stop it', () => {
    show();
    key('Escape');
    pass(60_000);
    act(() => {
      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    pass(60_000);
    expect(timeLeft()).toBe('Осталось 13:00');
  });

  it('time out: the input closes, an answer typed and not recorded is given, the time used is the limit', () => {
    const s = show(step(FOUR, 60_000));
    typeAndEnter('4');
    pass(10_000);
    key('ArrowDown');
    key('ArrowDown');
    type('12,5');
    pass(50_000);
    expect(s.onSubmit).toHaveBeenCalledTimes(1);
    const [answers, usedMs] = s.onSubmit.mock.calls[0] ?? [[], 0];
    expect(usedMs).toBe(60_000);
    expect(answers.map((a) => a.given)).toEqual(['4', null, null, '12,5']);
    expect(field().disabled).toBe(true);
    key('ArrowUp');
    expect(document.querySelector('[data-screen="mock"]')?.getAttribute('data-item')).toBe('4');
    expect(timeLeft()).toBe('Осталось 00:00');
  });

  it('a choice made and not recorded is given at the end too', () => {
    const s = show(step(FOUR, 60_000));
    key(' ');
    key('2');
    pass(60_000);
    expect(answersOf(s).map((a) => a.given)).toEqual([null, '#1', null, null]);
  });

  it('onSubmit: one answer per task with its time and its visits; no time above its limit', () => {
    const t = show(step(FOUR, 60_000));
    pass(5000);
    typeAndEnter('4');
    pass(3000);
    key(' ');
    pass(2000);
    key(' ');
    pass(1000);
    key('ArrowUp');
    key('ArrowUp');
    pass(80_000);
    expect(t.onSubmit).toHaveBeenCalledTimes(1);
    const [answers, usedMs] = t.onSubmit.mock.calls[0] ?? [[], 0];
    expect(usedMs).toBe(60_000);
    expect(answers.map((a) => a.itemId)).toEqual(FOUR.map((x) => x.id));
    expect(answers.map((a) => a.visits)).toEqual([1, 2, 2, 1]);
    // The last task on screen, task 2, holds the rest of the minute.
    expect(answers.map((a) => a.timeMs)).toEqual([5000, 3000 + 49_000, 2000, 1000]);
    for (const a of answers) expect(a.timeMs).toBeLessThanOrEqual(60_000);
    expect(answers.reduce((sum, a) => sum + a.timeMs, 0)).toBe(usedMs);
  });

  it('«Закончить» sends what is in the field too, and the time on the clock', () => {
    const s = show();
    pass(30_000);
    type('4');
    click('Закончить');
    expect(screen.getByRole('alertdialog').textContent).toContain('Без ответа осталось 3 задания.');
    pass(2000);
    act(() => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Закончить' }).at(-1) as HTMLElement);
    });
    const [answers, usedMs] = s.onSubmit.mock.calls[0] ?? [[], 0];
    expect(usedMs).toBe(32_000);
    expect(answers[0]).toEqual({ itemId: FOUR[0]?.id, given: '4', timeMs: 32_000, visits: 1 });
  });

  it('busy (the answers are being saved): nothing reacts', () => {
    const s = show();
    s.rerender(true);
    pass(0);
    key(' ');
    key('Escape');
    expect(item(s)).toBe(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(field().disabled).toBe(true);
  });

  it('the answers given are those the controller scores: encodeAnswer of the right ones reads as right', () => {
    const s = show();
    typeAndEnter(encodeAnswer(HOURS));
    key('2');
    key('Enter');
    key('2');
    key('5');
    key('Enter');
    typeAndEnter('4');
    enter();
    const answers = answersOf(s);
    expect(FOUR.map((t, i) => checkAnswer(t.answer, answers[i]?.given ?? null, 'mock').result)).toEqual(['correct', 'correct', 'correct', 'correct']);
  });
});
