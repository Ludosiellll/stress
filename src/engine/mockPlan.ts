/**
 * «Как на тесте» (spec §5.1, §5.2, §5.4, Р16): the fifty places of the test — which kind of task stands at which place
 * and at which difficulty — its time limit, the twelve places of the e2e scale and the level scale of the score. Data and
 * pure functions: the tasks are built by buildMock (src/modules/mock/compose.ts). The engine keeps the group ids only;
 * the Russian names of the groups live in the wording of the result screen.
 */
import type { PatternId } from './types';

/** The groups of the result (§5.5), one per line of «Итого» in §5.1. */
export type MockGroup = 'problems' | 'words' | 'proverbs' | 'inference' | 'series' | 'details' | 'knowledge';

/** The groups in the order of «Итого» (§5.1): also the order of groups with equal shares on the result screen. */
export const MOCK_GROUPS: readonly MockGroup[] = ['problems', 'words', 'proverbs', 'inference', 'series', 'details', 'knowledge'];

/**
 * A place of the test. `substitute` — a place «вместо фигур»; `patterns[0]` is the main kind and the others its
 * substitutes (pick 'main'), or the families of a series drawn with equal chances (pick 'uniform'). `options` — the
 * number of options a «общий вопрос» must have at this place (4, or 2 for «да / нет»); null elsewhere.
 */
export interface MockSlot {
  slot: number;
  group: MockGroup;
  substitute: boolean;
  patterns: readonly PatternId[];
  pick: 'main' | 'uniform';
  targetD: number;
  options: 2 | 4 | null;
}

const place = (
  slot: number,
  group: MockGroup,
  patterns: readonly PatternId[],
  targetD: number,
  o: Partial<Pick<MockSlot, 'substitute' | 'pick' | 'options'>> = {},
): MockSlot => ({ slot, group, substitute: o.substitute ?? false, patterns, pick: o.pick ?? 'main', targetD, options: o.options ?? null });

const FIGURES = { substitute: true } as const;
const FAMILIES = { pick: 'uniform' } as const;

/** The table of §5.1, place by place. */
export const MOCK_SLOTS: readonly MockSlot[] = [
  place(1, 'knowledge', ['k_fact'], 850, { options: 4 }),
  place(2, 'words', ['v_antonym'], 900),
  place(3, 'words', ['v_odd'], 950),
  place(4, 'knowledge', ['k_fact'], 850, { options: 2 }),
  place(5, 'words', ['v_odd'], 1100),
  place(6, 'words', ['v_antonym'], 1050),
  place(7, 'words', ['v_analogy'], 1000),
  place(8, 'details', ['d_names'], 1000),
  place(9, 'words', ['v_antonym'], 1050),
  place(10, 'problems', ['t_profitcount', 't_price', 't_average'], 1000),
  place(11, 'words', ['v_pair'], 900),
  place(12, 'problems', ['t_price', 'p_direct'], 1050),
  place(13, 'details', ['d_numbers'], 1050),
  place(14, 'words', ['v_antonym'], 1200),
  place(15, 'problems', ['p_smallest'], 950),
  place(16, 'inference', ['l_wordorder'], 950),
  place(17, 'details', ['d_numbers'], 1150, FIGURES),
  place(18, 'problems', ['t_parts', 't_motion'], 1050),
  place(19, 'words', ['v_pair'], 1050),
  place(20, 'inference', ['l_wordorder'], 1100),
  place(21, 'proverbs', ['pr_two'], 1100),
  place(22, 'series', ['arith', 'addsub', 'alt'], 1000, FAMILIES),
  place(23, 'knowledge', ['k_fact'], 1000, { options: 4 }),
  place(24, 'inference', ['l_cat'], 1100),
  place(25, 'problems', ['p_rate', 't_motion', 't_towards'], 1150),
  place(26, 'inference', ['l_order'], 950),
  place(27, 'problems', ['t_price', 'p_direct', 't_units'], 1180),
  place(28, 'words', ['v_pair'], 1050),
  place(29, 'series', ['geom', 'second', 'fib'], 1200, { ...FIGURES, ...FAMILIES }),
  place(30, 'inference', ['l_rel'], 1150),
  place(31, 'problems', ['p_discount', 'p_of', 'p_what'], 1250),
  place(32, 'details', ['d_names'], 1200, FIGURES),
  place(33, 'problems', ['t_peritem', 't_chase'], 1250),
  place(34, 'proverbs', ['pr_pair'], 1000),
  place(35, 'words', ['v_pair'], 1200),
  place(36, 'proverbs', ['pr_pair'], 1150),
  place(37, 'problems', ['t_margin', 't_work'], 1450),
  place(38, 'words', ['v_pair'], 1200),
  place(39, 'problems', ['t_price', 't_mixture'], 1280),
  place(40, 'series', ['s_replace'], 1150),
  place(41, 'words', ['v_pair'], 1200),
  place(42, 'problems', ['t_units', 't_age'], 1100),
  place(43, 'proverbs', ['pr_pair'], 1150),
  place(44, 'problems', ['p_whole', 'p_reverse'], 1300),
  place(45, 'series', ['s_replace'], 1300),
  place(46, 'problems', ['t_split', 'p_inverse'], 1450),
  place(47, 'proverbs', ['pr_two'], 1250),
  place(48, 'proverbs', ['pr_pair'], 1300),
  place(49, 'series', ['linrec', 'opcycle', 'powers'], 1400, { ...FIGURES, ...FAMILIES }),
  place(50, 'problems', ['t_twocond', 't_average'], 1500),
];

