import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MockIntro from './MockIntro';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function show(tasks = 50, limitMs = 900_000) {
  const onStart = vi.fn();
  const onBack = vi.fn();
  const { container } = render(<MockIntro tasks={tasks} limitMs={limitMs} onStart={onStart} onBack={onBack} />);
  act(() => {
    vi.advanceTimersByTime(0);
  });
  return { onStart, onBack, root: () => container.firstElementChild as HTMLElement };
}
const press = (key: string, target: Window | Element = window): void => {
  act(() => {
    fireEvent.keyDown(target, { key, code: key });
  });
};

describe('MockIntro (spec §8.9)', () => {
  it('data-screen="intro": «Как на тесте», the four lines, «Начать» (Enter) and «Назад»', () => {
    const s = show();
    expect(s.root().dataset.screen).toBe('intro');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Как на тесте');
    expect([...s.root().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '50 заданий · 15 минут · без подсказок по ходу.',
      'Приготовь бумагу и ручку. Калькулятор не нужен.',
      'Отвечай в любом порядке: Пробел пропускает задание, к нему можно вернуться.',
      'Баллы дают только за верные ответы, за ошибки не снимают.',
    ]);
    expect(screen.getByRole('button', { name: 'Начать (Enter)' }).dataset.action).toBe('primary');
    expect(screen.getByRole('button', { name: 'Назад' }).dataset.action).toBe('secondary');
    // No word of a computer check.
    expect(s.root().textContent).not.toMatch(/компьютер|зарядк|наушник/u);
  });

  it('the numbers of the test played: twelve tasks in a minute under the e2e scale', () => {
    const s = show(12, 60_000);
    expect(s.root().querySelector('li')?.textContent).toBe('12 заданий · 1 минута · без подсказок по ходу.');
  });

  it('Enter starts, Esc and «Назад» go back; Enter on «Назад» is the button’s', () => {
    const s = show();
    press('Enter');
    expect(s.onStart).toHaveBeenCalledTimes(1);
    press('Escape');
    expect(s.onBack).toHaveBeenCalledTimes(1);
    const back = screen.getByRole('button', { name: 'Назад' });
    press('Enter', back);
    expect(s.onStart).toHaveBeenCalledTimes(1);
    fireEvent.click(back);
    expect(s.onBack).toHaveBeenCalledTimes(2);
  });
});
