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

describe('Instruction', () => {
  it('draws the view: the part above, the title with the parts line, the rule, the keys one per line, the badges, the alias', () => {
    render(<Instruction view={VIEW} onStart={vi.fn()} />);
    expect(screen.getByText('Часть 3 из 7')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Реакция с выбором · 7 частей, около 5 минут' })).toBeTruthy();
    expect(screen.getByText('Красный круг — F, зелёный круг — J.')).toBeTruthy();
    const keys = within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem');
    expect(keys.map((li) => li.textContent)).toEqual(['F — красный круг', 'J — зелёный круг']);
    expect(keys.map((li) => li.querySelector('kbd')?.textContent)).toEqual(['F', 'J']);
    const badges = within(screen.getByRole('list', { name: 'Значки' })).getAllByRole('listitem');
    expect(badges.map((li) => li.textContent)).toEqual(['Усиленное', 'Сегодня кнопки: стрелки и цифры']);
    expect(screen.getByText('На отборе это называют: СЗМР.')).toBeTruthy();
    expect(screen.getByText('Esc — пауза')).toBeTruthy();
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

  it('keeps a number with its unit on one line (T-R26, T-R61)', () => {
    const rule = 'Нажми Пробел точно на отметке. Скорость: оборот за 1,5 с.';
    render(<Instruction view={{ ...VIEW, rule }} onStart={vi.fn()} />);
    expect(document.querySelector('.instruction-text')?.textContent).toBe('Нажми Пробел точно на отметке. Скорость: оборот за 1,5\u00a0с.');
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
