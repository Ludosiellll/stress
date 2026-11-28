import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, session } from '../../data/repository.contract';
import { EMPTY_RESULTS } from '../../engine/diagnostic';
import type { SessionPlan } from '../../engine/planner';
import { findForbidden } from '../../session/wording/glossary';
import { settleUntil } from '../../testing/domFakes';
import { createFakePlatform } from '../../testing/fakePlatform';
import type { ResultsExerciseId } from '../resultsModel';
import { renderWithApp } from '../testUtils';
import Results from './Results';
import ResultsExercise from './ResultsExercise';

const NB = ' ';
const DAY_MS = 86_400_000;
const shownScreen = (): string | null => document.querySelector('[data-screen]')?.getAttribute('data-screen') ?? null;
/** The element whose own text is exactly `text`, no-break spaces kept (getByText would normalise them). */
const exact = (text: string | RegExp) => (_: string, el: Element | null): boolean =>
  el !== null && el.children.length === 0 && (typeof text === 'string' ? el.textContent === text : text.test(el.textContent));
const ago = (days: number): string => new Date(Date.now() - days * DAY_MS).toISOString();

/** «Простая реакция» played on the given days (free sessions), at `ms`. */
async function played(repo: MemoryRepository, days: readonly number[], ms = 240): Promise<void> {
  for (const [i, d] of days.entries()) {
    const id = `s${String(i)}`;
    await repo.createSession(session(id, ago(d), { kind: 'free' }));
    await repo.addBlock(
      block(`b${String(i)}`, id, ago(d), {
        module: 'pzmr',
        flags: [],
        paramsJson: JSON.stringify({ windowMs: 500, band: 1, bandLabel: 'полоса 1' }),
        summaryJson: JSON.stringify({ n: 20, medianRt: ms, meanRt: ms + 10, counts: { hit: 20 } }),
      }),
      [],
      [],
    );
  }
}

async function renderResults(repo = new MemoryRepository(), focus?: ResultsExerciseId) {
  const onOpen = vi.fn<(e: ResultsExerciseId) => void>();
  renderWithApp(<Results onOpen={onOpen} {...(focus === undefined ? {} : { focus })} />, createFakePlatform({ repo }), repo);
  await settleUntil(() => shownScreen() === 'results', 'Results');
  return { repo, onOpen };
}

