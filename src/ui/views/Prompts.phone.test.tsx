import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProfileContext } from '../profile';
import { PauseMenu } from './Prompts';

/** The pause on the phone (phone spec §4.10; mockup a-pause): «Продолжить» and «Закончить на сегодня» at the bottom. */

describe('the pause on the phone (phone spec §4.10)', () => {
  it('«Пауза», the line of the case, «Сохранённые результаты не пропадут.», «Продолжить» and «Закончить на сегодня»', () => {
    const onResume = vi.fn();
    const onExit = vi.fn();
    render(
      <ProfileContext.Provider value="mobile">
        <PauseMenu text="Решённые задания сохранены. Дальше — новые." restartBlock={false} onResume={onResume} onExit={onExit} />
      </ProfileContext.Provider>,
    );
    expect(screen.getByRole('heading').textContent).toBe('Пауза');
    expect(screen.getByText('Решённые задания сохранены. Дальше — новые.')).toBeTruthy();
    expect(screen.getByText('Сохранённые результаты не пропадут.')).toBeTruthy();
    const primary = document.querySelector('[data-action="primary"]') as HTMLButtonElement;
    const exit = document.querySelector('[data-action="exit"]') as HTMLButtonElement;
    expect(primary.textContent).toBe('Продолжить');
    expect(exit.textContent).toBe('Закончить на сегодня');
    fireEvent.click(primary);
    fireEvent.click(exit);
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('without a provider: the laptop’s labels as before', () => {
    render(<PauseMenu text="" restartBlock={false} onResume={vi.fn()} onExit={vi.fn()} />);
    expect(document.querySelector('[data-action="primary"]')?.textContent).toBe('Продолжить');
    expect(document.querySelector('[data-action="exit"]')?.textContent).toBe('Завершить сессию');
  });
});
