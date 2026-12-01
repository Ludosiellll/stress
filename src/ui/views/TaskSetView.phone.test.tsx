import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MINUS, NBSP } from '../../engine/text';
import type { Profile } from '../../engine/types';
import { HINT_TEXT, encodeAnswer } from '../../modules/tasks/answer';
import { generateTask } from '../../modules/tasks/select';
import type { AnswerSpec, TaskItem } from '../../modules/tasks/types';
import type { SetItem, StepOf, TaskAnswer } from '../../session/steps';
import { keysFor } from '../keypad';
import { ProfileContext } from '../profile';
import TaskSetView from './TaskSetView';

/**
 * A set on the phone (phone spec §4.7–§4.9, M-R17; plan Review Focus 3, 4): the header with «Пауза» at the right and the
 * row «3 из 8 | полоса | Осталось: N с»; a number on the keypad, a letter on the system keyboard, options and the row
 * «0…N» tapped, «Ответить» and «Пропустить» buttons; the feedback with «Дальше». The same state and the same rules as on
 * the laptop: one answer per task, never a time above its limit, nothing after the set ended. Without a provider the
 * screen is the laptop's.
 */

const HOURS: AnswerSpec = { kind: 'number', value: { n: 4, d: 1 }, forms: ['integer', 'decimal', 'fraction', 'mixed'], reduced: false, display: 'integer', places: null, unitLabel: 'ч' };

function task(over: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 't_towards:1',
    exercise: 'problems',
    pattern: 't_towards',
    seed: 1,
    targetD: 1100,
    difficulty: 1100,
    prompt: { kind: 'text', text: 'Между городами 480 км. Скорости поездов 64 и 56 км/ч. Через сколько часов они встретятся?', lines: [] },
    answer: HOURS,
    solution: ['Скорости складываем: 64 + 56 = 120 км/ч.', 'Делим расстояние на общую скорость: 480 : 120 = 4.', 'Ответ: 4 ч.'],
    column: null,
    baseLimitMs: 90_000,
    params: {},
    ...over,
  };
}

const NUMBER = task();
const SECOND = task({ id: 't_towards:2', seed: 2 });
const CHOICE = task({
  id: 'v_odd:3',
  exercise: 'words',
  pattern: 'v_odd',
  seed: 3,
  prompt: { kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['груша', 'огурец', 'абрикос', 'слива', 'персик'], order: [2, 0, 1, 4, 3] },
  answer: { kind: 'choice', key: 0, options: 5 },
  solution: ['Груша, слива, персик и абрикос — фрукты, а огурец — овощ.'],
});
const PICK2 = task({
  id: 'pr_two:4',
  exercise: 'proverbs',
  pattern: 'pr_two',
  seed: 4,
  prompt: { kind: 'pick2', stem: 'Найди две фразы, которые говорят об одном и том же.', options: ['а', 'б', 'в', 'г', 'д'], order: [0, 1, 2, 4, 3] },
  answer: { kind: 'pick2', key: [1, 3] },
  solution: ['Обе — о труде.'],
});
const LETTERS = task({
  id: 'letters:5',
  exercise: 'numseries',
  pattern: 'letters',
  seed: 5,
  prompt: { kind: 'series', terms: ['А', 'В', 'Д'], mode: 'next' },
  answer: { kind: 'letter', position: 7 },
  solution: ['Буквы идут через одну: после Д — Ж.', 'Ответ: Ж.'],
});
const PAIRS = generateTask('d_numbers', 3, 1260);
const NAMES = generateTask('d_names', 1, 1300);
const WRITTEN = generateTask('w_div', 1, 1100);

const item = (t: TaskItem, timeLimitMs = 60_000): SetItem => ({ task: t, timeLimitMs, review: null });

function step(tasks: TaskItem[], from = 1, of = tasks.length): StepOf<'task_set'> {
  return { kind: 'task_set', exercise: tasks[0]?.exercise === 'mock' ? 'problems' : (tasks[0]?.exercise ?? 'problems'), items: tasks.map((t) => item(t)), from, of };
}