describe('Results (spec §7.11; mockup frame 8)', () => {
  it('sections 3–5 and the folded «Подробнее»; the words pass the glossary lint', async () => {
    const repo = new MemoryRepository();
    await played(repo, [3, 1]);
    await repo.createSession(session('c1', ago(10), { kind: 'diagnostic' }));
    await repo.addDiagnostic({ id: 'd1', sessionId: 'c1', number: 1, at: ago(10), resultsJson: JSON.stringify({ ...EMPTY_RESULTS, memorySpan: 7 }) });
    await renderResults(repo);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Реакция и внимание', 'Память', 'Проверки']);
    const reaction = screen.getByRole('region', { name: 'Реакция и внимание' });
    const rows = within(reaction).getAllByRole('button');
    expect(rows).toHaveLength(9);
    expect(rows.map((r) => r.getAttribute('data-exercise'))).toEqual(['pzmr', 'szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'gorbov', 'schulte']);
    expect(rows[0]?.textContent).toBe(`Простая реакция240${NB}мснет данных`);
    expect(rows[0]?.getAttribute('aria-label')).toBe(`Простая реакция: обычно сейчас 240${NB}мс, две недели назад нет данных`);
    expect(rows[1]?.getAttribute('aria-label')).toBe('Реакция с выбором: ещё не тренировал');
    expect(screen.getByText(exact(`На последней проверке: 7${NB}цифр подряд.`))).toBeTruthy();
    const checks = within(screen.getByRole('region', { name: 'Проверки' })).getAllByRole('button');
    expect(checks.map((c) => c.textContent)).toEqual([expect.stringMatching(/^Проверка 1 · \d+ [а-я]+$/u)]);
    const more = document.querySelector('details');
    expect(more?.open).toBe(false);
    expect(within(more as HTMLElement).getByText('графики и таблицы по каждому упражнению')).toBeTruthy();
    const page = document.querySelector('[data-screen="results"]') as HTMLElement;
    expect(findForbidden(page.textContent)).toEqual([]);
  });

  it('no check yet: no section «Проверки»', async () => {
    await renderResults();
    expect(screen.queryByRole('region', { name: 'Проверки' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /ещё не тренировал/u })).toHaveLength(10);
  });

  it('a row opens the page of its exercise (a click, or Enter on the focused row, which is a button)', async () => {
    const { onOpen } = await renderResults();
    const memory = screen.getByRole('button', { name: 'Память: ещё не тренировал' });
    expect(memory.tagName).toBe('BUTTON');
    fireEvent.click(memory);
    expect(onOpen).toHaveBeenCalledWith('memory');
  });

  it('back from a page, the focus is on the row of its exercise', async () => {
    await renderResults(new MemoryRepository(), 'rdo');
    expect(document.activeElement?.getAttribute('data-exercise')).toBe('rdo');
  });

  it('«Подробнее» loads the old «Прогресс» only when it is opened, without a second data-screen', async () => {
    const repo = new MemoryRepository();
    const listDiagnostics = vi.spyOn(repo, 'listDiagnostics');
    await renderResults(repo);
    const calls = listDiagnostics.mock.calls.length;
    expect(screen.queryByRole('region', { name: 'Прогресс' })).toBeNull();
    const more = document.querySelector('details') as HTMLDetailsElement;
    more.open = true;
    fireEvent(more, new Event('toggle'));
    expect(await screen.findByRole('heading', { name: 'Контрольные диагностики' })).toBeTruthy();
    expect(listDiagnostics.mock.calls.length).toBeGreaterThan(calls);
    expect(document.querySelectorAll('[data-screen]')).toHaveLength(1);
  });

  it('a check opens «Подробнее», where the old «Прогресс» shows the checks', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('c1', ago(10), { kind: 'diagnostic' }));
    await repo.addDiagnostic({ id: 'd1', sessionId: 'c1', number: 1, at: ago(10), resultsJson: JSON.stringify(EMPTY_RESULTS) });
    await renderResults(repo);
    // jsdom has no scrolling.
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    fireEvent.click(within(screen.getByRole('region', { name: 'Проверки' })).getByRole('button'));
    expect((document.querySelector('details') as HTMLDetailsElement).open).toBe(true);
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    expect(document.activeElement?.tagName).toBe('SUMMARY');
    expect(await screen.findByRole('region', { name: 'Прогресс' })).toBeTruthy();
  });

  it('Escape on the section does nothing', async () => {
    const { onOpen } = await renderResults();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(shownScreen()).toBe('results');
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe('ResultsExercise (spec §7.11, «Страница упражнения»; §8.1 Esc)', () => {
  async function renderPage(repo: MemoryRepository, exercise: ResultsExerciseId = 'pzmr') {
    const handlers = { onBack: vi.fn<() => void>(), onStart: vi.fn<(plan: SessionPlan) => void>() };
    renderWithApp(<ResultsExercise exercise={exercise} {...handlers} />, createFakePlatform({ repo }), repo);
    await settleUntil(() => shownScreen() === 'results-exercise', 'the exercise page');
    // Its key listener is attached a task after it mounts.
    await new Promise((r) => setTimeout(r, 0));
    return handlers;
  }

  it('title, the alias line, one chart, «Обычно», «Лучший», «Тренировать отдельно»', async () => {
    const repo = new MemoryRepository();
    await played(repo, [3, 1]);
    await renderPage(repo);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Простая реакция');
    expect(screen.getByText('На отборе это называют: простая зрительно-моторная реакция (ПЗМР).').getAttribute('data-lint')).toBe('off');
    expect(document.querySelectorAll('svg[role="img"]')).toHaveLength(1);
    expect(screen.getByText(exact(`Обычно: 240${NB}мс`))).toBeTruthy();
    expect(screen.getByText(exact(new RegExp(`^Лучший: 240${NB}мс \\(\\d+ [а-я]+\\)$`, 'u')))).toBeTruthy();
    const train = screen.getByRole('button', { name: 'Тренировать отдельно (Enter)' });
    expect(train.getAttribute('data-action')).toBe('primary');
  });

  it('fewer than two points: the line instead of the chart', async () => {
    const repo = new MemoryRepository();
    await played(repo, [2]);
    await renderPage(repo);
    expect(screen.getByText('График появится после двух тренировок.')).toBeTruthy();
    expect(document.querySelector('svg[role="img"]')).toBeNull();
  });

  it('Enter starts the free training of the exercise; not from another control; Escape and «Назад» go back', async () => {
    const handlers = await renderPage(new MemoryRepository(), 'gorbov');
    const back = screen.getByRole('button', { name: 'Назад' });
    expect(back.getAttribute('data-action')).toBe('back');
    fireEvent.keyDown(back, { key: 'Enter' });
    expect(handlers.onStart).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(handlers.onStart).toHaveBeenCalledTimes(1);
    expect(handlers.onStart.mock.calls[0]?.[0].segments.map((s) => s.module)).toEqual(['gorbov']);
    fireEvent.click(screen.getByRole('button', { name: 'Тренировать отдельно (Enter)' }));
    expect(handlers.onStart).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(handlers.onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(back);
    expect(handlers.onBack).toHaveBeenCalledTimes(2);
  });

  it('a page that does not load says so and tries again', async () => {
    const repo = new MemoryRepository();
    const spy = vi.spyOn(repo, 'listBlocks').mockRejectedValueOnce(new Error('диск занят'));
    renderWithApp(<ResultsExercise exercise="pzmr" onBack={vi.fn()} onStart={vi.fn()} />, createFakePlatform({ repo }), repo);
    await settleUntil(() => shownScreen() === 'load-error', 'the error');
    expect(screen.getByRole('alert').textContent).toContain('диск занят');
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await settleUntil(() => shownScreen() === 'results-exercise', 'the page');
    spy.mockRestore();
  });
});
