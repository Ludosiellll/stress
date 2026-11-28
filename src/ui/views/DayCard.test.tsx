import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DayCardModel } from '../homeModel';
import DayCard from './DayCard';

const TRAINING: DayCardModel = {
  part: 'reaction',
  mode: 'training',
  state: 'todo',
  title: 'Реакция и внимание',
  minutesText: 'около 15 минут',
  expanded: true,
  rows: [
    { name: 'Разминка', line: 'простая реакция, 2 минуты' },
    { name: 'Реакция с выбором', line: 'на каждый сигнал своя клавиша' },
  ],
  compactLine: 'Разминка · Реакция с выбором',
  notes: [],
  doneLine: null,
  plan: { kind: 'training', seed: 1, segments: [] },
  postponeLabel: null,
};

const CHECK: DayCardModel = {
  ...TRAINING,
  mode: 'check',
  title: 'Проверка',
  minutesText: '10 упражнений, около 30 минут',
  rows: [],
  compactLine: 'Первый замер: с ним будем сравнивать следующие.',
  notes: ['Первый замер: с ним будем сравнивать следующие.'],
  postponeLabel: 'Не сегодня — обычная тренировка',
};

function renderCard(card: DayCardModel, primary = true) {
  const handlers = { onStart: vi.fn(), onPostpone: vi.fn() };
  const { container } = render(<DayCard card={card} primary={primary} {...handlers} />);
  return { ...handlers, root: container.firstElementChild as HTMLElement };
}

describe('DayCard (spec §8.2; mockup frames 1а, 1б)', () => {
  it('an expanded card: the title, the minutes, a row per exercise, the main button with its Enter badge', () => {
    const { root, onStart } = renderCard(TRAINING);
    expect(root.getAttribute('data-part')).toBe('reaction');
    expect(root.getAttribute('data-state')).toBe('todo');
    const card = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe('Реакция и внимание');
    expect(within(card).getByText('около 15 минут')).toBeTruthy();
    const rows = within(card).getAllByRole('listitem').map((li) => [li.querySelector('b')?.textContent, li.querySelector('span')?.textContent]);
    expect(rows).toEqual([
      ['Разминка', 'простая реакция, 2 минуты'],
      ['Реакция с выбором', 'на каждый сигнал своя клавиша'],
    ]);
    const start = within(card).getByRole('button', { name: 'Начать (Enter)' });
    expect(start.getAttribute('data-action')).toBe('primary');
    expect(start.querySelector('kbd')?.textContent).toBe('Enter');
    expect(start.className).toBe('btn btn-primary');
    fireEvent.click(start);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Не сегодня/ })).toBeNull();
  });

  it('a started card says «Продолжить»', () => {
    renderCard({ ...TRAINING, state: 'started' });
    expect(screen.getByRole('button', { name: 'Продолжить (Enter)' })).toBeTruthy();
    expect(document.querySelector('[data-part]')?.getAttribute('data-state')).toBe('started');
  });

  it('a collapsed card: one line of names and a quiet button, the second action', () => {
    const { onStart } = renderCard({ ...TRAINING, expanded: false }, false);
    const card = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(card.className).toBe('card part is-row');
    expect(within(card).queryAllByRole('listitem')).toEqual([]);
    expect(within(card).getByText('Разминка · Реакция с выбором')).toBeTruthy();
    const start = within(card).getByRole('button', { name: 'Начать' });
    expect(start.getAttribute('data-action')).toBe('secondary');
    expect(start.className).toBe('btn btn-quiet');
    expect(start.querySelector('kbd')).toBeNull();
    fireEvent.click(start);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('«Проверка»: its lines instead of rows, and the link under the card that puts it off', () => {
    const { onPostpone, onStart } = renderCard(CHECK);
    const card = screen.getByRole('region', { name: 'Проверка' });
    expect(within(card).getByText('10 упражнений, около 30 минут')).toBeTruthy();
    expect(within(card).getByRole('list').className).toBe('inside is-plain');
    expect(within(card).getByRole('listitem').textContent).toBe('Первый замер: с ним будем сравнивать следующие.');
    const link = screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' });
    expect(link.className).toBe('link');
    expect(link.hasAttribute('data-action')).toBe(false);
    expect(link.hasAttribute('data-postpone')).toBe(true);
    expect(card.contains(link)).toBe(false);
    fireEvent.click(link);
    expect(onPostpone).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
  });

  it('no link without onPostpone', () => {
    render(<DayCard card={CHECK} primary onStart={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Не сегодня/ })).toBeNull();
  });

  it('a done card: the line of §7.9 with the blue tick, no exercises, no minutes, no button', () => {
    const { root } = renderCard({ ...TRAINING, state: 'done', expanded: false, doneLine: 'Сделано · всё как обычно или лучше' }, false);
    expect(root.getAttribute('data-state')).toBe('done');
    const card = screen.getByRole('region', { name: 'Реакция и внимание' });
    const done = within(card).getByText('Сделано · всё как обычно или лучше');
    expect(done.className).toBe('done');
    expect(done.querySelector('svg.mark.ok')?.getAttribute('aria-hidden')).toBe('true');
    expect(within(card).queryByRole('button')).toBeNull();
    expect(within(card).queryByText('около 15 минут')).toBeNull();
    expect(within(card).queryAllByRole('listitem')).toEqual([]);
  });

  it('Enter on the focused main button presses it once; a held Enter does not repeat it', () => {
    const { onStart } = renderCard(TRAINING);
    const start = screen.getByRole('button', { name: 'Начать (Enter)' });
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    start.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    expect(onStart).not.toHaveBeenCalled();
  });
});
