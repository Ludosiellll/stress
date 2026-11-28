import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { onProfile, planFreeSet, type SessionPlan } from '../engine/planner';
import type { LogicExerciseId } from '../engine/types';
import { encodeAnswer } from '../modules/tasks/answer';
import { setActiveBanks } from '../modules/verbal/source';
import { SessionController } from '../session/controller';
import type { SetItem } from '../session/steps';
import { FIXTURE_BANKS } from '../../tests/fixtures/banks';
import { parseExportBundle, type ExportBundle } from './bundleSchema';
import { exportBundle, rebuildCaches } from './export';
import { importBundle } from './importBundle';
import { MemoryRepository } from './memoryRepository';
import type { Repository } from './repository';

/**
 * The copy between the phone and the laptop (phone spec §7; Review Focus 5) with two repositories: a set played on the
 * phone (typed tasks with the quarter more time) moves to the laptop row for row and reads the same there; a laptop set
 * moves to the phone the same way; one file restored twice adds nothing the second time.
 */

const T0 = '2026-11-28T09:00:00';

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterEach(() => {
  setActiveBanks(null);
});

/** One free set of the plan played to its end with right answers into `repo`. */
async function playSet(repo: Repository, plan: SessionPlan): Promise<void> {
  const c = await SessionController.start({ repo, plan, layout: 'keyboard', now: () => new Date(T0), appVersion: '0.5.0-test', sleep: () => Promise.resolve() });
  c.ackInstruction();
  const step = c.step;
  if (step.kind !== 'task_set') throw new Error(`expected a set, got ${step.kind}`);
  await c.submitTaskSet(step.items.map((i: SetItem) => ({ itemId: i.task.id, given: encodeAnswer(i.task.answer), timeMs: 3000 })));
}

const phonePlan = (exercise: LogicExerciseId, seed: number): SessionPlan => onProfile(planFreeSet(exercise, seed), 'mobile');

async function copyOf(repo: Repository): Promise<ExportBundle> {
  const parsed = parseExportBundle(await exportBundle(repo, '0.5.0-test'));
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.bundle;
}

const byId = <T extends { id: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => a.id.localeCompare(b.id));

describe('the copy between the phone and the laptop (Review Focus 5)', () => {
  it('the phone’s set moves to the laptop row for row: the longer limits, their D_eff and the state of the exercise', async () => {
    const phone = new MemoryRepository();
    await playSet(phone, phonePlan('problems', 11));
    const laptop = new MemoryRepository();
    await playSet(laptop, planFreeSet('mental', 12));
    const laptopItemsBefore = byId(await laptop.listLogicItems());

    const report = await importBundle(laptop, await copyOf(phone));
    expect(report.error).toBeNull();
    expect(report.blocks).toEqual({ imported: 1, skipped: 0, failed: 0 });

    const phoneItems = byId(await phone.listLogicItems());
    const moved = byId(await laptop.listLogicItems()).filter((r) => phoneItems.some((p) => p.id === r.id));
    expect(moved).toEqual(phoneItems);
    // The laptop's own rows are untouched; the state of «Задачи» read from the moved rows is the phone's.
    expect(byId(await laptop.listLogicItems()).filter((r) => !phoneItems.some((p) => p.id === r.id))).toEqual(laptopItemsBefore);
    await rebuildCaches(phone);
    expect((await laptop.getExerciseStates()).problems).toEqual((await phone.getExerciseStates()).problems);
  });

  it('a laptop set moves to the phone the same way', async () => {
    const laptop = new MemoryRepository();
    await playSet(laptop, planFreeSet('percent', 21));
    const phone = new MemoryRepository();
    await playSet(phone, phonePlan('mental', 22));
    const report = await importBundle(phone, await copyOf(laptop));
    expect(report.error).toBeNull();
    const laptopItems = byId(await laptop.listLogicItems());
    expect(byId(await phone.listLogicItems()).filter((r) => laptopItems.some((l) => l.id === r.id))).toEqual(laptopItems);
    await rebuildCaches(laptop);
    expect((await phone.getExerciseStates()).percent).toEqual((await laptop.getExerciseStates()).percent);
  });

  it('one file restored twice adds nothing the second time', async () => {
    const phone = new MemoryRepository();
    await playSet(phone, phonePlan('numseries', 31));
    const copy = await copyOf(phone);
    const laptop = new MemoryRepository();
    const first = await importBundle(laptop, copy);
    expect(first.sessions.imported).toBe(1);
    const once = { sessions: await laptop.listSessions(), blocks: await laptop.listBlocks(), items: await laptop.listLogicItems(), states: await laptop.getExerciseStates() };
    const second = await importBundle(laptop, copy);
    expect(second.sessions).toEqual({ imported: 0, skipped: 1 });
    expect(second.blocks).toEqual({ imported: 0, skipped: 1, failed: 0 });
    expect({ sessions: await laptop.listSessions(), blocks: await laptop.listBlocks(), items: await laptop.listLogicItems(), states: await laptop.getExerciseStates() }).toEqual(once);
  });
});
