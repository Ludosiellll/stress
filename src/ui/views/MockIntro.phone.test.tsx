import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileContext } from '../profile';
import MockIntro from './MockIntro';

/** The start screen of the test on the phone (phone spec §4.12, §4.13; mockup a-mock-intro). */

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function show(phone: boolean) {
  const onStart = vi.fn();
  const onBack = vi.fn();
  const intro = <MockIntro tasks={50} limitMs={900_000} onStart={onStart} onBack={onBack} />;
  render(phone ? <ProfileContext.Provider value="mobile">{intro}</ProfileContext.Provider> : intro);
  act(() => {
    vi.advanceTimersByTime(0);
  });
  return { onStart, onBack };
}

const lines = (): string[] => [...document.querySelectorAll('[data-screen="intro"] li')].map((l) => l.textContent);

describe('MockIntro on the phone (§4.13)', () => {
  it('the title, four lines — the third names «Пропустить» —, «Назад» and «Начать»', () => {
    const s = show(true);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Как на тесте');
    expect(lines()).toEqual([
      '50 заданий · 15 минут · без подсказок по ходу.',
      'Приготовь бумагу и ручку. Калькулятор не нужен.',
      'Отвечай в любом порядке: „Пропустить“ откладывает задание, к нему можно вернуться.',
      'Баллы дают только за верные ответы, за ошибки не снимают.',
    ]);
    const start = document.querySelector('[data-action="primary"]') as HTMLButtonElement;
    const back = document.querySelector('[data-action="secondary"]') as HTMLButtonElement;
    expect(start.textContent).toContain('Начать');
    expect(back.textContent).toBe('Назад');
    fireEvent.click(start);
    fireEvent.click(back);
    expect(s.onStart).toHaveBeenCalledTimes(1);
    expect(s.onBack).toHaveBeenCalledTimes(1);
  });

  it('the system Back (Esc) goes back, as on the laptop', () => {
    const s = show(true);
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    });
    expect(s.onBack).toHaveBeenCalledTimes(1);
  });

  it('without a provider: the laptop’s third line, with the space bar', () => {
    show(false);
    expect(lines()[2]).toBe('Отвечай в любом порядке: Пробел пропускает задание, к нему можно вернуться.');
  });
});
