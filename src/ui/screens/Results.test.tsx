import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, item, session } from '../../data/repository.contract';
import { EMPTY_RESULTS } from '../../engine/diagnostic';
import type { SessionPlan } from '../../engine/planner';
import { LOGIC_EXERCISE_IDS, PATTERN_IDS, SET_SIZE, type LogicExerciseId } from '../../engine/types';
import { findForbidden } from '../../session/wording/glossary';
import { settleUntil } from '../../testing/domFakes';
import { createFakePlatform } from '../../testing/fakePlatform';
import type { PageExerciseId } from '../resultsModel';
import { renderWithApp } from '../testUtils';
import { ratingAxis } from '../resultsModel';
import Results from './Results';
import ResultsExercise, { RatingLine } from './ResultsExercise';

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

/** Sets of `exercise` on the given days (logic sessions), `correct` right of a whole set, every task at D_eff `d`. */
async function setsPlayed(repo: MemoryRepository, exercise: LogicExerciseId, days: readonly number[], correct: number, d = 1000): Promise<void> {
  for (const [i, n] of days.entries()) {
    const id = `${exercise}-${String(i)}`;
    const total = SET_SIZE[exercise];
    await repo.createSession(session(id, ago(n), { kind: 'logic' }));
    const items = Array.from({ length: total }, (_, k) =>
      item(`${id}-${String(k)}`, `${id}-b`, ago(n - 0.002), { family: PATTERN_IDS[exercise][0], correct: k < correct, answer: 0, given: null, dEff: d, timeLimitMs: 30_000, timeMs: 9_000 }),
    );
    await repo.addBlock(block(`${id}-b`, id, ago(n), { module: exercise, summaryJson: JSON.stringify({ correct, total }) }), [], items);
  }
}

async function renderResults(repo = new MemoryRepository(), focus?: PageExerciseId) {
  const onOpen = vi.fn<(e: PageExerciseId) => void>();
  renderWithApp(<Results onOpen={onOpen} {...(focus === undefined ? {} : { focus })} />, createFakePlatform({ repo }), repo);
  await settleUntil(() => shownScreen() === 'results', 'Results');
  return { repo, onOpen };
}

