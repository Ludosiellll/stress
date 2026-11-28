import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, session } from '../../data/repository.contract';
import type { SessionPlan } from '../../engine/planner';
import { localDate } from '../format';
import { MODULE_IDS } from '../../engine/types';
import { moduleTitles } from '../../modules/registry';
import { createFakePlatform } from '../../testing/fakePlatform';
import { nextTask } from '../../testing/domFakes';
import { renderWithApp } from '../testUtils';
import Free from './Free';

/** The data-screen of the screen on display (spec §8.14). */
const shownScreen = (): string | null => document.querySelector('[data-screen]')?.getAttribute('data-screen') ?? null;
const attrOf = (name: string, attr: string): string | null => screen.getByRole('button', { name }).getAttribute(attr);

async function renderFree(repo = new MemoryRepository()) {
  const onStart = vi.fn();
  renderWithApp(<Free onStart={onStart} />, createFakePlatform({ repo }), repo);
  await screen.findByRole('button', { name: moduleTitles.rdo });
  return { onStart };
}

describe('Free', () => {
  it('the root is exercises; every module button names its module; no «Назад»: the sections are in the top bar (spec §8.14, §7.13)', async () => {
    const repo = new MemoryRepository();
    renderWithApp(<Free onStart={vi.fn()} />, createFakePlatform({ repo }), repo);
    expect(shownScreen()).toBe('loading');
    await screen.findByRole('button', { name: moduleTitles.rdo });
    expect(shownScreen()).toBe('exercises');
    for (const m of MODULE_IDS) expect(attrOf(moduleTitles[m], 'data-exercise')).toBe(m);
    expect(screen.queryByRole('button', { name: 'Назад' })).toBeNull();
    expect(document.querySelector('[data-nav]')).toBeNull();
  });

  it('lists every module; the focus stays where it was, so Tab goes from the top bar into the list (§8.13)', async () => {
    await renderFree();
    const list = screen.getByRole('list', { name: 'Модули' });
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(MODULE_IDS.map((m) => moduleTitles[m]));
    expect(within(list).getByRole('button', { name: 'Цвет и слово' })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it('starts a 5-minute free plan of the chosen module; the seed changes with the session count', async () => {
    const repo = new MemoryRepository();
    const first = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.rdo }));
    const plan = first.onStart.mock.calls[0]?.[0] as SessionPlan;
    expect(plan.kind).toBe('free');
    expect(plan.segments).toEqual([{ module: 'rdo', budgetMs: 300_000, purpose: 'free' }]);

    cleanup();
    await repo.createSession(session('s1', new Date().toISOString(), { kind: 'free' }));
    const second = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.rdo }));
    await waitFor(() => {
      expect(second.onStart).toHaveBeenCalled();
    });
    expect((second.onStart.mock.calls[0]?.[0] as SessionPlan).seed).not.toBe(plan.seed);
  });

  it('the free plan carries the mark rate of the phase of the day (F15)', async () => {
    // No sessions yet: day 1, «База», a mark after every trial.
    const first = await renderFree();
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.szmr }));
    expect((first.onStart.mock.calls[0]?.[0] as SessionPlan).feedback).toBe('every');

    // The test in 5 days: «Подводка», no marks.
    cleanup();
    const repo = new MemoryRepository();
    await repo.saveSettings({ testDate: localDate(new Date(Date.now() + 5 * 86_400_000)) });
    const taper = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.szmr }));
    expect((taper.onStart.mock.calls[0]?.[0] as SessionPlan).feedback).toBe('none');
  });

  it('the free plan plays the layout of the day, as Home plans it (F9, Р10)', async () => {
    const repo = new MemoryRepository();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    await repo.createSession(session('y', yesterday, { endedAt: yesterday }));
    await repo.addBlock(block('y1', 'y', yesterday, { module: 'pzmr' }), [], []);
    const day2 = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.pzmr }));
    expect((day2.onStart.mock.calls[0]?.[0] as SessionPlan).layout).toBe('pult');

    cleanup();
    await repo.saveSettings({ layout: 'mouse' });
    const mouse = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.pzmr }));
    expect((mouse.onStart.mock.calls[0]?.[0] as SessionPlan).layout).toBe('keyboard');

    cleanup();
    await repo.saveSettings({ layoutRotation: false });
    const off = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.pzmr }));
    expect((off.onStart.mock.calls[0]?.[0] as SessionPlan).layout).toBe('mouse');
  });

  it('a day with only a number-series set is no training day of the card «Реакция и внимание» (§6.6)', async () => {
    const repo = new MemoryRepository();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    await repo.createSession(session('y', yesterday, { kind: 'free', endedAt: yesterday }));
    await repo.addBlock(block('y1', 'y', yesterday, { module: 'numseries' }), [], []);
    const { onStart } = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.gorbov }));
    const plan = onStart.mock.calls[0]?.[0] as SessionPlan;
    expect(plan.layout).toBe('keyboard');
    // The table plays its three tasks on one table, not 5 minutes (§6.3).
    expect(plan.segments).toEqual([{ module: 'gorbov', budgetMs: 0, purpose: 'free', runs: 3 }]);
  });

  it('a diagnostic is no training day: the day after it plays the primary (T-R64)', async () => {
    const repo = new MemoryRepository();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    await repo.createSession(session('d', yesterday, { kind: 'diagnostic', endedAt: yesterday }));
    // With a block of the card's exercises: only the kind of the session keeps it from being a training day.
    await repo.addBlock(block('d1', 'd', yesterday, { module: 'pzmr' }), [], []);
    const first = await renderFree(repo);
    fireEvent.click(screen.getByRole('button', { name: moduleTitles.pzmr }));
    expect((first.onStart.mock.calls[0]?.[0] as SessionPlan).layout).toBe('keyboard');
  });

  it('a failed load is shown and logged; the top bar leads away from it', async () => {
    const repo = new MemoryRepository();
    repo.listSessions = () => Promise.reject(new Error('база занята'));
    renderWithApp(<Free onStart={vi.fn()} />, createFakePlatform({ repo }), repo);
    expect(await screen.findByText('Не удалось загрузить данные: база занята')).toBeTruthy();
    expect(shownScreen()).toBe('load-error');
    expect(screen.queryByRole('button', { name: 'Назад' })).toBeNull();
    await waitFor(async () => {
      expect((await repo.listLog(5)).map((l) => l.message)).toContain('Свободная тренировка: база занята');
    });
  });

  it('Escape does nothing on a section (§8.1)', async () => {
    const { onStart } = await renderFree();
    await nextTask();
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(shownScreen()).toBe('exercises');
    expect(onStart).not.toHaveBeenCalled();
  });
});
