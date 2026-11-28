import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashString } from '../../engine/rng';
import { patternOwner } from '../../engine/types';
import { buildMock } from '../../modules/mock/compose';
import { generateTask } from '../../modules/tasks/select';
import type { TaskItem } from '../../modules/tasks/types';
import { setActiveBanks } from '../../modules/verbal/source';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { asksFirst } from './TaskSetPhone';

/** One rule, «the question above its statements», for the set and the test on the phone (review A4, Minor 3). */

beforeAll(() => {
  setActiveBanks(FIXTURE_BANKS);
});
afterAll(() => {
  setActiveBanks(null);
});

describe('asksFirst', () => {
  it('the conclusions with statements, in the test (exercise mock) as in a set; nothing else', () => {
    const fifty: TaskItem[] = buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [] });
    const withStatements = (t: TaskItem): boolean => t.prompt.kind === 'choice' && t.prompt.context.length > 0;
    const conclusions = fifty.filter((t) => patternOwner(t.pattern) === 'inference' && withStatements(t));
    expect(conclusions.length).toBeGreaterThan(0);
    for (const t of fifty) expect(asksFirst(t), t.id).toBe(conclusions.includes(t));
    // A task of a set of «Логические выводы» keeps its rule.
    expect(asksFirst({ ...conclusions[0], exercise: 'inference' } as TaskItem)).toBe(true);
    // A number task of a set never does.
    expect(asksFirst(generateTask('t_towards', 1, 1100))).toBe(false);
  });
});
