import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import { planMock } from '../engine/dayPlan';
import { onProfile, planFreeSet } from '../engine/planner';
import { hashString } from '../engine/rng';
import { LOGIC_EXERCISE_IDS } from '../engine/types';
import { EXERCISE_ORDER } from '../modules/registry';
import { freePlan, freeRecipe, loadExercisesModel } from './exercisesModel';

/** «Упражнения» on the phone (phone spec §4.3, decision M-R2): «Как на тесте» and the nine of «Счёт и логика» only. */

const TODAY = '2026-11-28';

describe('loadExercisesModel on the phone (phone spec §4.3)', () => {
  it('one group, «Счёт и логика»: its nine exercises in the order of the catalogue and «Как на тесте»; no reaction, no memory', async () => {
    const model = await loadExercisesModel(new MemoryRepository(), TODAY, 'mobile');
    expect(model.groups.map((g) => g.id)).toEqual(['logic']);
    const ids = model.groups[0]?.cards.map((c) => c.id) ?? [];
    expect(ids).toEqual([...EXERCISE_ORDER.filter((id) => (LOGIC_EXERCISE_IDS as readonly string[]).includes(id)), 'mock']);
    expect(ids).toEqual([...LOGIC_EXERCISE_IDS, 'mock']);
    expect(ids).toContain('written');
  });

  it('every card plays a plan marked for the phone: a set of its exercise, the next test', async () => {
    const model = await loadExercisesModel(new MemoryRepository(), TODAY, 'mobile');
    for (const c of model.groups[0]?.cards ?? []) {
      expect(c.plan.profile, c.id).toBe('mobile');
      if (c.id === 'mock') expect(c.plan).toEqual(onProfile(planMock(0), 'mobile'));
      else expect(c.plan).toEqual(onProfile(planFreeSet(c.id as (typeof LOGIC_EXERCISE_IDS)[number], hashString(`free:${TODAY}:${c.id}:0`)), 'mobile'));
    }
  });

  it('freePlan: the laptop plan for the laptop, the same plan marked for the phone', async () => {
    const repo = new MemoryRepository();
    const recipe = freeRecipe({ states: await repo.getModuleStates(), sessions: [], settings: await repo.getSettings(), blocks: [] }, TODAY);
    expect(freePlan('percent', recipe, 'desktop')).toEqual(freePlan('percent', recipe));
    expect('profile' in freePlan('percent', recipe)).toBe(false);
    expect(freePlan('percent', recipe, 'mobile')).toEqual({ ...freePlan('percent', recipe), profile: 'mobile' });
  });

  it('the laptop: the three groups of 0.4.0, plans unmarked', async () => {
    const model = await loadExercisesModel(new MemoryRepository(), TODAY);
    expect(model.groups.map((g) => g.id)).toEqual(['logic', 'reaction', 'memory']);
    expect(model.groups.flatMap((g) => g.cards).every((c) => !('profile' in c.plan))).toBe(true);
    expect(await loadExercisesModel(new MemoryRepository(), TODAY, 'desktop')).toEqual(model);
  });
});