interface Shown {
  onSubmit: ReturnType<typeof vi.fn>;
  onProgress: ReturnType<typeof vi.fn>;
  root: () => HTMLElement;
  rerender: (busy: boolean) => void;
  unmount: () => void;
}

function show(s: StepOf<'task_set'>, profile: Profile | null = 'mobile', exposeAnswer = false): Shown {
  const onSubmit = vi.fn();
  const onProgress = vi.fn();
  const view = (busy: boolean) => {
    const set = <TaskSetView step={s} exposeAnswer={exposeAnswer} busy={busy} onProgress={onProgress} onSubmit={onSubmit} />;
    return profile === null ? set : <ProfileContext.Provider value={profile}>{set}</ProfileContext.Provider>;
  };
  const { container, rerender, unmount } = render(view(false));
  return {
    onSubmit,
    onProgress,
    root: () => container.firstElementChild as HTMLElement,
    rerender: (busy) => {
      rerender(view(busy));
    },
    unmount,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const pass = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const action = (id: string): HTMLButtonElement => {
  const el = document.querySelector<HTMLButtonElement>(`[data-action="${id}"]`);
  if (el === null) throw new Error(`no data-action=${id}`);
  return el;
};
const tap = (el: Element): void => {
  fireEvent.click(el);
};
const tapKeys = (text: string): void => {
  for (const k of keysFor(text)) tap(document.querySelector(`[data-key="${k === ' ' ? ' ' : k}"]`) as Element);
};
const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Ответ' });
const answersOf = (fn: ReturnType<typeof vi.fn>, call = 0): TaskAnswer[] => (fn.mock.calls[call]?.[1] ?? fn.mock.calls[call]?.[0]) as TaskAnswer[];
const phase = (v: Shown): string | null => v.root().getAttribute('data-phase');
const live = (): string => document.querySelector('.fb-live')?.textContent ?? '';

describe('the set on the phone: the header (phone spec §4.7, M-R17)', () => {
  it('the name, «Пауза» at the right, «3 из 8», the bar and «Осталось: N с»; the root is the set screen', () => {
    const v = show(step([NUMBER], 3, 8));
    expect(v.root().getAttribute('data-screen')).toBe('taskset');
    expect(phase(v)).toBe('task');
    expect(document.querySelector('.sess-head h2 b')?.textContent).toBe('Задачи');
    expect(document.querySelector('.ph-count')?.textContent).toBe('3 из 8');
    expect(action('pause').textContent).toBe('Пауза');
    expect(document.querySelector('.time-bar')).not.toBeNull();
    expect(document.querySelector('.time-left')?.textContent).toBe(`Осталось: 60${NBSP}с`);
    pass(1000);
    expect(document.querySelector('.time-left')?.textContent).toBe(`Осталось: 59${NBSP}с`);
  });

  it('«Пауза» sends the window one Escape (the system Back does the same, phone spec §3.3)', () => {
    show(step([NUMBER]));
    const escapes: string[] = [];
    const listen = (e: KeyboardEvent): void => {
      escapes.push(e.key);
    };
    window.addEventListener('keydown', listen);
    tap(action('pause'));
    window.removeEventListener('keydown', listen);
    expect(escapes).toEqual(['Escape']);
  });

  it('no key badge but the numbers of the options, no line of keys', () => {
    show(step([CHOICE]));
    expect(document.querySelectorAll('kbd')).toHaveLength(5);
    expect(document.querySelectorAll('.choices kbd')).toHaveLength(5);
    expect(document.querySelector('.keys-line')).toBeNull();
    document.body.innerHTML = '';
    show(step([NUMBER]));
    expect(document.querySelectorAll('kbd')).toHaveLength(0);
    expect(document.querySelector('.keys-line')).toBeNull();
  });
});

describe('the set on the phone: a number on the keypad (phone spec §4.8)', () => {
  it('the field (no system keyboard) with its unit, the keypad, «Пропустить» and «Ответить»', () => {
    show(step([NUMBER]));
    expect(field().getAttribute('inputmode')).toBe('none');
    expect(field().nextElementSibling?.textContent).toBe('ч');
    expect(document.querySelectorAll('.keypad [data-key]')).toHaveLength(15);
    expect(action('skip').textContent).toBe('Пропустить');
    expect(action('primary').textContent).toBe('Ответить');
    expect(action('primary').getAttribute('aria-label')).toBe('Ответить (Enter)');
  });

  it('the keys write the field; «Ответить» answers with it, stored as encodeGiven', () => {
    const v = show(step([NUMBER, SECOND]));
    tapKeys('-1 3/4');
    expect(field().value).toBe(`${MINUS}1 3/4`);
    tap(document.querySelector('[data-key="erase"]') as Element);
    expect(field().value).toBe(`${MINUS}1 3/`);
    tap(document.querySelector('[data-key="4"]') as Element);
    tap(action('primary'));
    expect(phase(v)).toBe('feedback');
    expect(live()).toBe('Неверно');
    expect(answersOf(v.onProgress)[0]).toMatchObject({ itemId: NUMBER.id, given: '-1 3/4' });
  });

  it('the 33rd sign is not taken', () => {
    show(step([NUMBER]));
    for (let i = 0; i < 40; i++) tap(document.querySelector('[data-key="1"]') as Element);
    expect(field().value).toBe('1'.repeat(32));
  });

  it('an entry that does not read: the hint, the task stays', () => {
    const v = show(step([NUMBER]));
    tapKeys('4,,5');
    tap(action('primary'));
    expect(phase(v)).toBe('task');
    expect(document.querySelector('.sheet-hint')?.textContent).toMatch(/^Введи число\./u);
    expect(v.onProgress).not.toHaveBeenCalled();
  });

  it('«Пропустить»: «Пропущено» with the solution, the answer null and marked skipped; «Пауза» and «Дальше» on the feedback', () => {
    const v = show(step([NUMBER, SECOND], 2, 8));
    tapKeys('7');
    tap(action('skip'));
    expect(phase(v)).toBe('feedback');
    expect(live()).toBe('Пропущено');
    expect(answersOf(v.onProgress)[0]).toMatchObject({ given: null, reason: 'skipped' });
    expect(v.root().hasAttribute('data-auto')).toBe(false);
    expect(document.querySelector('.note')?.textContent).toContain('Скорости складываем');
    expect(document.querySelector('.sess-head h2')?.textContent).toBe('Задачи · 2 из 8');
    expect(action('pause').textContent).toBe('Пауза');
    expect(action('primary').textContent).toBe('Дальше');
    expect(document.querySelector('.keypad')).toBeNull();
  });

  it('right: «Верно» in place of «Ответ», the keypad and the buttons off, the field kept; 600 ms later the next task', () => {
    const v = show(step([NUMBER, SECOND]));
    tapKeys('4');
    tap(action('primary'));
    expect(phase(v)).toBe('feedback');
    expect(document.querySelector('.answer .fb-inline')?.textContent).toBe('Верно');
    expect(field().value).toBe('4');
    expect(field().readOnly).toBe(true);
    expect([...document.querySelectorAll<HTMLButtonElement>('.keypad button')].every((b) => b.disabled)).toBe(true);
    expect(action('primary').disabled).toBe(true);
    expect(action('skip').disabled).toBe(true);
    expect(document.querySelector('.time-bar')).not.toBeNull();
    // The pause after a right answer brings the next task by itself (data-auto: the hidden app stops it, M-R21).
    expect(v.root().hasAttribute('data-auto')).toBe(true);
    pass(600);
    expect(phase(v)).toBe('task');
    expect(document.querySelector('.ph-count')?.textContent).toBe('2 из 2');
    expect(field().value).toBe('');
  });

  it('a tap on «Ответить» 650 ms after «Верно» with the field empty: the hint, no answer for the next task', () => {
    const v = show(step([NUMBER, SECOND]));
    tapKeys('4');
    tap(action('primary'));
    pass(650);
    expect(phase(v)).toBe('task');
    tap(action('primary'));
    expect(phase(v)).toBe('task');
    expect(document.querySelector('.sheet-hint')?.textContent).toBe(HINT_TEXT.empty.replace('1 3/4', `1${NBSP}3/4`));
    expect(v.onProgress).toHaveBeenCalledTimes(1);
  });

  it('a tap in the 600 ms after «Верно» does nothing: no answer, no skip, no key', () => {
    const v = show(step([NUMBER, SECOND]));
    tapKeys('4');
    tap(action('primary'));
    pass(300);
    tap(action('primary'));
    tap(action('skip'));
    tap(document.querySelector('[data-key="5"]') as Element);
    expect(v.onProgress).toHaveBeenCalledTimes(1);
    expect(field().value).toBe('4');
  });

  it('a double tap on «Ответить»: one answer, and the second tap does not skip the feedback of a mistake', () => {
    const v = show(step([NUMBER, SECOND]));
    tapKeys('5');
    tap(action('primary'));
    // The second tap of the pair lands where «Ответить» was: on «Дальше».
    pass(150);
    tap(action('primary'));
    expect(v.onProgress).toHaveBeenCalledTimes(1);
    expect(phase(v)).toBe('feedback');
    pass(400);
    tap(action('primary'));
    expect(phase(v)).toBe('task');
    expect(document.querySelector('.ph-count')?.textContent).toBe('2 из 2');
  });

  it('the time of an answer is never above the limit; nothing is taken after the set ended', () => {
    const v = show({ ...step([NUMBER]), items: [item(NUMBER, 10_000)] });
    tapKeys('4');
    const now = performance.now();
    const spy = vi.spyOn(performance, 'now').mockReturnValue(now + 10_500);
    tap(action('primary'));
    spy.mockRestore();
    expect(answersOf(v.onProgress)[0]?.timeMs).toBe(10_000);
    pass(600);
    expect(v.onSubmit).toHaveBeenCalledTimes(1);
    tap(action('primary'));
    tap(action('skip'));
    pass(60_000);
    expect(v.onSubmit).toHaveBeenCalledTimes(1);
    expect(v.onProgress).toHaveBeenCalledTimes(1);
  });

  it('an outer keyboard works as on the laptop: Enter answers the field, Space skips an empty one, a key with Ctrl does nothing', () => {
    const v = show(step([NUMBER, SECOND, task({ id: 't_towards:3', seed: 3 })]));
    pass(1);
    fireEvent.change(field(), { target: { value: '4' } });
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', ctrlKey: true });
    fireEvent.keyDown(window, { key: ' ', code: 'Space', altKey: true });
    expect(v.onProgress).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(live()).toBe('Верно');
    pass(600);
    pass(1);
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(live()).toBe('Пропущено');
    expect(answersOf(v.onProgress, 1)[1]).toMatchObject({ given: null, reason: 'skipped' });
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    pass(1);
    expect(phase(v)).toBe('task');
  });

  it('busy (the answers are being saved): no button works', () => {
    const v = show(step([NUMBER]));
    v.rerender(true);
    expect(action('primary').disabled).toBe(true);
    expect(action('skip').disabled).toBe(true);
    expect(action('pause').disabled).toBe(true);
    expect([...document.querySelectorAll<HTMLButtonElement>('.keypad button')].every((b) => b.disabled)).toBe(true);
  });
});

describe('the set on the phone: a letter, options, the row «0…N» (phone spec §4.7, §4.8, §4.12)', () => {
  it('a letter: the field opens the system keyboard; «Ответ — русская буква. Алфавит без Ё.»; no keypad', () => {
    const v = show(step([LETTERS]));
    expect(field().getAttribute('inputmode')).toBe('text');
    expect(screen.getByText('Ответ — русская буква. Алфавит без Ё.')).toBeTruthy();
    expect(document.querySelector('.keypad')).toBeNull();
    fireEvent.change(field(), { target: { value: 'ж' } });
    tap(action('primary'));
    expect(live()).toBe('Верно');
    expect(answersOf(v.onProgress)[0]?.given).toBe('ж');
  });

  it('a fresh field for each kind of input (review A3 m3): number → letter → letter → number', () => {
    const LETTERS2 = task({ ...LETTERS, id: 'letters:6', seed: 6 });
    show(step([NUMBER, LETTERS, LETTERS2, SECOND]));
    const first = field();
    tapKeys('4');
    tap(action('primary'));
    pass(600);
    // The keypad's field (no system keyboard) is replaced by a field of the system keyboard.
    const letter = field();
    expect(letter).not.toBe(first);
    expect(first.isConnected).toBe(false);
    expect(letter.getAttribute('inputmode')).toBe('text');
    expect(document.activeElement).toBe(letter);
    fireEvent.change(letter, { target: { value: 'Ж' } });
    tap(action('primary'));
    pass(600);
    // Two letters in a row keep the one field (the keyboard stays open).
    expect(field()).toBe(letter);
    expect(field().value).toBe('');
    fireEvent.change(field(), { target: { value: 'Ж' } });
    tap(action('primary'));
    pass(600);
    expect(field()).not.toBe(letter);
    expect(field().getAttribute('inputmode')).toBe('none');
  });

  it('a letter: a space of the system keyboard in the field never skips', () => {
    const v = show(step([LETTERS]));
    pass(1);
    fireEvent.keyDown(field(), { key: ' ', code: 'Space' });
    expect(v.onProgress).not.toHaveBeenCalled();
  });

  it('options: a tap chooses, a second tap takes it back, neither answers; «Ответить» answers; without a choice — the hint', () => {
    const v = show(step([CHOICE, SECOND]));
    expect(document.querySelector('.keypad')).toBeNull();
    expect(document.querySelector('input.field')).toBeNull();
    const options = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.choices li')];
    tap(action('primary'));
    expect(document.querySelector('.sheet-hint')?.textContent).toBe('Выбери вариант.');
    tap(options()[1] as HTMLElement);
    expect(options()[1]?.getAttribute('aria-checked')).toBe('true');
    tap(options()[1] as HTMLElement);
    expect(options()[1]?.getAttribute('aria-checked')).toBe('false');
    tap(options()[1] as HTMLElement);
    expect(v.onProgress).not.toHaveBeenCalled();
    tap(action('primary'));
    expect(live()).toBe('Верно');
    expect(answersOf(v.onProgress)[0]?.given).toBe('#1');
  });

  it('two of five: at most two marked; «Ответить» with two answers «#2+#4»', () => {
    const v = show(step([PICK2]));
    const options = [...document.querySelectorAll<HTMLElement>('.choices li')];
    for (const i of [1, 4, 2]) tap(options[i] as HTMLElement);
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false', 'true']);
    tap(action('primary'));
    expect(answersOf(v.onProgress)[0]?.given).toBe('#2+#4');
  });

  it('«Внимание к деталям»: the row «0…N» (no field, no keypad), a tap chooses, «Ответить» sends the number', () => {
    const pairs = PAIRS.prompt.kind === 'pairs' ? PAIRS.prompt.rows.length : 0;
    const v = show(step([PAIRS, NAMES]));
    expect(document.querySelectorAll('[data-count]')).toHaveLength(pairs + 1);
    expect(document.querySelector('input.field')).toBeNull();
    expect(document.querySelector('.keypad')).toBeNull();
    tap(action('primary'));
    expect(document.querySelector('.sheet-hint')?.textContent).toBe('Выбери вариант.');
    const right = encodeAnswer(PAIRS.answer);
    tap(document.querySelector(`[data-count="${right}"]`) as Element);
    expect(document.querySelector(`[data-count="${right}"]`)?.getAttribute('aria-pressed')).toBe('true');
    expect(v.onProgress).not.toHaveBeenCalled();
    tap(action('primary'));
    expect(live()).toBe('Верно');
    expect(answersOf(v.onProgress)[0]?.given).toBe(right);
    pass(600);
    // The next task starts with nothing chosen; the pairs of names stand one under the other.
    expect(document.querySelectorAll('[data-count][aria-pressed="true"]')).toHaveLength(0);
    expect(document.querySelector('.sheet')?.classList.contains('is-names')).toBe(true);
  });

  it('a wrong count: «Неверно», «Твой ответ» and «Верный ответ», «Дальше»', () => {
    const v = show(step([PAIRS]));
    const wrong = (Number(encodeAnswer(PAIRS.answer)) + 1) % 2;
    tap(document.querySelector(`[data-count="${String(wrong)}"]`) as Element);
    tap(action('primary'));
    expect(live()).toBe('Неверно');
    expect(document.querySelector('.ans .given')?.textContent).toBe(String(wrong));
    expect(action('primary').textContent).toBe('Дальше');
    expect(phase(v)).toBe('feedback');
  });

  it('a wrong answer of «Счёт на бумаге»: the written work under the answers', () => {
    show(step([WRITTEN]));
    tapKeys('1');
    tap(action('primary'));
    expect(screen.getByRole('img', { name: /^Запись в столбик/ })).toBeTruthy();
    expect(document.querySelector('.sheet-side .ask')?.textContent).toBe('В столбик');
  });

  it('e2e mode: data-answer-kind and data-e2e-answer as on the laptop', () => {
    show(step([PAIRS]), 'mobile', true);
    const root = document.querySelector('[data-screen="taskset"]');
    expect(root?.getAttribute('data-answer-kind')).toBe('number');
    expect(root?.getAttribute('data-e2e-answer')).toBe(encodeAnswer(PAIRS.answer));
  });
});

describe('the screen is kept on while a set is on screen (0.5.1): a task may get twice its time', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'TrainerScreen');
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('the app’s window flag: on while the set’s tasks and feedback are on screen, off when the set screen goes; never on the laptop', () => {
    const keepOn = vi.fn();
    Object.defineProperty(window, 'TrainerScreen', { value: { keepOn }, configurable: true });
    const laptop = show(step([NUMBER, SECOND]), null);
    laptop.unmount();
    expect(keepOn).not.toHaveBeenCalled();
    const v = show(step([NUMBER, SECOND]));
    expect(keepOn.mock.calls).toEqual([[true]]);
    // The feedback of a skipped task and the next task: still held, never let go and asked again.
    tap(action('skip'));
    expect(phase(v)).toBe('feedback');
    // Past the guard of a double tap on «Дальше».
    pass(1000);
    tap(action('primary'));
    expect(phase(v)).toBe('task');
    expect(keepOn.mock.calls).toEqual([[true]]);
    // A pause, the result or leaving takes the set screen away: the screen may go off again.
    v.unmount();
    expect(keepOn.mock.calls).toEqual([[true], [false]]);
  });

  it('a browser: the Wake Lock is asked when the set comes and let go when it goes', async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ released: false, release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    const v = show(step([NUMBER]));
    expect(request).toHaveBeenCalledWith('screen');
    await act(async () => {
      await Promise.resolve();
    });
    v.unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('without the phone profile (M-R10)', () => {
  it('no provider: the laptop’s screen of 0.4.0 — the key badges, the line of keys, no «Пауза», no keypad', () => {
    show(step([NUMBER, CHOICE], 3, 8), null);
    expect(document.querySelector('.sess-head h2')?.textContent).toBe('Задачи · задание 3 из 8');
    expect(document.querySelector('[data-action="primary"] kbd')?.textContent).toBe('Enter');
    expect(document.querySelector('.keys-line')).not.toBeNull();
    expect(document.querySelector('[data-action="pause"]')).toBeNull();
    expect(document.querySelector('[data-action="skip"]')).toBeNull();
    expect(document.querySelector('.keypad')).toBeNull();
    expect(field().getAttribute('inputmode')).toBe('text');
  });
});
