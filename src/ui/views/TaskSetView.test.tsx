import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NBSP } from '../../engine/text';
import { HINT_TEXT } from '../../modules/tasks/answer';
import { generateTask } from '../../modules/tasks/select';
import type { AnswerSpec, TaskItem } from '../../modules/tasks/types';
import type { SetItem, StepOf, TaskAnswer } from '../../session/steps';
import TaskSetView from './TaskSetView';

const nb = (s: string): string => s.replaceAll('~', NBSP);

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
/** Shown order: груша, огурец, абрикос, слива, персик — «огурец» (original 0) is key 2. */
const CHOICE = task({
  id: 'v_odd:3',
  exercise: 'words',
  pattern: 'v_odd',
  seed: 3,
  prompt: { kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['груша', 'огурец', 'абрикос', 'слива', 'персик'], order: [2, 0, 1, 4, 3] },
  answer: { kind: 'choice', key: 0, options: 5 },
  solution: ['Груша, слива, персик и абрикос — фрукты, а огурец — овощ.'],
});
/** Keys 2 and 5 of the shown order are the originals 1 and 3. */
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
const WRITTEN = generateTask('w_div', 1, 1100);

const item = (t: TaskItem, timeLimitMs = 60_000): SetItem => ({ task: t, timeLimitMs, review: null });

function step(tasks: TaskItem[], from = 1, of = tasks.length): StepOf<'task_set'> {
  return { kind: 'task_set', exercise: 'problems', items: tasks.map((t) => item(t)), from, of };
}

interface Rendered {
  onSubmit: ReturnType<typeof vi.fn>;
  onProgress: ReturnType<typeof vi.fn>;
  root: () => HTMLElement;
  rerender: (busy: boolean) => void;
}

function show(s: StepOf<'task_set'>, exposeAnswer = false): Rendered {
  const onSubmit = vi.fn();
  const onProgress = vi.fn();
  const view = (busy: boolean) => <TaskSetView step={s} exposeAnswer={exposeAnswer} busy={busy} onProgress={onProgress} onSubmit={onSubmit} />;
  const { container, rerender } = render(view(false));
  return {
    onSubmit,
    onProgress,
    root: () => container.firstElementChild as HTMLElement,
    rerender: (busy) => {
      rerender(view(busy));
    },
  };
}

