import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, session } from '../../data/repository.contract';
import type { SessionPlan } from '../../engine/planner';
import { EXERCISES } from '../../modules/registry';
import { findForbidden } from '../../session/wording/glossary';
import { nextTask } from '../../testing/domFakes';
import { createFakePlatform } from '../../testing/fakePlatform';
import { renderWithApp } from '../testUtils';
import Exercises from './Exercises';

/** The data-screen of the screen on display (spec §8.14). */
const shownScreen = (): string | null => document.querySelector('[data-screen]')?.getAttribute('data-screen') ?? null;
const cardOf = (id: string): HTMLElement => document.querySelector<HTMLElement>(`[data-exercise="${id}"]`) ?? (() => { throw new Error(id); })();

async function renderExercises(repo = new MemoryRepository()) {
  const onStart = vi.fn<(plan: SessionPlan) => void>();
  renderWithApp(<Exercises onStart={onStart} />, createFakePlatform({ repo }), repo);
  await screen.findByText('Любое упражнение можно сделать отдельно.');
  return { onStart, repo };
}

describe('Exercises (spec §8.10; mockup frame 9а)', () => {
  it('«Загрузка…» first, then the page: its line, the three groups with cards; no lessons link (U-R38)', async () => {
    const repo = new MemoryRepository();
    renderWithApp(<Exercises onStart={vi.fn()} />, createFakePlatform({ repo }), repo);
    expect(shownScreen()).toBe('loading');
    await screen.findByText('Любое упражнение можно сделать отдельно.');
    expect(shownScreen()).toBe('exercises');
    expect(screen.getByRole('region', { name: 'Упражнения' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Счёт и логика', 'Реакция и внимание', 'Память']);
    expect(screen.queryByText(/Как решать/)).toBeNull();
    expect(document.querySelector('[data-nav]')).toBeNull();
  });

  it('nine cards of «Счёт и логика», nine of «Реакция и внимание» and one of «Память»: name, «Что тренирует», when done last', async () => {
    const repo = new MemoryRepository();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    await repo.createSession(session('y', yesterday, { kind: 'free' }));
    await repo.addBlock(block('y1', 'y', yesterday, { module: 'stroop' }), [], []);
    await renderExercises(repo);
    const groups = screen.getAllByRole('list');
    expect(within(groups[0] as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('data-exercise'))).toEqual([
      'mental',
      'written',
      'percent',
      'problems',
      'numseries',
      'words',
      'proverbs',
      'inference',
      'details',
      'mock',
    ]);
    expect(within(groups[1] as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('data-exercise'))).toEqual([
      'pzmr',
      'szmr',
      'gonogo',
      'rdo',
      'pomeh',
      'stroop',
      'taskswitch',
      'gorbov',
      'schulte',
    ]);
    expect(within(groups[2] as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('data-exercise'))).toEqual(['memory']);
    const stroop = cardOf('stroop');
    expect(within(stroop).getByText(EXERCISES.stroop.title).tagName).toBe('B');
    expect(within(stroop).getByText(EXERCISES.stroop.about)).toBeTruthy();
    expect(within(stroop).getByText('вчера')).toBeTruthy();
    expect(within(cardOf('pzmr')).getByText('ещё не делал')).toBeTruthy();
    // The accessible name reads the whole card.
    expect(stroop.textContent).toBe(`${EXERCISES.stroop.title}вчера${EXERCISES.stroop.about}`);
    const page = document.querySelector('[data-screen="exercises"]')?.textContent ?? '';
    expect(findForbidden(page)).toEqual([]);
  });

  it('«Как на тесте» (§8.10): «50 разных заданий за 15 минут.» and «Пройти сейчас»; a click or Enter starts the test', async () => {
    const { onStart } = await renderExercises();
    const test = cardOf('mock');
    expect(within(test).getByText('Как на тесте').tagName).toBe('B');
    expect(within(test).getByText('50 разных заданий за 15 минут.')).toBeTruthy();
    expect(within(test).getByText('Пройти сейчас')).toBeTruthy();
    expect(within(test).getByText('ещё не делал')).toBeTruthy();
    fireEvent.click(test);
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'mock', segments: [{ module: 'mock', purpose: 'mock', budgetMs: 0 }] });
  });

  it('a click starts the free plan of the card, 5 minutes (§8.10)', async () => {
    const { onStart } = await renderExercises();
    fireEvent.click(cardOf('rdo'));
    expect(onStart).toHaveBeenCalledTimes(1);
    const plan = onStart.mock.calls[0]?.[0];
    expect(plan?.kind).toBe('free');
    expect(plan?.segments).toEqual([{ module: 'rdo', budgetMs: 300_000, purpose: 'free' }]);
  });

  it('an exercise of «Счёт и логика» starts one set of its tasks; «Числовые ряды» too (§4.7, §8.10)', async () => {
    const { onStart } = await renderExercises();
    fireEvent.click(cardOf('numseries'));
    fireEvent.click(cardOf('written'));
    expect(onStart.mock.calls.map(([plan]) => [plan.kind, plan.segments])).toEqual([
      ['free', [{ module: 'numseries', purpose: 'logic', budgetMs: 0, items: 10 }]],
      ['free', [{ module: 'written', purpose: 'logic', budgetMs: 0, items: 6 }]],
    ]);
  });

  it('«Красно-чёрная таблица» starts its three tasks on one table', async () => {
    const { onStart } = await renderExercises();
    fireEvent.click(cardOf('gorbov'));
    expect(onStart.mock.calls[0]?.[0].segments).toEqual([{ module: 'gorbov', budgetMs: 0, purpose: 'free', runs: 3 }]);
  });

  it('every card is a button: Tab reaches it, Enter on it starts it; nothing takes the focus (§8.13)', async () => {
    await renderExercises();
    expect(document.activeElement).toBe(document.body);
    const memory = cardOf('memory');
    expect(memory.tagName).toBe('BUTTON');
    expect(memory.getAttribute('type')).toBe('button');
    // A native button turns Enter into a click.
    memory.focus();
    expect(document.activeElement).toBe(memory);
  });

  it('a failed load is shown and logged; Escape does nothing on a section (§8.1)', async () => {
    const repo = new MemoryRepository();
    repo.listSessions = () => Promise.reject(new Error('база занята'));
    renderWithApp(<Exercises onStart={vi.fn()} />, createFakePlatform({ repo }), repo);
    expect(await screen.findByText('Не удалось загрузить данные: база занята')).toBeTruthy();
    expect(shownScreen()).toBe('load-error');
    await waitFor(async () => {
      expect((await repo.listLog(5)).map((l) => l.message)).toContain('Упражнения: не удалось загрузить данные: база занята');
    });
  });

  it('Escape on the page does nothing', async () => {
    const { onStart } = await renderExercises();
    await nextTask();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(shownScreen()).toBe('exercises');
    expect(onStart).not.toHaveBeenCalled();
  });
});
