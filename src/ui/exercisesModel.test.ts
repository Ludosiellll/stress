import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import { block, session } from '../data/repository.contract';
import { planMock } from '../engine/dayPlan';
import { planFree, planFreeSet } from '../engine/planner';
import { hashString } from '../engine/rng';
import { LOGIC_EXERCISE_IDS } from '../engine/types';
import { EXERCISES } from '../modules/registry';
import { findForbidden } from '../session/wording/glossary';
import { freePlan, freeRecipe, loadExercisesModel, type ExercisesModel } from './exercisesModel';
import { localDate } from './format';

const REACTION = ['pzmr', 'szmr', 'gonogo', 'rdo', 'pomeh', 'stroop', 'taskswitch', 'gorbov', 'schulte'] as const;

/** Local noon `days` before the local day `today` (YYYY-MM-DD), as an ISO string. */
function noon(today: string, days: number): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d - days, 12).toISOString();
}

const TODAY = '2026-11-28';
const card = (model: ExercisesModel, id: string) => model.groups.flatMap((g) => g.cards).find((c) => c.id === id);

describe('loadExercisesModel (spec §8.10)', () => {
  it('three groups in the order of the page; the lessons stay empty until a later release (U-R38)', async () => {
    const model = await loadExercisesModel(new MemoryRepository(), TODAY);
    expect(model.groups.map((g) => [g.id, g.title])).toEqual([
      ['logic', 'Счёт и логика'],
      ['reaction', 'Реакция и внимание'],
      ['memory', 'Память'],
    ]);
    expect(model.lessons).toEqual([]);
  });

  it('«Счёт и логика» has the nine exercises in the order of the catalogue, each a set (planFreeSet), number series too; then «Как на тесте»', async () => {
    const model = await loadExercisesModel(new MemoryRepository(), TODAY);
    const logic = model.groups[0]?.cards ?? [];
    expect(logic.map((c) => c.id)).toEqual([...LOGIC_EXERCISE_IDS, 'mock']);
    for (const c of logic.filter((x) => x.id !== 'mock')) {
      expect([c.title, c.about, c.last]).toEqual([EXERCISES[c.id].title, EXERCISES[c.id].about, 'ещё не делал']);
      expect(c.plan, c.id).toEqual(planFreeSet(c.id as (typeof LOGIC_EXERCISE_IDS)[number], hashString(`free:${TODAY}:${c.id}:0`)));
      for (const text of [c.title, c.about, c.last]) expect(findForbidden(text), text).toEqual([]);
    }
    expect(card(model, 'numseries')?.plan.segments).toEqual([{ module: 'numseries', purpose: 'logic', budgetMs: 0, items: 10 }]);
  });

  it('when a set was done last: the day of the session of its latest block, of any kind', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('l', noon(TODAY, 0), { kind: 'logic' }));
    await repo.addBlock(block('l1', 'l', noon(TODAY, 0), { module: 'percent' }), [], []);
    await repo.createSession(session('f', noon(TODAY, 3), { kind: 'free' }));
    await repo.addBlock(block('f1', 'f', noon(TODAY, 3), { module: 'words' }), [], []);
    // The number series of a check count too: the exercise was done.
    await repo.createSession(session('d', noon(TODAY, 1), { kind: 'diagnostic' }));
    await repo.addBlock(block('d1', 'd', noon(TODAY, 1), { module: 'numseries' }), [], []);
    const model = await loadExercisesModel(repo, TODAY);
    expect(card(model, 'percent')?.last).toBe('сегодня');
    expect(card(model, 'words')?.last).toBe('3\u00a0дня назад');
    expect(card(model, 'numseries')?.last).toBe('вчера');
    expect(card(model, 'mental')?.last).toBe('ещё не делал');
  });

  it('«Как на тесте» (§8.10): «50 разных заданий за 15 минут.», the next test (planMock of the tests started), when it was done last', async () => {
    const repo = new MemoryRepository();
    expect(card(await loadExercisesModel(repo, TODAY), 'mock')).toEqual({ id: 'mock', title: 'Как на тесте', about: '50 разных заданий за 15 минут.', last: 'ещё не делал', plan: planMock(0) });
    // One stored two days ago, one left before its end yesterday: the next test is the third.
    await repo.createSession(session('m1', noon(TODAY, 2), { kind: 'mock', phase: 'none', endedAt: noon(TODAY, 2) }));
    await repo.addBlock(block('m1b', 'm1', noon(TODAY, 2), { module: 'mock' }), [], []);
    await repo.createSession(session('m2', noon(TODAY, 1), { kind: 'mock', phase: 'none' }));
    const mock = card(await loadExercisesModel(repo, TODAY), 'mock');
    expect(mock).toMatchObject({ last: '2\u00a0дня назад', plan: planMock(2) });
    expect(findForbidden(mock?.about ?? '', { mock: true })).toEqual([]);
  });

  it('one recipe of a free plan (also «Тренировать отдельно»): the seed of the day, the exercise and the sessions; the phase and the layout of the day', async () => {
    const repo = new MemoryRepository();
    const yesterday = noon(TODAY, 1);
    await repo.createSession(session('y', yesterday, { endedAt: yesterday }));
    await repo.addBlock(block('y1', 'y', yesterday, { module: 'pzmr' }), [], []);
    const [states, sessions, settings, blocks] = await Promise.all([repo.getModuleStates(), repo.listSessions(), repo.getSettings(), repo.listBlocks()]);
    const recipe = freeRecipe({ states, sessions, settings, blocks }, TODAY);
    expect(recipe).toMatchObject({ today: TODAY, sessions: 1, layout: { primary: 'keyboard', rotation: true, trainingDay: 2 } });
    expect(freePlan('szmr', recipe)).toEqual(planFree('szmr', hashString(`free:${TODAY}:szmr:1`), recipe.phase, recipe.layout));
    expect(freePlan('words', recipe)).toEqual(planFreeSet('words', hashString(`free:${TODAY}:words:1`)));
    expect(freePlan('numseries', recipe)).toEqual(planFreeSet('numseries', hashString(`free:${TODAY}:numseries:1`)));
    expect(card(await loadExercisesModel(repo, TODAY), 'szmr')?.plan).toEqual(freePlan('szmr', recipe));
  });

  it('«Реакция и внимание» has the nine exercises pzmr … schulte, «Память» one; each with its name and «Что тренирует»', async () => {
    const model = await loadExercisesModel(new MemoryRepository(), TODAY);
    expect(model.groups[1]?.cards.map((c) => c.id)).toEqual([...REACTION]);
    expect(model.groups[2]?.cards.map((c) => c.id)).toEqual(['memory']);
    for (const c of model.groups.flatMap((g) => g.cards)) {
      expect([c.title, c.about]).toEqual([EXERCISES[c.id].title, EXERCISES[c.id].about]);
      expect(c.last).toBe('ещё не делал');
      for (const text of [c.title, c.about, c.last]) expect(findForbidden(text), text).toEqual([]);
    }
  });

  it('when each exercise was done last: «сегодня», «вчера», «{N} {дней} назад», by the day its session started', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('a', noon(TODAY, 0)));
    await repo.addBlock(block('a1', 'a', noon(TODAY, 0), { module: 'pzmr' }), [], []);
    await repo.createSession(session('b', noon(TODAY, 1), { kind: 'free' }));
    await repo.addBlock(block('b1', 'b', noon(TODAY, 1), { module: 'stroop' }), [], []);
    await repo.createSession(session('c', noon(TODAY, 5), { kind: 'diagnostic' }));
    await repo.addBlock(block('c1', 'c', noon(TODAY, 5), { module: 'memory' }), [], []);
    await repo.addBlock(block('c2', 'c', noon(TODAY, 5), { module: 'stroop' }), [], []);
    await repo.createSession(session('d', noon(TODAY, 2)));
    await repo.addBlock(block('d1', 'd', noon(TODAY, 2), { module: 'gorbov' }), [], []);
    // A session started at 23:50 yesterday whose block began after midnight belongs to yesterday (§6.6).
    const [y, m, d] = TODAY.split('-').map(Number) as [number, number, number];
    const lateStart = new Date(y, m - 1, d - 1, 23, 50).toISOString();
    await repo.createSession(session('e', lateStart));
    await repo.addBlock(block('e1', 'e', new Date(y, m - 1, d, 0, 5).toISOString(), { module: 'rdo' }), [], []);

    const model = await loadExercisesModel(repo, TODAY);
    expect(card(model, 'pzmr')?.last).toBe('сегодня');
    expect(card(model, 'stroop')?.last).toBe('вчера');
    expect(card(model, 'gorbov')?.last).toBe('2 дня назад');
    expect(card(model, 'memory')?.last).toBe('5 дней назад');
    expect(card(model, 'rdo')?.last).toBe('вчера');
    expect(card(model, 'szmr')?.last).toBe('ещё не делал');
  });

  it('each card carries its free plan: 5 minutes, the table three tasks on one table (§6.3)', async () => {
    const model = await loadExercisesModel(new MemoryRepository(), TODAY);
    expect(card(model, 'rdo')?.plan).toMatchObject({ kind: 'free', segments: [{ module: 'rdo', budgetMs: 300_000, purpose: 'free' }] });
    expect(card(model, 'memory')?.plan.segments).toEqual([{ module: 'memory', budgetMs: 300_000, purpose: 'free' }]);
    expect(card(model, 'gorbov')?.plan.segments).toEqual([{ module: 'gorbov', budgetMs: 0, purpose: 'free', runs: 3 }]);
  });

  it('the seed changes with the day, the exercise and every session started', async () => {
    const repo = new MemoryRepository();
    const first = await loadExercisesModel(repo, TODAY);
    expect(card(first, 'pzmr')?.plan.seed).not.toBe(card(first, 'szmr')?.plan.seed);
    expect(card(await loadExercisesModel(repo, '2026-11-29'), 'pzmr')?.plan.seed).not.toBe(card(first, 'pzmr')?.plan.seed);
    await repo.createSession(session('s1', new Date().toISOString(), { kind: 'free' }));
    expect(card(await loadExercisesModel(repo, TODAY), 'pzmr')?.plan.seed).not.toBe(card(first, 'pzmr')?.plan.seed);
  });

  it('the plan carries the mark rate of the phase of the day (F15)', async () => {
    expect(card(await loadExercisesModel(new MemoryRepository(), TODAY), 'szmr')?.plan.feedback).toBe('every');
    const repo = new MemoryRepository();
    const today = localDate();
    await repo.saveSettings({ testDate: localDate(new Date(Date.now() + 5 * 86_400_000)) });
    expect(card(await loadExercisesModel(repo, today), 'szmr')?.plan.feedback).toBe('none');
  });

  it('the plan plays the layout of the day, as Home plans it (F9, Р10, T-R64)', async () => {
    const repo = new MemoryRepository();
    const today = localDate();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    await repo.createSession(session('y', yesterday, { endedAt: yesterday }));
    await repo.addBlock(block('y1', 'y', yesterday, { module: 'pzmr' }), [], []);
    expect(card(await loadExercisesModel(repo, today), 'pzmr')?.plan.layout).toBe('pult');
    await repo.saveSettings({ layout: 'mouse' });
    expect(card(await loadExercisesModel(repo, today), 'pzmr')?.plan.layout).toBe('keyboard');
    await repo.saveSettings({ layoutRotation: false });
    expect(card(await loadExercisesModel(repo, today), 'pzmr')?.plan.layout).toBe('mouse');
  });

  it('a diagnostic or a day of number series only is no training day: the day after it plays the primary (§6.6, T-R64)', async () => {
    const today = localDate();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    for (const [kind, module] of [['diagnostic', 'pzmr'], ['free', 'numseries']] as const) {
      const repo = new MemoryRepository();
      await repo.createSession(session('y', yesterday, { kind, endedAt: yesterday }));
      await repo.addBlock(block('y1', 'y', yesterday, { module }), [], []);
      expect(card(await loadExercisesModel(repo, today), 'pzmr')?.plan.layout, kind).toBe('keyboard');
    }
  });

  it('a failed read rejects', async () => {
    const repo = new MemoryRepository();
    repo.listSessions = () => Promise.reject(new Error('база занята'));
    await expect(loadExercisesModel(repo, TODAY)).rejects.toThrow('база занята');
  });
});
