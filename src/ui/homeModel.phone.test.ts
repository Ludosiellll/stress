import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import { block, item, session } from '../data/repository.contract';
import { planDay } from '../engine/dayPlan';
import { PATTERN_IDS, type LogicExerciseId } from '../engine/types';
import { loadDayInput, loadHomeModel } from './homeModel';

/** «Сегодня» on the phone (phone spec §4.2): one card «Счёт и логика» from the phone's plan; the day done when it is. */

const TODAY = '2026-11-28';
const at = (daysAgo: number, hour: number): string => new Date(2026, 10, 28 - daysAgo, hour).toISOString();

async function storedSet(repo: MemoryRepository, id: string, sessionId: string, startedAt: string, exercise: LogicExerciseId, correct: number, total: number): Promise<void> {
  const items = Array.from({ length: total }, (_, k) => item(`${id}-${String(k)}`, id, startedAt, { family: PATTERN_IDS[exercise][0], correct: k < correct, answer: 0, given: null }));
  await repo.addBlock(block(id, sessionId, startedAt, { module: exercise, summaryJson: JSON.stringify({ correct, total }) }), [], items);
}

/** Card 1 finished with a set of «Устный счёт» on each of these days ago. */
async function setsDays(repo: MemoryRepository, days: readonly number[]): Promise<void> {
  for (const n of days) {
    await repo.createSession(session(`s${String(n)}`, at(n, 8), { kind: 'logic', endedAt: at(n, 9) }));
    await storedSet(repo, `s${String(n)}-1`, `s${String(n)}`, at(n, 8), 'mental', 18, 20);
  }
}

describe('loadHomeModel on the phone (phone spec §4.2)', () => {
  it('the first day: card 1 from the phone plan — «Устный счёт», «Проценты и дроби», «Слова», «Задачи» — marked for the phone', async () => {
    const repo = new MemoryRepository();
    const m = await loadHomeModel(repo, TODAY, 'mobile');
    expect(m.cards.logic.rows.map((r) => r.name)).toEqual(['Устный счёт', 'Проценты и дроби', 'Слова', 'Задачи']);
    expect(m.cards.logic.rows.map((r) => r.name)).not.toContain('Счёт на бумаге');
    expect(m.cards.logic.plan).toEqual(planDay({ ...(await loadDayInput(repo, TODAY)), profile: 'mobile' }).logic.plan);
    expect(m.cards.logic.plan.profile).toBe('mobile');
    expect(m.cards.logic.expanded).toBe(true);
    expect(m.next).toBe('logic');
    expect(m.allDoneLine).toBeNull();
  });

  it('card 1 done while «Реакция и внимание» is not: the day is done — «Сделано · …» and «На сегодня всё. До завтра.»', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('l', at(0, 8), { kind: 'logic', endedAt: at(0, 9) }));
    await storedSet(repo, 'l1', 'l', at(0, 8), 'mental', 18, 20);
    const m = await loadHomeModel(repo, TODAY, 'mobile');
    expect(m.cards.logic.state).toBe('done');
    expect(m.cards.logic.doneLine).toMatch(/^Сделано · /);
    expect(m.cards.reaction.state).not.toBe('done');
    expect(m.next).toBeNull();
    expect(m.allDoneLine).toBe('На сегодня всё. До завтра.');
    // The laptop on the same day still has card 2 to do.
    expect((await loadHomeModel(repo, TODAY)).allDoneLine).toBeNull();
  });

  it('the day of «Как на тесте»: the card of the test, «Не сегодня — обычная тренировка», the test marked for the phone', async () => {
    const repo = new MemoryRepository();
    await setsDays(repo, [1, 2]);
    const m = await loadHomeModel(repo, TODAY, 'mobile');
    expect(m.cards.logic).toMatchObject({ mode: 'mock', title: 'Как на тесте', postponeLabel: 'Не сегодня — обычная тренировка' });
    expect(m.cards.logic.plan).toMatchObject({ kind: 'mock', profile: 'mobile' });
    expect(m.next).toBe('logic');
  });

  it('without the profile: the laptop model of 0.4.0', async () => {
    const repo = new MemoryRepository();
    expect(await loadHomeModel(repo, TODAY, 'desktop')).toEqual(await loadHomeModel(repo, TODAY));
    expect((await loadHomeModel(repo, TODAY)).cards.logic.rows.map((r) => r.name)).toContain('Счёт на бумаге');
    expect('profile' in (await loadHomeModel(repo, TODAY)).cards.logic.plan).toBe(false);
  });
});
