import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import type { LogicItemRow } from '../data/rows';
import { R0, targetDifficulty } from '../engine/elo';
import { PACE_MIN, phoneLimitMs, seriesLimitMs, taskEffectiveDifficulty, taskLimitMs } from '../engine/logicPace';
import { onProfile, planFreeSet, type SessionPlan } from '../engine/planner';
import { patternOwner, type LogicExerciseId } from '../engine/types';
import { encodeAnswer } from '../modules/tasks/answer';
import { setActiveBanks } from '../modules/verbal/source';
import { FIXTURE_BANKS } from '../../tests/fixtures/banks';
import { SessionController } from './controller';
import type { SetItem, StepOf } from './steps';
import { phoneInput } from './taskSet';

/**
 * The controller plays a set by the device of its plan (phone spec §3.2, §6; plan, controller.ts «одна строка»): a
 * phone's plan (profile «mobile») stores the limit of each typed task a quarter longer and the D_eff of that limit; a plan
 * without a profile stores what 0.4.0 stored.
 */

const T0 = '2026-11-28T09:00:00';

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterEach(() => {
  setActiveBanks(null);
});

/** A free set of `exercise` played to its end with right answers; its step and the rows it stored. */
async function playFreeSet(plan: SessionPlan): Promise<{ step: StepOf<'task_set'>; rows: LogicItemRow[]; params: { limits: number[] } }> {
  const repo = new MemoryRepository();
  const c = await SessionController.start({ repo, plan, layout: 'keyboard', now: () => new Date(T0), appVersion: '0.4.0-test', sleep: () => Promise.resolve() });
  c.ackInstruction();
  const step = c.step;
  if (step.kind !== 'task_set') throw new Error(`expected a set, got ${step.kind}`);
  await c.submitTaskSet(step.items.map((i: SetItem) => ({ itemId: i.task.id, given: encodeAnswer(i.task.answer), timeMs: 3000 })));
  const blocks = await repo.listBlocks();
  const params = JSON.parse(blocks[0]?.paramsJson ?? '{}') as { limits: number[] };
  return { step, rows: await repo.listLogicItems(), params };
}

describe('the device of the plan in a set (phone spec §6, Review Focus 2)', () => {
  for (const exercise of ['problems', 'numseries', 'details', 'words'] satisfies LogicExerciseId[]) {
    it(`${exercise}: the phone’s plan stores the phone’s limits and their D_eff; the laptop’s plan the limits without the quarter`, async () => {
      const laptop = await playFreeSet(planFreeSet(exercise, 11));
      const phone = await playFreeSet(onProfile(planFreeSet(exercise, 11), 'mobile'));
      // The limit of the laptop on a first day (0.5.1: pace PACE_MIN, twice the time): a series by its target (60 s), any
      // other task twice its base time.
      const before = (item: SetItem): number =>
        patternOwner(item.task.pattern) === 'numseries' ? seriesLimitMs(targetDifficulty(R0), item.task.difficulty, PACE_MIN) : taskLimitMs(item.task.baseLimitMs, PACE_MIN);
      for (const item of laptop.step.items) expect(item.timeLimitMs, item.task.id).toBe(before(item));
      let longer = 0;
      for (const item of phone.step.items) {
        const input = phoneInput(item.task);
        const typed = input === 'keypad' || input === 'letter';
        if (typed) longer++;
        expect(item.timeLimitMs, item.task.id).toBe(typed ? phoneLimitMs(before(item)) : before(item));
      }
      expect(longer > 0).toBe(exercise === 'problems' || exercise === 'numseries');
      for (const run of [laptop, phone]) {
        const byTask = new Map(run.step.items.map((i) => [`${i.task.pattern}:${String(i.task.seed)}`, i]));
        expect(run.rows).toHaveLength(run.step.items.length);
        for (const row of run.rows) {
          const item = byTask.get(`${row.family}:${String(row.seed)}`);
          expect(row.timeLimitMs).toBe(item?.timeLimitMs);
          expect(row.dEff).toBe(taskEffectiveDifficulty(row.difficulty, item?.task.baseLimitMs ?? 0, row.timeLimitMs ?? 0));
        }
        expect(run.params.limits).toEqual(run.step.items.map((i) => i.timeLimitMs));
      }
    });
  }
});