describe('Results (spec §7.11; mockup frame 8)', () => {
  it('sections 2–5 and the folded «Подробнее»; the words pass the glossary lint', async () => {
    const repo = new MemoryRepository();
    await played(repo, [3, 1]);
    await repo.createSession(session('c1', ago(10), { kind: 'diagnostic' }));
    await repo.addDiagnostic({ id: 'd1', sessionId: 'c1', number: 1, at: ago(10), resultsJson: JSON.stringify({ ...EMPTY_RESULTS, memorySpan: 7 }) });
    await renderResults(repo);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Как на тесте', 'Счёт и логика', 'Реакция и внимание', 'Память', 'Проверки']);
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
    // The words of the test are linted as those of «Как на тесте» (its level, ruling U-R22), the rest as any other.
    const page = document.querySelector('[data-screen="results"]') as HTMLElement;
    const test = screen.getByRole('region', { name: 'Как на тесте' });
    expect(findForbidden(test.textContent, { mock: true })).toEqual([]);
    expect(findForbidden(page.textContent.replace(test.textContent, ''))).toEqual([]);
  });

  it('«Как на тесте» before the first test: when it comes, and the goal', async () => {
    await renderResults();
    const test = screen.getByRole('region', { name: 'Как на тесте' });
    expect(within(test).getByText('Первый тест — на третий день тренировок.')).toBeTruthy();
    expect(within(test).getByText('Цель — 25 и больше')).toBeTruthy();
    expect(test.querySelector('svg')).toBeNull();
  });

  it('«Как на тесте» after tests (mockup frame 8): the last one with its level and date, the goal, the chart of the scores (0–50, the goal 25)', async () => {
    const repo = new MemoryRepository();
    const tests: ReadonlyArray<readonly [number, number]> = [[15, 19], [8, 22], [1, 27]];
    for (const [i, [days, score]] of tests.entries()) {
      const id = `m${String(i)}`;
      await repo.createSession(session(id, ago(days), { kind: 'mock', phase: 'none', endedAt: ago(days) }));
      await repo.addBlock(block(`${id}b`, id, ago(days), { module: 'mock', summaryJson: JSON.stringify({ score, total: 50 }) }), [], []);
    }
    await renderResults(repo);
    const test = screen.getByRole('region', { name: 'Как на тесте' });
    const last = test.querySelector('.mock-last');
    expect(last?.textContent).toMatch(/^Последний раз: 27 из 50 — уровень выше среднего \(\d+ [а-я]+\)$/u);
    expect(last?.querySelector('.mock-score')?.textContent).toBe('27 из 50');
    expect(within(test).getByText('Цель — 25 и больше')).toBeTruthy();
    const chart = within(test).getByRole('img', { name: 'Баллы 3 тестов: 19, 22, 27. Цель — 25 и больше.' });
    expect(chart.querySelectorAll('circle')).toHaveLength(3);
    // The goal line at 25 of the axis 0–50: halfway between the bottom (0) and the top (50).
    const goal = chart.querySelector('.ch-goal');
    expect(Number(goal?.getAttribute('y1'))).toBe(61);
    const ys = [...chart.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cy')));
    expect(ys).toEqual([108 - 19 * 1.88, 108 - 22 * 1.88, 108 - 27 * 1.88].map((y) => Math.round(y * 10) / 10));
    expect([...chart.querySelectorAll('.ch-val')].map((t) => t.textContent)).toEqual(['19', '27']);
  });

  it('no check yet: no section «Проверки»', async () => {
    await renderResults();
    expect(screen.queryByRole('region', { name: 'Проверки' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /ещё не тренировал/u })).toHaveLength(19);
  });

  it('«Счёт и логика»: nine rows «упражнение · обычно верно · сложность» under their column heads (mockup frame 8)', async () => {
    const repo = new MemoryRepository();
    await setsPlayed(repo, 'mental', [12, 9, 5, 2], 18);
    await setsPlayed(repo, 'words', [3], 12);
    await renderResults(repo);
    const logic = screen.getByRole('region', { name: 'Счёт и логика' });
    expect([...logic.querySelectorAll('.row.is-head span')].map((el) => el.textContent)).toEqual(['', 'обычно верно', 'сложность']);
    const rows = within(logic).getAllByRole('button');
    expect(rows.map((r) => r.getAttribute('data-exercise'))).toEqual([...LOGIC_EXERCISE_IDS]);
    const cells = (r: HTMLElement): string[] => [...r.querySelectorAll('span')].map((el) => el.textContent);
    expect(cells(rows[0] as HTMLElement)).toEqual(['Устный счёт', '18 из 20', 'растёт']);
    expect(rows[0]?.querySelector('.num')?.textContent).toBe('18 из 20');
    expect(rows[0]?.getAttribute('aria-label')).toBe('Устный счёт: обычно верно 18 из 20, сложность растёт');
    expect(cells(rows[5] as HTMLElement)).toEqual(['Слова', '12 из 16', 'мало данных']);
    expect(cells(rows[1] as HTMLElement)).toEqual(['Счёт на бумаге', 'ещё не тренировал', '']);
    expect(rows[1]?.getAttribute('aria-label')).toBe('Счёт на бумаге: ещё не тренировал');
    expect(findForbidden(logic.textContent)).toEqual([]);
  });

  it('a row of «Счёт и логика» opens its page; back from it, the focus is on that row', async () => {
    const { onOpen } = await renderResults();
    fireEvent.click(screen.getByRole('button', { name: 'Проценты и дроби: ещё не тренировал' }));
    expect(onOpen).toHaveBeenCalledWith('percent');
  });

  it('back from the page of an exercise of «Счёт и логика», the focus is on its row', async () => {
    await renderResults(new MemoryRepository(), 'details');
    expect(document.activeElement?.getAttribute('data-exercise')).toBe('details');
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

  it('a check opens «Подробнее» scrolled to the checks of the old «Прогресс», once they are drawn; the focus on «Подробнее»', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('c1', ago(10), { kind: 'diagnostic' }));
    await repo.addDiagnostic({ id: 'd1', sessionId: 'c1', number: 1, at: ago(10), resultsJson: JSON.stringify(EMPTY_RESULTS) });
    await renderResults(repo);
    // jsdom has no scrolling: the element scrolled into view is recorded.
    const scrolled: Element[] = [];
    const scroll = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    Element.prototype.scrollIntoView = scroll;
    fireEvent.click(within(screen.getByRole('region', { name: 'Проверки' })).getByRole('button'));
    expect((document.querySelector('details') as HTMLDetailsElement).open).toBe(true);
    expect(document.activeElement?.tagName).toBe('SUMMARY');
    // The old page loads first: nothing scrolls to its top in the meantime.
    expect(scroll).not.toHaveBeenCalled();
    const checks = await screen.findByRole('region', { name: 'Контрольные диагностики' });
    await settleUntil(() => scroll.mock.calls.length > 0, 'the scroll to the checks');
    expect(scrolled).toEqual([checks]);
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    expect(document.activeElement?.tagName).toBe('SUMMARY');
  });

  it('a second check row, with the old page already drawn, scrolls to its checks at once', async () => {
    const repo = new MemoryRepository();
    for (const n of [1, 2]) {
      await repo.createSession(session(`c${String(n)}`, ago(30 - 14 * n), { kind: 'diagnostic' }));
      await repo.addDiagnostic({ id: `d${String(n)}`, sessionId: `c${String(n)}`, number: n, at: ago(30 - 14 * n), resultsJson: JSON.stringify(EMPTY_RESULTS) });
    }
    await renderResults(repo);
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const [second, first] = within(screen.getByRole('region', { name: 'Проверки' })).getAllByRole('button');
    fireEvent.click(second as HTMLElement);
    await screen.findByRole('region', { name: 'Контрольные диагностики' });
    await settleUntil(() => scroll.mock.calls.length > 0, 'the first scroll');
    fireEvent.click(first as HTMLElement);
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('Escape on the section does nothing', async () => {
    const { onOpen } = await renderResults();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(shownScreen()).toBe('results');
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe('ResultsExercise (spec §7.11, «Страница упражнения»; §8.1 Esc)', () => {
  async function renderPage(repo: MemoryRepository, exercise: PageExerciseId = 'pzmr') {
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

  it('an exercise of «Счёт и логика»: the rating after each set as a line without numbers, its caption, «Обычно верно», «Лучший набор»', async () => {
    const repo = new MemoryRepository();
    await setsPlayed(repo, 'percent', [20, 12, 6, 2], 8, 1200);
    const handlers = await renderPage(repo, 'percent');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Проценты и дроби');
    const chart = screen.getByRole('img');
    expect(chart.getAttribute('aria-label')).toMatch(new RegExp(`^Сложность заданий после каждого из 4${NB}наборов, с \\d+ [а-я]+ по \\d+ [а-я]+\\.$`, 'u'));
    expect(chart.querySelectorAll('circle')).toHaveLength(4);
    // A rating is never a number on screen: the only texts of the chart are the days of its two ends.
    const texts = [...chart.querySelectorAll('text')].map((t) => t.textContent);
    expect(texts).toHaveLength(2);
    for (const t of texts) expect(t).toMatch(/^\d{1,2} [а-я]+$/u);
    expect(chart.querySelector('title')).toBeNull();
    expect(screen.getByText('Чем выше линия, тем сложнее задания, которые ты решаешь.')).toBeTruthy();
    expect(screen.getByText('Обычно верно: 8 из 10')).toBeTruthy();
    expect(screen.getByText(/^Лучший набор: 8 из 10 \(\d+ [а-я]+\)$/u)).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(handlers.onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'free', segments: [{ module: 'percent', purpose: 'logic', items: 10 }] });
  });

  it('the rating line: a change of 15 points stays within a small part of the height; one above 200 fills it (ruling U-R47 c)', () => {
    const heights = (points: number[]): number[] => {
      const { container, unmount } = render(<RatingLine chart={{ points, ...ratingAxis(points), from: '1 ноября', to: '27 ноября', caption: 'подпись', label: 'график' }} />);
      const ys = [...container.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cy')));
      unmount();
      return ys;
    };
    const spread = (ys: number[]): number => Math.max(...ys) - Math.min(...ys);
    // The plot is 84 units high (132 − 14 above − 34 below).
    const flat = heights([1200, 1205, 1215]);
    expect(spread(flat)).toBeLessThan(0.1 * 84);
    // Centred: the line runs through the middle of the plot.
    expect(Math.abs((Math.max(...flat) + Math.min(...flat)) / 2 - (14 + 84 / 2))).toBeLessThan(0.5);
    const wide = heights([1000, 1150, 1300]);
    expect(spread(wide)).toBeCloseTo(84, 5);
  });

  it('an exercise of «Счёт и логика» with one set: the line instead of the chart', async () => {
    const repo = new MemoryRepository();
    await setsPlayed(repo, 'words', [2], 13);
    await renderPage(repo, 'words');
    expect(screen.getByText('График появится после двух тренировок.')).toBeTruthy();
    expect(document.querySelector('svg[role="img"]')).toBeNull();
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
