import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateTask } from '../../modules/tasks/select';
import type { TaskItem } from '../../modules/tasks/types';
import { bankTask } from '../../modules/verbal/build';
import { setActiveBanks } from '../../modules/verbal/source';
import { flagKey } from '../../session/taskSet';
import { findForbidden } from '../../session/wording/glossary';
import { mistakeView, type MistakeView } from '../../session/wording/result';
import { nextTask } from '../../testing/domFakes';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import Mistakes, { type MistakesProps } from './Mistakes';

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterEach(() => {
  setActiveBanks(null);
});

/** A typed task with a unit and three steps, the last «Ответ: …» (spec §8.8, mockup frame 5б). */
const PRICE: TaskItem = {
  id: 'p_x:5',
  exercise: 'percent',
  pattern: 'm_mul',
  seed: 5,
  targetD: 1010,
  difficulty: 1020,
  prompt: { kind: 'text', text: 'Цену 800 руб. снизили на 20 %, потом новую цену подняли на 20 %. Сколько стоит товар теперь?', lines: [] },
  answer: { kind: 'number', value: { n: 768, d: 1 }, forms: ['integer', 'decimal', 'fraction', 'mixed'], reduced: false, display: 'integer', places: null, unitLabel: 'руб.' },
  solution: ['После скидки: 800 × 0,8 = 640.', 'После наценки: 640 × 1,2 = 768.', 'Ответ: 768 руб.'],
  column: null,
  baseLimitMs: 60_000,
  params: {},
};

/** The mistakes as the result of a set gives them: through mistakeView, the price, a bank task, a long multiplication. */
function views(): MistakeView[] {
  const words = bankTask('v_antonym', 3, 3);
  const column = generateTask('w_mul', 1, 1360);
  return [
    mistakeView({ number: 4, task: PRICE, given: '800', reason: 'wrong' }),
    // A wrong option: «#k» names the option k of the record (from 1), the right one is answer.key + 1.
    mistakeView({ number: 6, task: words, given: words.answer.kind === 'choice' && words.answer.key === 0 ? '#2' : '#1', reason: 'wrong' }),
    mistakeView({ number: 9, task: column, given: null, reason: 'timeout' }),
  ];
}

function draw(over: Partial<MistakesProps> = {}): MistakesProps & ReturnType<typeof render> {
  const props: MistakesProps = { title: 'Проценты и дроби', items: views(), flagged: new Set(), onFlag: vi.fn(), backLabel: 'Назад', onBack: vi.fn(), ...over };
  return { ...props, ...render(<Mistakes {...props} />) };
}

const mistakes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.err')];

