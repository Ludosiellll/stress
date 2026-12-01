import { describe, expect, it } from 'vitest';
import { R0, expectedScore, targetDifficulty, updateRating, type Rating } from '../../src/engine/elo';
import { itemEffectiveDifficulty } from '../../src/engine/itemLimit';
import { PACE_MAX_SERIES, PACE_MIN, paceAfterSet, seriesLimitMs, type PaceState } from '../../src/engine/logicPace';
import { mean } from '../../src/engine/stats';
import { generateTrainingItem } from '../../src/modules/numseries/generate';
import { Rand } from './models/learner';

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

/** The learner of elo.sim (spec §4.8, F12): a geom player of strength 1500 whose solving time falls over 600 items. */
const LEARNER_STRENGTH = 1500;
const LEARNER_ITEMS = 600;
const SET_SIZE = 10;
/** Median solving time 12 + 23·e^(−n/200) s, lognormal with σ 0.35. */
const SOLVE_FLOOR_S = 12;
const SOLVE_GAIN_S = 23;
const SOLVE_ITEMS = 200;
const SOLVE_SIGMA = 0.35;
/** Items 301–600. */
const LATE_ITEMS = 300;

interface PlayedSet {
  /** The pace the set was played at. */
  pace: number;
  limitsMs: number[];
  successes: boolean[];
  /** The pace after the set (paceAfterSet). */
  paceAfter: number;
}

/**
 * Sets of 10 geom items as the controller serves them: the set is built at the start, at targetDifficulty(R) of the
 * rating then (generateTrainingItem); each item's limit is seriesLimitMs at the set's pace. The player solves an item with
 * probability expectedScore(1500, D_struct) and needs a lognormal time; a success is solved within the limit. The
 * rating moves by updateRating against D_eff at the limit the item had (itemEffectiveDifficulty, 40 s reference); after
 * the set the pace moves by paceAfterSet with the desired pace and the maximum of number series.
 */
function learner(seed: number): PlayedSet[] {
  const r = new Rand(seed);
  let rating: Rating = { rating: R0, n: 0 };
  // A new exercise starts at PACE_MIN, 60 s a series (0.5.1).
  let pace: PaceState = { pace: PACE_MIN, window: [] };
  const sets: PlayedSet[] = [];
  for (let first = 0; first < LEARNER_ITEMS; first += SET_SIZE) {
    const targetD = targetDifficulty(rating.rating);
    const limitsMs: number[] = [];
    const successes: boolean[] = [];
    for (let n = first; n < first + SET_SIZE; n++) {
      const item = generateTrainingItem('geom', targetD, r.int(0, 0x7fffffff));
      const limitMs = seriesLimitMs(targetD, item.difficulty, pace.pace);
      const solved = r.next() < expectedScore(LEARNER_STRENGTH, item.difficulty);
      const timeMs = 1000 * (SOLVE_FLOOR_S + SOLVE_GAIN_S * Math.exp(-n / SOLVE_ITEMS)) * Math.exp(SOLVE_SIGMA * r.normal());
      const success = solved && timeMs <= limitMs;
      rating = updateRating(rating, itemEffectiveDifficulty({ difficulty: item.difficulty, timeLimitMs: limitMs }), success);
      limitsMs.push(limitMs);
      successes.push(success);
    }
    const next = paceAfterSet(pace, successes, PACE_MAX_SERIES, PACE_MAX_SERIES);
    sets.push({ pace: pace.pace, limitsMs, successes, paceAfter: next.pace });
    pace = next;
  }
  return sets;
}

/**
 * The floor a pace puts under a limit: round100(30 000 · 2^(−pace/4)), at most 30 s from pace 0 (§4.3, §4.10) and above
 * it below pace 0, up to 60 s at PACE_MIN (0.5.1).
 */
const paceFloorMs = (pace: number): number => Math.round((30000 * 2 ** (-pace / 4)) / 100) * 100;

let cached: PlayedSet[][] | null = null;
/** Every set of every seed; each run is simulated once per file. */
const allRuns = (): PlayedSet[][] => (cached ??= SEEDS.map(learner));

describe('number series: the time limit shortens only at high accuracy (numseries-pace, §4.10)', () => {

  // Seeds 1–10 (0.5.1, from pace −4): success over items 301–600 0.743–0.780 (mean 0.765); the pace climbs from −4 to 0
  // over the first 90–140 items and first passes 0 at item 160–220 (the solving time starts above 30 s); 189 rises and
  // 99 falls, ending at pace 3–7; the shortest limit 11.3 s.
  it('success over items 301–600 averages 0.70–0.85 over seeds 1–10', () => {
    const late = allRuns().map((sets) => mean(sets.flatMap((s) => s.successes).slice(LATE_ITEMS).map((x) => (x ? 1 : 0))));
    const success = mean(late);
    expect(success).toBeGreaterThanOrEqual(0.7);
    expect(success).toBeLessThanOrEqual(0.85);
  });

  it('no limit is below the floor of the pace of its set', () => {
    // The first set of a new learner is at PACE_MIN: every series gets 60 s (0.5.1).
    for (const sets of allRuns()) expect(sets[0]?.limitsMs).toEqual(Array<number>(SET_SIZE).fill(60_000));
    for (const [i, sets] of allRuns().entries()) {
      for (const s of sets) {
        for (const limitMs of s.limitsMs) expect(limitMs, `seed ${String(SEEDS[i])}, pace ${String(s.pace)}`).toBeGreaterThanOrEqual(paceFloorMs(s.pace));
      }
    }
  });

  it('every rise of the pace comes at window accuracy ≥ 0.85 over at least 10 items', () => {
    let rises = 0;
    for (const [i, sets] of allRuns().entries()) {
      // The window, kept here on its own: the successes since the last change of the pace (number series always want pace
      // 8, so the pace never falls with the window kept), the last 20 of them.
      let sinceChange: boolean[] = [];
      for (const s of sets) {
        sinceChange = [...sinceChange, ...s.successes];
        if (s.paceAfter > s.pace) {
          rises++;
          const window = sinceChange.slice(-20);
          const label = `seed ${String(SEEDS[i])}, pace ${String(s.pace)}`;
          expect(window.length, label).toBeGreaterThanOrEqual(10);
          expect(window.filter(Boolean).length / window.length, label).toBeGreaterThanOrEqual(0.85);
        }
        if (s.paceAfter !== s.pace) sinceChange = [];
      }
    }
    // The check is not empty: the pace does rise.
    expect(rises).toBeGreaterThan(0);
  });
});