/** The common limit of the test: 15 minutes from the first task, by the wall clock (§5.3). */
export const MOCK_LIMIT_MS = 900_000;
/** The places of the e2e scale (§5.2): every answer format once — four, five, two and three options, a number, pairs, two phrases of five, a series, a fraction. */
export const MOCK_E2E_SLOTS: readonly number[] = [1, 2, 4, 10, 11, 13, 15, 16, 21, 22, 24, 45];
/** The goal: a score of 25 and more, the lowest score of «выше среднего» (§5.4). */
export const MOCK_GOAL = 25;

const ALL_SLOTS: readonly number[] = MOCK_SLOTS.map((s) => s.slot);
/** The shortest limit under the e2e scale. */
const E2E_MIN_LIMIT_MS = 60_000;
/** The lowest score of the levels 2, 3, 4 and 5 (§5.4): 13 and less is level 1. */
const LEVEL_FROM: readonly number[] = [14, 19, MOCK_GOAL, 30];

/** The places of a test at this scale: all fifty at 1, the twelve of MOCK_E2E_SLOTS below it. */
export function mockSlotNumbers(scale: number): readonly number[] {
  return scale < 1 ? MOCK_E2E_SLOTS : ALL_SLOTS;
}

/** The limit of a test at this scale: MOCK_LIMIT_MS at 1, max(60 000, round(900 000 · scale)) below it. */
export function mockLimitMs(scale: number): number {
  return scale < 1 ? Math.max(E2E_MIN_LIMIT_MS, Math.round(MOCK_LIMIT_MS * scale)) : MOCK_LIMIT_MS;
}

/**
 * The level of a score of the fifty (§5.4): 1 — 13 and less («низкий»), 2 — 14–18, 3 — 19–24, 4 — 25–29, 5 — 30 and
 * more («высокий»). RangeError for a score that is not a whole number from 0 to 50.
 */
export function mockLevel(score: number): 1 | 2 | 3 | 4 | 5 {
  if (!Number.isInteger(score) || score < 0 || score > ALL_SLOTS.length) {
    throw new RangeError(`mockLevel: a score is a whole number from 0 to ${String(ALL_SLOTS.length)}, got ${String(score)}`);
  }
  return (1 + LEVEL_FROM.filter((from) => score >= from).length) as 1 | 2 | 3 | 4 | 5;
}

/**
 * The level of `score` correct of `total` tasks: the level of round(score · 50 / total), so a test of the e2e scale reads
 * on the scale of the fifty (§5.4). RangeError for a total that is not a positive whole number, or a score that is not a
 * whole number from 0 to total.
 */
export function mockLevelOf(score: number, total: number): 1 | 2 | 3 | 4 | 5 {
  if (!Number.isInteger(total) || total < 1) throw new RangeError(`mockLevelOf: a total is a positive whole number, got ${String(total)}`);
  if (!Number.isInteger(score) || score < 0 || score > total) {
    throw new RangeError(`mockLevelOf: a score is a whole number from 0 to ${String(total)}, got ${String(score)}`);
  }
  return mockLevel(Math.round((score * ALL_SLOTS.length) / total));
}
