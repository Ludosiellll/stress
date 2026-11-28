import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, item, session } from '../../data/repository.contract';
import type { SessionPlan } from '../../engine/planner';
import { LOGIC_EXERCISE_IDS, PATTERN_IDS, SET_SIZE, type LogicExerciseId } from '../../engine/types';
import { EXERCISES } from '../../modules/registry';
import { findForbidden } from '../../session/wording/glossary';
import { settleUntil } from '../../testing/domFakes';
import { createFakePlatform } from '../../testing/fakePlatform';
import { ProfileContext } from '../profile';
import type { PageExerciseId } from '../resultsModel';
import { renderWithApp } from '../testUtils';
import Results from './Results';
import ResultsExercise from './ResultsExercise';

/**
 * «Результаты» on the phone (phone spec §4.4; frames a-results, a-results-exercise): «Как на тесте» and «Счёт и логика»
 * only — the score large with the word of its level, a small chart, the goal and the day of the last test; nine rows of
 * the exercises with the word about their difficulty and «обычно верно».
 */

const DAY_MS = 86_400_000;
/** `days` before now, a few minutes on for the k-th row. */
const ago = (days: number, k = 0): string => new Date(Date.now() - days * DAY_MS + k * 60_000).toISOString();
/** Local noon `days` before today. */
function noon(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

async function storeTest(repo: MemoryRepository, id: string, at: string, score: number): Promise<void> {
  await repo.createSession(session(id, at, { kind: 'mock', phase: 'none', endedAt: at }));
  await repo.addBlock(block(`${id}-b`, id, at, { module: 'mock', lBefore: 0, lAfter: 0, score: score / 50, summaryJson: JSON.stringify({ score, total: 50 }) }), [], []);
}

/** One set as the controller stores it: `correct` of SET_SIZE right, every task at D_eff `d`. */
async function storeSet(repo: MemoryRepository, n: number, days: number, exercise: LogicExerciseId, correct: number, d: number): Promise<void> {
  const id = `L${String(n)}`;
  const total = SET_SIZE[exercise];
  await repo.createSession(session(id, ago(days, n), { kind: 'logic' }));
  const items = Array.from({ length: total }, (_, k) =>
    item(`${id}-${String(k)}`, `${id}-b`, ago(days, n + 3), { family: PATTERN_IDS[exercise][0], correct: k < correct, answer: 0, given: null, dEff: d, timeLimitMs: 30_000, timeMs: 10_000 }),
  );
  await repo.addBlock(block(`${id}-b`, id, ago(days, n), { module: exercise, lBefore: 0, lAfter: 0, summaryJson: JSON.stringify({ correct, total }) }), [], items);
}

async function renderResults(repo: MemoryRepository) {
  const onOpen = vi.fn<(e: PageExerciseId) => void>();
  renderWithApp(
    <ProfileContext.Provider value="mobile">
      <Results onOpen={onOpen} />
    </ProfileContext.Provider>,
    createFakePlatform({ repo, profile: 'mobile' }),
    repo,
  );
  await settleUntil(() => document.querySelector('[data-screen="results"]') !== null, 'Results');
  return onOpen;
}

const section = (name: string): HTMLElement => screen.getByRole('region', { name });
const rowOf = (e: string): HTMLElement => document.querySelector<HTMLElement>(`[data-screen="results"] [data-exercise="${e}"]`) ?? (() => { throw new Error(e); })();

describe('Results on the phone (phone spec §4.4)', () => {
  it('the title, then two sections only: «Как на тесте» and «Счёт и логика»', async () => {
    await renderResults(new MemoryRepository());
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Результаты');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Как на тесте', 'Счёт и логика']);
    for (const gone of ['Реакция и внимание', 'Память', 'Проверки', 'Подробнее']) expect(screen.queryByText(gone), gone).toBeNull();
    expect(document.querySelector('details')).toBeNull();
  });

  it('no test yet: «Первый тест — на третий день тренировок.», no score, no chart', async () => {
    await renderResults(new MemoryRepository());
    const mock = section('Как на тесте');
    expect(within(mock).getByText('Первый тест — на третий день тренировок.')).toBeTruthy();
    expect(mock.querySelector('svg')).toBeNull();
    expect(within(mock).queryByText(/из 50/)).toBeNull();
  });

  it('the last test: «{балл} из 50», the word of its level, a chart of the scores with the goal, the line of the goal and the day', async () => {
    const repo = new MemoryRepository();
    await storeTest(repo, 'm1', noon(15), 19);
    await storeTest(repo, 'm2', noon(8), 22);
    await storeTest(repo, 'm3', ago(0), 27);
    await renderResults(repo);
    const mock = section('Как на тесте');
    expect(within(mock).getByText('27 из 50')).toBeTruthy();
    expect(within(mock).getByText('выше среднего')).toBeTruthy();
    expect(within(mock).getByText('Цель — 25 и больше. Последний раз — сегодня.')).toBeTruthy();
    const chart = within(mock).getByRole('img');
    expect(chart.getAttribute('aria-label')).toBe('Баллы 3 тестов: 19, 22, 27. Цель — 25 и больше.');
    expect(chart.querySelectorAll('circle')).toHaveLength(3);
    expect(chart.querySelector('.ch-goal')).not.toBeNull();
  });

  it('the day of the last test: «вчера», then the date', async () => {
    const yesterday = new MemoryRepository();
    await storeTest(yesterday, 'm1', noon(1), 13);
    await renderResults(yesterday);
    expect(within(section('Как на тесте')).getByText('Цель — 25 и больше. Последний раз — вчера.')).toBeTruthy();
    expect(within(section('Как на тесте')).getByText('низкий')).toBeTruthy();
  });

  it('a test some days ago: its date, «{число} {месяца}»', async () => {
    const repo = new MemoryRepository();
    const at = noon(5);
    await storeTest(repo, 'm1', at, 25);
    await renderResults(repo);
    const d = new Date(at);
    const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    const year = d.getFullYear() === new Date().getFullYear() ? '' : ` ${String(d.getFullYear())}`;
    expect(within(section('Как на тесте')).getByText(`Цель — 25 и больше. Последний раз — ${String(d.getDate())} ${months[d.getMonth()] ?? ''}${year}.`)).toBeTruthy();
  });

  it('nine rows of «Счёт и логика» in the order of the catalogue; without a set: «ещё не тренировал», nothing on the right', async () => {
    await renderResults(new MemoryRepository());
    const rows = [...section('Счёт и логика').querySelectorAll('[data-exercise]')];
    expect(rows.map((r) => r.getAttribute('data-exercise'))).toEqual([...LOGIC_EXERCISE_IDS]);
    for (const e of LOGIC_EXERCISE_IDS) {
      expect(rowOf(e).querySelector('.rrow-name')?.textContent, e).toBe(EXERCISES[e].title);
      expect(rowOf(e).querySelector('.rrow-sub')?.textContent, e).toBe('ещё не тренировал');
      expect(rowOf(e).querySelector('.rrow-value')?.textContent ?? '', e).toBe('');
    }
  });

  it('a trained exercise: «сложность {слово}» under its name and «{x} из {n}» on the right; few sets — «мало данных»', async () => {
    const repo = new MemoryRepository();
    // §7.11's example: four sets before two weeks ago at an easier D, four since at a harder one.
    for (const [i, days] of [30, 26, 22, 18, 13, 9, 5, 2].entries()) await storeSet(repo, i, days, 'mental', 18, days >= 14 ? 900 : 1300);
    await storeSet(repo, 20, 3, 'percent', 6, 1000);
    await renderResults(repo);
    expect(rowOf('mental').querySelector('.rrow-sub')?.textContent).toBe('сложность растёт');
    expect(rowOf('mental').querySelector('.rrow-value')?.textContent).toBe('18 из 20');
    expect(rowOf('percent').querySelector('.rrow-sub')?.textContent).toBe('мало данных');
    expect(rowOf('percent').querySelector('.rrow-value')?.textContent).toBe('6 из 10');
  });

  it('a row opens the page of its exercise', async () => {
    const onOpen = await renderResults(new MemoryRepository());
    fireEvent.click(rowOf('problems'));
    expect(onOpen).toHaveBeenCalledWith('problems');
  });

  it('no word of the glossary, no key on the page', async () => {
    const repo = new MemoryRepository();
    await storeTest(repo, 'm1', ago(0), 27);
    await renderResults(repo);
    const text = document.body.textContent;
    expect(findForbidden(text, { mock: true })).toEqual([]);
    expect(text).not.toMatch(/Enter|Esc/);
  });
});

