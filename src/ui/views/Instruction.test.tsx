import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InstructionView } from '../../session/instructionView';
import { nextTask } from '../../testing/domFakes';
import Instruction from './Instruction';

/** The rule of a later part of «Реакция с выбором»: its keys mean colours, two badges. */
const VIEW: InstructionView = {
  exercise: 'szmr',
  title: 'Реакция с выбором',
  world: 'device',
  partLabel: 'Часть 3 из 7',
  partsLine: '7 частей, около 5 минут',
  rule: 'Красный круг — F, зелёный круг — J.',
  keys: [
    { key: 'F', meaning: 'красный круг' },
    { key: 'J', meaning: 'зелёный круг' },
  ],
  keysNote: null,
  badges: ['Усиленное', 'Сегодня кнопки: стрелки и цифры'],
  alias: 'На отборе это называют: СЗМР.',
};

/** The first rule of a table: no part label, no parts line, the keys in one phrase, no badges. */
const TABLE: InstructionView = {
  ...VIEW,
  exercise: 'schulte',
  title: 'Поиск чисел',
  partLabel: null,
  partsLine: null,
  rule: 'Нажимай числа по порядку от 1 до 25.',
  keys: [],
  keysNote: 'Мышь',
  badges: [],
  alias: 'На отборе это называют: таблицы Шульте.',
};

/** The rule of a set of «Проценты и дроби» (§8.4): three lines, five keys with their meanings, in the notebook. */
const SET: InstructionView = {
  exercise: 'percent',
  title: 'Проценты и дроби',
  world: 'paper',
  partLabel: null,
  partsLine: '10 заданий',
  rule: 'Реши задание и введи число.\nДробь пиши через косую черту: 2/5. Смешанное число — через пробел: 1 3/4.\nЕсли ответ не делится нацело, пиши дробью: 33 1/3.',
  keys: [
    { key: '0–9', meaning: 'цифры' },
    { key: ',', meaning: 'запятая' },
    { key: '/', meaning: 'дробь' },
    { key: 'Enter', meaning: 'ответить' },
    { key: 'Пробел', meaning: 'пропустить (засчитается как ошибка)' },
  ],
  keysNote: null,
  badges: [],
  alias: 'На отборе это называют: задачи на проценты и дроби.',
};

