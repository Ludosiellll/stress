import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StepPending from './StepPending';

describe('StepPending', () => {
  it('carries the screen of its step, says what the step holds and leaves the session (spec §8.14)', () => {
    const onExit = vi.fn();
    const { container } = render(<StepPending screen="taskset" title="Проценты и дроби · задание 1 из 10" onExit={onExit} />);
    expect(container.firstElementChild?.getAttribute('data-screen')).toBe('taskset');
    expect(screen.getByRole('heading', { name: 'Проценты и дроби · задание 1 из 10' })).toBeTruthy();
    const exit = screen.getByRole('button', { name: 'Закончить на сегодня' });
    expect(exit.getAttribute('data-action')).toBe('exit');
    expect(document.activeElement).toBe(exit);
    fireEvent.click(exit);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('p')).toHaveLength(1);
  });

  it('shows the lines it is given above the way out', () => {
    render(<StepPending screen="mock-result" title="Как на тесте · 27 ноября · 27 из 50" lines={['Результат не сохранён: в «Результатах» его не будет.']} onExit={vi.fn()} />);
    expect(screen.getByText('Результат не сохранён: в «Результатах» его не будет.')).toBeTruthy();
  });
});