/** Lets time pass on the fake clock (useKeyDown attaches its listener after a zero timeout). */
const pass = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const timeLeft = (): string => document.querySelector('.time-left')?.textContent ?? '';
const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Ответ' });
function typeAndEnter(value: string): void {
  fireEvent.change(field(), { target: { value } });
  fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
}
const key = (k: string, code = k === ' ' ? 'Space' : k === 'Enter' ? 'Enter' : `Digit${k}`): void => {
  fireEvent.keyDown(window, { key: k, code });
};
const live = (): string => document.querySelector('[aria-live="polite"].fb-live')?.textContent ?? '';
const answersOf = (fn: ReturnType<typeof vi.fn>, call = 0): TaskAnswer[] => (fn.mock.calls[call]?.[1] ?? fn.mock.calls[call]?.[0]) as TaskAnswer[];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('TaskSetView: the task (spec §8.6)', () => {
  it('«{exercise} · задание {i} из {n}», the time left, the sheet; the root carries data-screen and data-phase', () => {
    const v = show(step([NUMBER], 3, 8));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Задачи · задание 3 из 8');
    expect(timeLeft()).toBe(nb('Осталось: 60~с'));
    expect([v.root().dataset.screen, v.root().dataset.phase]).toEqual(['taskset', 'task']);
    expect(v.root().querySelector('.sheet .task')?.textContent).toContain('Через сколько часов');
    expect(document.activeElement).toBe(field());
    expect(v.root().dataset.answerKind).toBeUndefined();
    expect(v.root().dataset.e2eAnswer).toBeUndefined();
  });

  it('the time runs down on the clock, and a lost window focus does not stop the task', () => {
    show(step([NUMBER]));
    pass(10_100);
    expect(timeLeft()).toBe(nb('Осталось: 50~с'));
    act(() => {
      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    pass(10_000);
    expect(timeLeft()).toBe(nb('Осталось: 40~с'));
    expect(document.querySelector('[data-phase="task"]')).not.toBeNull();
  });

  it('an entry that does not read: the hint of §2.4.2 under the field, the task stays and its time goes on', () => {
    const v = show(step([task({ answer: { ...HOURS, forms: ['integer'] } })]));
    typeAndEnter('4,,5');
    expect(v.root().querySelector('.sheet-hint')?.textContent).toBe(nb(HINT_TEXT.syntax.replace('1 3/4', '1~3/4')));
    expect(v.root().dataset.phase).toBe('task');
    expect(v.onProgress).not.toHaveBeenCalled();
    pass(5_000);
    expect(timeLeft()).toBe(nb('Осталось: 55~с'));
    typeAndEnter('1 7/4');
    expect(v.root().querySelector('.sheet-hint')?.textContent).toBe(nb('Дробная часть должна быть меньше единицы: 1~3/4, а не 1~7/4.'));
    expect(v.root().dataset.phase).toBe('task');
  });

  it('a letter series: the letter hint under the series', () => {
    show(step([LETTERS]));
    expect(screen.getByText('Ответ — буква. Алфавит без Ё. Язык клавиатуры переключать не нужно.')).toBeTruthy();
  });

  it('e2e mode: data-answer-kind and data-e2e-answer — the number as encodeAnswer, options as the keys shown', () => {
    expect([show(step([NUMBER]), true).root().dataset.answerKind, document.querySelector('[data-screen]')?.getAttribute('data-e2e-answer')]).toEqual(['number', '4']);
  });

  it.each([
    [CHOICE, 'choice', '2'],
    [PICK2, 'pick2', '2,5'],
    [LETTERS, 'letter', 'Ж'],
  ])('e2e mode for %#: kind and answer', (t, kind, answer) => {
    const v = show(step([t]), true);
    expect([v.root().dataset.answerKind, v.root().dataset.e2eAnswer]).toEqual([kind, answer]);
  });
});

describe('TaskSetView: the feedback (spec §4.5, §8.6)', () => {
  it('right: «Верно» with the tick, read out politely; 600 ms later the next task without a key', () => {
    const v = show(step([NUMBER, SECOND]));
    pass(2_000);
    typeAndEnter('4');
    expect(v.root().dataset.phase).toBe('feedback');
    expect(live()).toBe('Верно');
    expect(v.root().querySelector('.fb-title svg.mark.ok')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Дальше (Enter)' })).toBeNull();
    expect(answersOf(v.onProgress)).toEqual([{ itemId: 't_towards:1', given: '4', timeMs: 2_000 }]);
    expect(v.onProgress.mock.calls[0]?.[0]).toBe(0.5);
    pass(599);
    expect(v.root().dataset.phase).toBe('feedback');
    pass(1);
    expect(v.root().dataset.phase).toBe('task');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Задачи · задание 2 из 2');
    expect(field().value).toBe('');
    expect(timeLeft()).toBe(nb('Осталось: 60~с'));
  });

  it('wrong: «Неверно», the answer struck out, the right one with its unit, the steps without the last line; Enter goes on', () => {
    const v = show(step([NUMBER, SECOND]));
    typeAndEnter('7.5');
    expect(live()).toBe('Неверно');
    expect(v.root().querySelector('.fb-title svg.mark.no')).not.toBeNull();
    const lines = [...v.root().querySelectorAll('.ans')].map((a) => [a.querySelector('.ask')?.textContent, a.querySelector('.given, .fix')?.className, a.querySelector('.given, .fix')?.textContent]);
    expect(lines).toEqual([
      ['Твой ответ', 'given', '7,5'],
      ['Верный ответ', 'fix', nb('4~ч')],
    ]);
    expect([...v.root().querySelectorAll('.steps li')].map((li) => li.textContent)).toEqual([nb('Скорости складываем: 64 + 56 = 120~км/ч.'), 'Делим расстояние на общую скорость: 480 : 120 = 4.']);
    const next = screen.getByRole('button', { name: 'Дальше (Enter)' });
    expect(next.getAttribute('data-action')).toBe('primary');
    expect(document.activeElement).toBe(next);
    pass(5_000);
    expect(v.root().dataset.phase).toBe('feedback');
    pass(1);
    key('Enter');
    expect(v.root().dataset.phase).toBe('task');
    expect(answersOf(v.onProgress)).toEqual([{ itemId: 't_towards:1', given: '7.5', timeMs: 0 }]);
  });

  it('a wrong answer of «Счёт на бумаге»: the written work as one labelled figure beside the task', () => {
    expect(WRITTEN.column).not.toBeNull();
    const v = show(step([WRITTEN]));
    typeAndEnter('1');
    const side = v.root().querySelector('.sheet-side');
    expect(side?.querySelector('.ask')?.textContent).toBe('В столбик');
    expect(screen.getByRole('img', { name: 'Запись в столбик: деление' })).toBeTruthy();
    expect(v.root().querySelector('.sheet')?.className).toContain('has-side');
  });

  it('Space skips: «Пропущено» and the solution; the answer is null and marked skipped', () => {
    const v = show(step([NUMBER, SECOND]));
    pass(1);
    pass(1_000);
    key(' ');
    expect(live()).toBe('Пропущено');
    expect(v.root().querySelectorAll('.ans')).toHaveLength(2);
    expect(v.root().querySelector('.ans .given')?.textContent).toBe('—');
    expect(answersOf(v.onProgress)).toEqual([{ itemId: 't_towards:1', given: null, timeMs: 1_001, reason: 'skipped' }]);
    expect(v.root().querySelectorAll('.steps li')).toHaveLength(2);
  });

  it('Space inside a typed number is a space («1 3/4»); only an empty field skips', () => {
    const v = show(step([NUMBER]));
    pass(1);
    fireEvent.change(field(), { target: { value: '1' } });
    const typed = fireEvent.keyDown(field(), { key: ' ', code: 'Space' });
    expect(typed).toBe(true);
    expect(v.root().dataset.phase).toBe('task');
    fireEvent.change(field(), { target: { value: '' } });
    expect(fireEvent.keyDown(field(), { key: ' ', code: 'Space' })).toBe(false);
    expect(v.root().dataset.phase).toBe('feedback');
  });

  it('a key with Ctrl, Alt or Meta does nothing: no skip, no answer, no choice', () => {
    const v = show(step([CHOICE, NUMBER]));
    pass(1);
    for (const mod of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      expect(fireEvent.keyDown(window, { key: ' ', code: 'Space', ...mod })).toBe(true);
      fireEvent.keyDown(window, { key: '2', code: 'Digit2', ...mod });
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', ...mod });
    }
    expect(v.root().dataset.phase).toBe('task');
    expect(v.root().querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
    expect(v.root().querySelector('.sheet-hint')?.textContent).toBe('');
    expect(v.onProgress).not.toHaveBeenCalled();
    // Plain keys still work.
    key('2');
    key('Enter');
    expect(v.root().dataset.phase).toBe('feedback');
  });

  it('on the feedback, Enter with a modifier does not go on', () => {
    const v = show(step([NUMBER, SECOND]));
    typeAndEnter('7');
    pass(1);
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', altKey: true });
    expect(v.root().dataset.phase).toBe('feedback');
    key('Enter');
    expect(v.root().dataset.phase).toBe('task');
  });

  it('the time runs out: «Время вышло», no line «Твой ответ», the right answer and the steps', () => {
    const v = show(step([NUMBER, SECOND]));
    fireEvent.change(field(), { target: { value: '3' } });
    pass(60_000);
    expect(live()).toBe('Время вышло');
    const asks = [...v.root().querySelectorAll('.ans .ask')].map((a) => a.textContent);
    expect(asks).toEqual(['Верный ответ']);
    expect(answersOf(v.onProgress)).toEqual([{ itemId: 't_towards:1', given: null, timeMs: 60_000, reason: 'timeout' }]);
    // The clock stops on the feedback: no second timeout, the task waits for Enter.
    pass(120_000);
    expect(v.onProgress).toHaveBeenCalledTimes(1);
  });

  it('the time of an answer is never above the limit: a timeout reports the limit, a late answer is capped (U-R44)', () => {
    const v = show({ ...step([NUMBER, SECOND]), items: [item(NUMBER, 10_000), item(SECOND, 10_000)] });
    pass(10_000);
    expect(answersOf(v.onProgress)[0]?.timeMs).toBe(10_000);
    key('Enter');
    // The clock runs past the limit before the timer fires (a busy machine): the answer still reports the limit.
    const now = performance.now();
    const spy = vi.spyOn(performance, 'now').mockReturnValue(now + 10_500);
    typeAndEnter('4');
    spy.mockRestore();
    expect(answersOf(v.onProgress, 1)[1]?.timeMs).toBe(10_000);
  });

  it('after the last task the answers go to onSubmit, once; a busy screen takes no keys', () => {
    const v = show(step([NUMBER, SECOND]));
    typeAndEnter('4');
    pass(600);
    pass(1);
    typeAndEnter('5');
    expect(v.onSubmit).not.toHaveBeenCalled();
    key('Enter');
    expect(v.onSubmit).toHaveBeenCalledTimes(1);
    expect(answersOf(v.onSubmit).map((a) => [a.itemId, a.given])).toEqual([
      ['t_towards:1', '4'],
      ['t_towards:2', '5'],
    ]);
    expect(v.onProgress.mock.calls.map((c: unknown[]) => c[0] as number)).toEqual([0.5, 1]);
    v.rerender(true);
    key('Enter');
    expect(v.onSubmit).toHaveBeenCalledTimes(1);
  });

  it('a right last task: onSubmit 600 ms after «Верно»', () => {
    const v = show(step([NUMBER]));
    typeAndEnter('4');
    pass(600);
    expect(v.onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('TaskSetView: options (spec §8.6, §8.13)', () => {
  it('keys choose, Enter answers; the choice goes to checkAnswer and into the answer as encodeChoice («#1»)', () => {
    const v = show(step([CHOICE, NUMBER]));
    pass(1);
    key('Enter');
    expect(v.root().querySelector('.sheet-hint')?.textContent).toBe('Выбери вариант.');
    expect(v.root().dataset.phase).toBe('task');
    key('2');
    key('Enter');
    expect(live()).toBe('Верно');
    expect(answersOf(v.onProgress)).toEqual([{ itemId: 'v_odd:3', given: '#1', timeMs: 1 }]);
  });

  it('a wrong choice: the right option ticked, the chosen one crossed; the explanation of the bank under the sheet', () => {
    const v = show(step([CHOICE, NUMBER]));
    pass(1);
    key('4');
    key('Enter');
    expect(live()).toBe('Неверно');
    expect([...v.root().querySelectorAll('.choices li')].map((li) => li.getAttribute('data-mark'))).toEqual([null, 'ok', null, 'no', null]);
    expect(answersOf(v.onProgress)[0]?.given).toBe('#5');
    expect(v.root().querySelector('.steps li')?.textContent).toBe('Груша, слива, персик и абрикос — фрукты, а огурец — овощ.');
    // The marks say it: no lines «Твой ответ», «Верный ответ» for options.
    expect(v.root().querySelectorAll('.ans')).toHaveLength(0);
  });

  it('two of five: Enter with one marked asks for two; two marked answer as «#2+#4»', () => {
    const v = show(step([PICK2, NUMBER]));
    pass(1);
    key('2');
    key('Enter');
    expect(v.root().querySelector('.sheet-hint')?.textContent).toBe('Отметь две фразы.');
    key('5');
    key('Enter');
    expect(live()).toBe('Верно');
    expect(answersOf(v.onProgress)[0]?.given).toBe('#2+#4');
  });

  it('a click on an option chooses it; «Ответить» answers as Enter does', () => {
    const v = show(step([CHOICE, NUMBER]));
    fireEvent.click(screen.getByText('огурец'));
    fireEvent.click(screen.getByRole('button', { name: 'Ответить (Enter)' }));
    expect(live()).toBe('Верно');
    expect(v.root().dataset.phase).toBe('feedback');
  });

  it('«Ответить» takes the field of a typed answer too', () => {
    show(step([NUMBER, SECOND]));
    fireEvent.change(field(), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ответить (Enter)' }));
    expect(live()).toBe('Верно');
  });
});
