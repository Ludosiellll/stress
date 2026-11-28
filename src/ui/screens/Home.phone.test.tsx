import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, item, session } from '../../data/repository.contract';
import type { SessionPlan } from '../../engine/planner';
import { PATTERN_IDS } from '../../engine/types';
import { settleUntil } from '../../testing/domFakes';
import { createFakePlatform } from '../../testing/fakePlatform';
import { ProfileContext } from '../profile';
import { renderWithApp } from '../testUtils';
import Home from './Home';

/** «Сегодня» on the phone (phone spec §4.2; frames a-today, a-today-done): one card, «Счёт и логика» or the test. */

function daysFromNow(n: number, hours = 10): Date {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(hours, 0, 0, 0);
  return d;
}

async function logicDay(repo: MemoryRepository, n: number, ended = true): Promise<void> {
  const id = `s${String(n)}`;
  const startedAt = daysFromNow(-n, 8).toISOString();
  await repo.createSession(session(id, startedAt, { kind: 'logic', endedAt: ended ? daysFromNow(-n, 9).toISOString() : null }));
  const items = Array.from({ length: 20 }, (_, k) => item(`${id}-b-${String(k)}`, `${id}-b`, startedAt, { family: PATTERN_IDS.mental[0], correct: k < 18, answer: 0, given: null }));
  await repo.addBlock(block(`${id}-b`, id, startedAt, { module: 'mental', summaryJson: JSON.stringify({ correct: 18, total: 20 }) }), [], items);
}

async function renderHome(repo: MemoryRepository, profile: 'mobile' | 'desktop' = 'mobile') {
  const onStart = vi.fn<(plan: SessionPlan, other: string | null) => void>();
  renderWithApp(
    <ProfileContext.Provider value={profile}>
      <Home onStart={onStart} onSettings={vi.fn()} />
    </ProfileContext.Provider>,
    createFakePlatform({ repo, profile }),
    repo,
  );
  await settleUntil(() => document.querySelector('[data-screen="home"] [data-part]') !== null, 'Home');
  return onStart;
}

const parts = (): string[] => [...document.querySelectorAll('[data-part]')].map((el) => el.getAttribute('data-part') ?? '');

describe('Home on the phone (phone spec §4.2)', () => {
  it('one card, data-part="logic", without «Счёт на бумаге»; «Начать» starts the phone plan with no other card', async () => {
    const onStart = await renderHome(new MemoryRepository());
    expect(parts()).toEqual(['logic']);
    expect(screen.queryByText('Реакция и внимание')).toBeNull();
    expect(screen.queryByText('Проверка')).toBeNull();
    expect(screen.queryByText('Счёт на бумаге')).toBeNull();
    expect([...document.querySelectorAll('.inside b')].map((b) => b.textContent)).toEqual(['Устный счёт', 'Проценты и дроби', 'Слова', 'Задачи']);
    fireEvent.click(screen.getByRole('button', { name: 'Начать (Enter)' }));
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'logic', profile: 'mobile' });
    expect(onStart.mock.calls[0]?.[1]).toBeNull();
  });

  it('started today: «Продолжить», still one card', async () => {
    const repo = new MemoryRepository();
    await logicDay(repo, 0, false);
    await renderHome(repo);
    expect(parts()).toEqual(['logic']);
    expect(screen.getByRole('button', { name: 'Продолжить (Enter)' })).toBeTruthy();
  });

  it('done: «Сделано · …» with the tick and «На сегодня всё. До завтра.»; no second card though «Реакция и внимание» is not done', async () => {
    const repo = new MemoryRepository();
    await logicDay(repo, 0);
    await renderHome(repo);
    expect(parts()).toEqual(['logic']);
    expect(document.querySelector('[data-part="logic"]')?.getAttribute('data-state')).toBe('done');
    expect(document.querySelector('[data-part="logic"] .done')?.textContent).toMatch(/^Сделано · /);
    expect(screen.getByText('На сегодня всё. До завтра.')).toBeTruthy();
    expect(document.querySelector('[data-action]')).toBeNull();
  });

  it('the day of the test: «Как на тесте» with «Не сегодня — обычная тренировка»', async () => {
    const repo = new MemoryRepository();
    await logicDay(repo, 1);
    await logicDay(repo, 2);
    const onStart = await renderHome(repo);
    expect(parts()).toEqual(['logic']);
    expect(screen.getByRole('heading', { name: 'Как на тесте' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Начать (Enter)' }));
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'mock', profile: 'mobile' });
    expect(onStart.mock.calls[0]?.[1]).toBeNull();
  });

  it('Enter of an outer keyboard starts the one card', async () => {
    const onStart = await renderHome(new MemoryRepository());
    await settleUntil(() => true, 'listening');
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ profile: 'mobile' });
  });

  it('the laptop: both cards, as before', async () => {
    await renderHome(new MemoryRepository(), 'desktop');
    expect(parts()).toEqual(['logic', 'reaction']);
  });
});
