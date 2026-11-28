import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import type { SessionPlan } from '../../engine/planner';
import { LOGIC_EXERCISE_IDS } from '../../engine/types';
import { EXERCISES } from '../../modules/registry';
import { findForbidden } from '../../session/wording/glossary';
import { createFakePlatform } from '../../testing/fakePlatform';
import { ProfileContext } from '../profile';
import { renderWithApp } from '../testUtils';
import Exercises from './Exercises';

/** «Упражнения» on the phone (phone spec §4.3; frame a-exercises). */

async function renderExercises() {
  const repo = new MemoryRepository();
  const onStart = vi.fn<(plan: SessionPlan) => void>();
  renderWithApp(
    <ProfileContext.Provider value="mobile">
      <Exercises onStart={onStart} />
    </ProfileContext.Provider>,
    createFakePlatform({ repo, profile: 'mobile' }),
    repo,
  );
  await screen.findByText('Любое упражнение можно сделать отдельно.');
  return onStart;
}

const cardOf = (id: string): HTMLElement => document.querySelector<HTMLElement>(`[data-exercise="${id}"]`) ?? (() => { throw new Error(id); })();

describe('Exercises on the phone (phone spec §4.3)', () => {
  it('the title of the section, its line, the card «Как на тесте» on top, then the nine of «Счёт и логика» in the order of the catalogue', async () => {
    await renderExercises();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Упражнения');
    const ids = [...document.querySelectorAll('[data-exercise]')].map((el) => el.getAttribute('data-exercise'));
    expect(ids).toEqual(['mock', ...LOGIC_EXERCISE_IDS]);
    expect(screen.getByRole('heading', { name: 'Как на тесте' })).toBeTruthy();
    expect(screen.getByText('50 разных заданий за 15 минут.')).toBeTruthy();
    expect(cardOf('mock').textContent).toBe('Пройти сейчас');
    for (const id of LOGIC_EXERCISE_IDS) {
      expect(cardOf(id).textContent, id).toContain(EXERCISES[id].title);
      expect(cardOf(id).textContent, id).toContain(EXERCISES[id].about);
    }
  });

  it('no group of reaction or memory, no exercise of theirs', async () => {
    await renderExercises();
    expect(screen.queryByText('Реакция и внимание')).toBeNull();
    expect(screen.queryByText('Память')).toBeNull();
    for (const id of ['pzmr', 'szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'gorbov', 'schulte', 'memory']) expect(document.querySelector(`[data-exercise="${id}"]`), id).toBeNull();
  });

  it('«Счёт на бумаге» says that it needs paper; the others do not', async () => {
    await renderExercises();
    expect(cardOf('written').textContent).toContain('Нужны бумага и ручка.');
    for (const id of LOGIC_EXERCISE_IDS.filter((e) => e !== 'written')) expect(cardOf(id).textContent, id).not.toContain('Нужны бумага и ручка.');
  });

  it('a tap on a row or on «Пройти сейчас» starts its plan, marked for the phone', async () => {
    const onStart = await renderExercises();
    fireEvent.click(cardOf('written'));
    fireEvent.click(cardOf('mock'));
    expect(onStart.mock.calls.map((c) => [c[0].kind, c[0].segments[0]?.module, c[0].profile])).toEqual([
      ['free', 'written', 'mobile'],
      ['mock', 'mock', 'mobile'],
    ]);
  });

  it('no word of the glossary on the page', async () => {
    await renderExercises();
    expect(findForbidden(document.body.textContent, { mock: true })).toEqual([]);
  });
});