describe('the page of an exercise on the phone (frame a-results-exercise)', () => {
  it('«Тренировать отдельно» plays a set marked for the phone', async () => {
    const repo = new MemoryRepository();
    const onStart = vi.fn<(plan: SessionPlan) => void>();
    renderWithApp(
      <ProfileContext.Provider value="mobile">
        <ResultsExercise exercise="percent" onBack={vi.fn()} onStart={onStart} />
      </ProfileContext.Provider>,
      createFakePlatform({ repo, profile: 'mobile' }),
      repo,
    );
    await settleUntil(() => document.querySelector('[data-screen="results-exercise"]') !== null, 'the page');
    fireEvent.click(screen.getByRole('button', { name: 'Тренировать отдельно (Enter)' }));
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'free', profile: 'mobile', segments: [{ module: 'percent' }] });
  });

  it('on the laptop the same page plays the laptop plan', async () => {
    const repo = new MemoryRepository();
    const onStart = vi.fn<(plan: SessionPlan) => void>();
    renderWithApp(<ResultsExercise exercise="percent" onBack={vi.fn()} onStart={onStart} />, createFakePlatform({ repo }), repo);
    await settleUntil(() => document.querySelector('[data-screen="results-exercise"]') !== null, 'the page');
    fireEvent.click(screen.getByRole('button', { name: 'Тренировать отдельно (Enter)' }));
    expect('profile' in (onStart.mock.calls[0]?.[0] ?? {})).toBe(false);
  });
});