describe('Instruction', () => {
  it('the rule of a set, in the notebook: its lines kept, the keys a list with their meanings, in the session column (§8.4, §9.5)', () => {
    const { container } = render(<Instruction view={SET} onStart={vi.fn()} />);
    const root = container.firstElementChild;
    expect(root?.classList.contains('is-paper')).toBe(true);
    expect(root?.getAttribute('data-screen')).toBe('instruction');
    expect(screen.getByRole('heading', { name: 'Проценты и дроби · 10 заданий' })).toBeTruthy();
    expect(container.querySelector('.dev-rule')?.textContent).toBe(SET.rule);
    const keys = within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem');
    expect(keys.map((li) => li.textContent)).toEqual(['0–9 — цифры', ', — запятая', '/ — дробь', 'Enter — ответить', 'Пробел — пропустить (засчитается как ошибка)']);
    expect(screen.getByRole('button', { name: 'Начать (Enter)' }).getAttribute('data-action')).toBe('primary');
    // The device keeps its own column.
    const device = render(<Instruction view={VIEW} onStart={vi.fn()} />);
    expect(device.container.firstElementChild?.classList.contains('is-paper')).toBe(false);
  });

  it('draws the view: the part above, the title with the parts line, the rule, the keys one per line, the badges, the alias', () => {
    render(<Instruction view={VIEW} onStart={vi.fn()} />);
    const part = screen.getByText('Часть 3 из 7');
    const heading = screen.getByRole('heading', { name: 'Реакция с выбором · 7 частей, около 5 минут' });
    // «Часть k из n» stands above the line of the exercise (§7.8: the rest screen gives way to the rule).
    expect(part.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Красный круг — F, зелёный круг — J.')).toBeTruthy();
    const keys = within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem');
    expect(keys.map((li) => li.textContent)).toEqual(['F — красный круг', 'J — зелёный круг']);
    expect(keys.map((li) => li.querySelector('kbd')?.textContent)).toEqual(['F', 'J']);
    const badges = within(screen.getByRole('list', { name: 'Значки' })).getAllByRole('listitem');
    expect(badges.map((li) => li.textContent)).toEqual(['Усиленное', 'Сегодня кнопки: стрелки и цифры']);
    expect(screen.getByText('На отборе это называют: СЗМР.')).toBeTruthy();
    const esc = screen.getByText((_, el) => el?.className === 'dev-esc');
    expect(esc.textContent).toBe('Esc — пауза');
    expect(esc.querySelector('kbd')?.textContent).toBe('Esc');
  });

  it('at most two badges, whatever the view holds', () => {
    render(<Instruction view={{ ...VIEW, badges: ['Длинная серия: 70 сигналов подряд, как на отборе. Первые 5 — пробные.', 'Усиленное', 'Разминка'] }} onStart={vi.fn()} />);
    expect(within(screen.getByRole('list', { name: 'Значки' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('a rule longer than 140 characters is set smaller (spec §8.4: 32/43 px, longer 24/34 px)', () => {
    const rule = (n: number): string => 'а'.repeat(n);
    const { unmount } = render(<Instruction view={{ ...VIEW, rule: rule(140) }} onStart={vi.fn()} />);
    expect(document.querySelector('.dev-rule')?.classList.contains('is-long')).toBe(false);
    unmount();
    render(<Instruction view={{ ...VIEW, rule: rule(141) }} onStart={vi.fn()} />);
    expect(document.querySelector('.dev-rule')?.classList.contains('is-long')).toBe(true);
  });

  it('keeps the line breaks of the rule (the rule of a set is one line per sentence, §8.4)', () => {
    const rule = 'Реши задачу и введи число.\nСчитать можно на бумаге.';
    render(<Instruction view={{ ...VIEW, rule }} onStart={vi.fn()} />);
    expect(document.querySelector('.dev-rule')?.textContent).toBe(rule);
  });

  it('without a part label, a parts line, keys or badges: none of them; the line about the keys instead', () => {
    render(<Instruction view={TABLE} onStart={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Поиск чисел' })).toBeTruthy();
    expect(screen.queryByText(/^Часть /)).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByText('Мышь')).toBeTruthy();
  });

  it('keys without a meaning show the key alone', () => {
    render(<Instruction view={{ ...VIEW, keys: [{ key: 'Пробел', meaning: null }] }} onStart={vi.fn()} />);
    expect(within(screen.getByRole('list', { name: 'Клавиши' })).getByRole('listitem').textContent).toBe('Пробел');
  });

  it('carries the e2e hooks: data-screen and data-exercise on the root, data-action on «Начать» (spec §8.14)', () => {
    const { container } = render(<Instruction view={VIEW} onStart={vi.fn()} />);
    expect(container.firstElementChild?.getAttribute('data-screen')).toBe('instruction');
    expect(container.firstElementChild?.getAttribute('data-exercise')).toBe('szmr');
    const start = screen.getByRole('button', { name: 'Начать (Enter)' });
    expect(start.getAttribute('data-action')).toBe('primary');
    expect(start.querySelector('kbd')?.textContent).toBe('Enter');
  });

  it('the main button has the focus', () => {
    render(<Instruction view={VIEW} onStart={vi.fn()} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Начать (Enter)' }));
  });

  it('Enter while another button has the focus does not start (fromControl)', async () => {
    const onStart = vi.fn();
    render(
      <>
        <Instruction view={VIEW} onStart={onStart} />
        <button type="button">Другая</button>
      </>,
    );
    await nextTask();
    const other = screen.getByRole('button', { name: 'Другая' });
    other.focus();
    fireEvent.keyDown(other, { key: 'Enter', code: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('keeps a number with its unit on one line (T-R26, T-R61)', () => {
    const rule = 'Нажми Пробел точно на отметке. Скорость: оборот за 1,5 с.';
    render(<Instruction view={{ ...VIEW, rule }} onStart={vi.fn()} />);
    expect(document.querySelector('.dev-rule')?.textContent).toBe('Нажми Пробел точно на отметке. Скорость: оборот за 1,5\u00a0с.');
  });

  it('the button starts too; a held Enter on it does not press it again', () => {
    const onStart = vi.fn();
    render(<Instruction view={VIEW} onStart={onStart} />);
    const start = screen.getByRole('button', { name: 'Начать (Enter)' });
    fireEvent.click(start);
    expect(onStart).toHaveBeenCalledTimes(1);
    // The browser presses a focused button on Enter unless its keydown is cancelled: a repeat is.
    expect(fireEvent.keyDown(start, { key: 'Enter', code: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(start, { key: 'Enter', code: 'Enter' })).toBe(true);
  });

  it('starts on Enter once; repeats, the key that opened the screen and Enter on a control do not count', async () => {
    const onStart = vi.fn();
    render(<Instruction view={VIEW} onStart={onStart} />);
    // Still the key event that brought this screen up.
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
    await nextTask();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', repeat: true });
    fireEvent.keyDown(window, { key: 'Space', code: 'Space' });
    // The focused button handles its own Enter (a click), not the window.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Начать (Enter)' }), { key: 'Enter', code: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter', code: 'NumpadEnter' });
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});
