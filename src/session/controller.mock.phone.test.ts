import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import { planMock } from '../engine/dayPlan';
import { onProfile, type SessionPlan } from '../engine/planner';
import { setActiveBanks } from '../modules/verbal/source';
import { mockAnswers, type MockKind } from '../testing/sessionPlayers';
import { FIXTURE_BANKS } from '../../tests/fixtures/banks';
import { SessionController } from './controller';
import { MOCK_TIPS } from './wording/mock';

/**
 * The controller words the tips of the test by the device of its plan (phone spec §3.2, §4.12; plan, controller.ts «одна
 * строка»): a phone's plan (profile «mobile») says «Пропустить» in the tip of rule 1, a plan without a profile says what
 * 0.4.0 said; what is stored of the test does not depend on the device.
 */

const T0 = new Date('2026-11-28T09:00:00');
/** 27 right, 13 wrong, the last 10 without an answer: rule 1 (eight or more without an answer) holds. */
const KINDS = (i: number): MockKind => (i < 27 ? 'right' : i < 40 ? 'wrong' : 'none');

beforeEach(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterEach(() => {
  setActiveBanks(null);
});

/** The test of `plan` played to its result: its tips, and what it stored, without the ids. */
async function play(plan: SessionPlan, failAdd = false) {
  const repo = new MemoryRepository();
  if (failAdd) {
    repo.addBlock = () => Promise.reject(new Error('addBlock: disk I/O error'));
  }
  const c = await SessionController.start({ repo, plan, layout: 'keyboard', now: () => T0, appVersion: '0.4.0-test', sleep: () => Promise.resolve() });
  const s = c.step;
  if (s.kind !== 'mock_block') throw new Error(`expected the test, got ${s.kind}`);
  await c.submitMock(mockAnswers(s.items, KINDS), 600_000);
  if (failAdd) {
    if (c.step.kind !== 'save_error') throw new Error(`expected a save error, got ${c.step.kind}`);
    await c.abandonPending();
  }
  const r = c.step;
  if (r.kind !== 'mock_result') throw new Error(`expected the result, got ${r.kind}`);
  const blocks = (await repo.listBlocks()).map((b) => ({ ...b, id: '', sessionId: '' }));
  const items = (await repo.listLogicItems()).map((r) => ({ ...r, id: '', blockId: '' }));
  return { view: r.view, blocks, items };
}

describe('the tips of the test by the device of the plan (§4.12)', () => {
  it('a phone’s plan: the tip of rule 1 names «Пропустить»; the other tips and lines are the laptop’s', async () => {
    const laptop = await play(planMock(0));
    const phone = await play(onProfile(planMock(0), 'mobile'));
    expect(laptop.view.tips[0]).toBe(MOCK_TIPS[1]);
    expect(phone.view.tips[0]).toBe('Не задерживайся: если за полминуты решения нет — нажми „Пропустить“ и иди дальше. Вернёшься в конце.');
    expect(phone.view.tips.slice(1)).toEqual(laptop.view.tips.slice(1));
    expect({ ...phone.view, tips: [] }).toEqual({ ...laptop.view, tips: [] });
  });

  it('a plan marked «desktop» is the laptop’s own: the tips of 0.4.0', async () => {
    const laptop = await play(onProfile(planMock(0), 'desktop'));
    expect(laptop.view.tips[0]).toBe(MOCK_TIPS[1]);
  });

  it('what is stored (the block with its summaryJson and paramsJson, one row per task) does not depend on the device', async () => {
    const laptop = await play(planMock(0));
    const phone = await play(onProfile(planMock(0), 'mobile'));
    expect(laptop.blocks).toHaveLength(1);
    expect(laptop.items).toHaveLength(50);
    expect(phone.blocks).toEqual(laptop.blocks);
    expect(phone.items).toEqual(laptop.items);
  });

  it('a result not saved («Пропустить» after a failed write) is worded for the phone too', async () => {
    const phone = await play(onProfile(planMock(0), 'mobile'), true);
    expect(phone.view.notSaved).toBe(true);
    expect(phone.view.tips[0]).toBe('Не задерживайся: если за полминуты решения нет — нажми „Пропустить“ и иди дальше. Вернёшься в конце.');
    expect(phone.blocks).toEqual([]);
  });
});