describe('Mistakes (spec §8.8, §3.9; mockup frame 5б)', () => {
  it('the screen mistakes: the name of the exercise, then «Ошибки (N)»; the heading has the focus', () => {
    const { container } = draw();
    const root = container.querySelector('[data-screen="mistakes"]');
    expect(root).not.toBeNull();
    expect(root?.querySelector('.who')?.textContent).toBe('Проценты и дроби');
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Ошибки (3)');
    expect(document.activeElement).toBe(heading);
  });

  it('each mistake in order: the cross and «Задание {i}», the task as it looked, the two answers and the link', () => {
    draw();
    const [price, words, column] = mistakes();
    if (price === undefined || words === undefined || column === undefined) throw new Error('three mistakes');
    expect(mistakes().map((m) => within(m).getByRole('heading', { level: 2 }).textContent)).toEqual(['Задание 4', 'Задание 6', 'Задание 9']);
    for (const m of mistakes()) expect(m.querySelector('svg.mark.no')).not.toBeNull();
    expect(price.querySelector('.task-s')?.textContent).toBe('Цену 800 руб. снизили на 20 %, потом новую цену подняли на 20 %. Сколько стоит товар теперь?');
    const answers = price.querySelector('.err-ans');
    expect(answers?.querySelector('.given')?.textContent).toBe('800');
    expect(answers?.querySelector('.fix')?.textContent).toBe('768 руб.');
    expect([...(answers?.querySelectorAll(':scope > span') ?? [])].map((s) => s.textContent)).toEqual(['Твой ответ: 800', 'Верный ответ: 768 руб.']);
    expect(within(price).getByRole('button', { name: 'Задание с ошибкой?' })).toBeTruthy();
  });

  it('the given answer is struck out; no answer reads «—» and is not struck out (U-R36 a)', () => {
    draw();
    const [price, , column] = mistakes();
    expect(price?.querySelector('.given')?.className).toBe('given num');
    expect(column?.querySelector('.given')?.textContent).toBe('—');
    expect(column?.querySelector('.given')?.className).toContain('is-none');
  });

  it('options: the list as it was shown, without keys to press; «Твой ответ» is the text of the chosen option', () => {
    const [, wordsView] = views();
    draw();
    const words = mistakes()[1];
    if (words === undefined || wordsView === undefined || wordsView.prompt.kind !== 'choice') throw new Error('a choice');
    expect([...words.querySelectorAll('.task-s .choices .opt')].map((o) => o.textContent)).toEqual(wordsView.prompt.options);
    expect(words.querySelector('.given')?.textContent).toBe(wordsView.given);
    expect(wordsView.prompt.options).toContain(wordsView.given);
    expect(words.querySelector('.fix')?.textContent).toBe(wordsView.right);
    // The keys 1…5 choose nothing here.
    fireEvent.keyDown(window, { key: '1', code: 'Digit1' });
    expect(words.querySelector('.is-chosen')).toBeNull();
  });

  it('the steps of the solution without «Ответ: …», numbered; the written work after them', () => {
    draw();
    const [price, , column] = mistakes();
    expect([...(price?.querySelectorAll('.steps li') ?? [])].map((li) => li.textContent)).toEqual(['После скидки: 800 × 0,8 = 640.', 'После наценки: 640 × 1,2 = 768.']);
    expect(price?.querySelector('[role="img"]')).toBeNull();
    const work = within(column as HTMLElement).getByRole('img', { name: 'Запись в столбик: умножение' });
    const steps = column?.querySelector('.steps');
    expect(steps).not.toBeNull();
    expect((steps as Node).compareDocumentPosition(work) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the main button is backLabel with Enter, after every link; it goes back', () => {
    const { onBack } = draw({ backLabel: 'На главную' });
    const back = screen.getByRole('button', { name: 'На главную (Enter)' });
    expect(back.getAttribute('data-action')).toBe('primary');
    expect(back.textContent).toBe('На главную Enter');
    const links = screen.getAllByRole('button', { name: 'Задание с ошибкой?' });
    expect(links).toHaveLength(3);
    for (const link of links) expect(link.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('Enter and Esc go back, once each; not the key that opened the screen, not a repeat', async () => {
    const { onBack } = draw();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onBack).not.toHaveBeenCalled();
    await nextTask();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', repeat: true });
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('after «Как на тесте»: Enter goes home (the main button), Esc back to the result (§8.8)', async () => {
    const onEscape = vi.fn();
    const { onBack } = draw({ backLabel: 'На главную', onEscape });
    await nextTask();
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect([onEscape.mock.calls.length, (onBack as ReturnType<typeof vi.fn>).mock.calls.length]).toEqual([1, 0]);
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect([onEscape.mock.calls.length, (onBack as ReturnType<typeof vi.fn>).mock.calls.length]).toEqual([1, 1]);
  });

  it('the link takes Tab and Enter: Enter on it flags the task and does not close the screen (U-R41)', async () => {
    const items = views();
    const { onFlag, onBack } = draw({ items });
    await nextTask();
    const link = screen.getAllByRole('button', { name: 'Задание с ошибкой?' })[1] as HTMLButtonElement;
    expect(link.tabIndex).toBe(0);
    link.focus();
    // Enter on a focused button: its keydown reaches the window first, then the browser clicks it.
    fireEvent.keyDown(link, { key: 'Enter', code: 'Enter' });
    fireEvent.click(link);
    expect(onBack).not.toHaveBeenCalled();
    expect(onFlag).toHaveBeenCalledTimes(1);
    expect(onFlag).toHaveBeenCalledWith(items[1]?.flagRef);
  });

  it('a flagged task: «Отмечено. Это задание больше не появится.» instead of the link; the focus stays there, not on the button', async () => {
    const items = views();
    const props = draw({ items });
    const link = screen.getAllByRole('button', { name: 'Задание с ошибкой?' })[0] as HTMLButtonElement;
    link.focus();
    fireEvent.click(link);
    const flagged = new Set([flagKey(items[0]?.flagRef ?? { pattern: 'm_mul', seed: 0 })]);
    act(() => {
      props.rerender(<Mistakes {...props} flagged={flagged} />);
    });
    const first = mistakes()[0] as HTMLElement;
    expect(within(first).queryByRole('button', { name: 'Задание с ошибкой?' })).toBeNull();
    const line = within(first).getByText('Отмечено. Это задание больше не появится.');
    expect(document.activeElement).toBe(line);
    expect(screen.getAllByRole('button', { name: 'Задание с ошибкой?' })).toHaveLength(2);
    // Enter there (not a control) goes back, as anywhere on the screen.
    await nextTask();
    fireEvent.keyDown(line, { key: 'Enter', code: 'Enter' });
    expect(props.onBack).toHaveBeenCalledTimes(1);
  });

  it('a task flagged before the screen opened shows the line at once and takes no focus', () => {
    const items = views();
    draw({ items, flagged: new Set([flagKey(items[2]?.flagRef ?? { pattern: 'm_mul', seed: 0 })]) });
    expect(within(mistakes()[2] as HTMLElement).getByText('Отмечено. Это задание больше не появится.')).toBeTruthy();
    expect(document.activeElement?.tagName).toBe('H1');
  });

  it('no word of the glossary on the screen (§12.4)', () => {
    const { container } = draw();
    expect(findForbidden(container.textContent)).toEqual([]);
  });
});
