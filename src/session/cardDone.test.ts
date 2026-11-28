import { describe, expect, it } from 'vitest';
import type { FormDay } from '../engine/dayForm';
import { cardDone, warmupToday, type CardWarmup } from './cardDone';
import type { ExerciseOutcome, TipRef } from './resultModel';

function outcome(over: Partial<ExerciseOutcome> = {}): ExerciseOutcome {
  return {
    exercise: 'szmr',
    identity: 'main',
    variant: 'band1',
    world: 'device',
    key: { value: 286, unit: 'ms', of: null },
    unfinished: false,
    usual: 301,
    verdict: 'better',
    tip: null,
    difficulty: null,
    flags: [],
    details: [],
    mistakes: [],
    parts: 5,
    ...over,
  };
}

const START = '2026-11-27T09:00:00.000Z';
const at = (minutes: number): string => new Date(Date.parse(START) + minutes * 60_000).toISOString();
const card = (over: Partial<Parameters<typeof cardDone>[0]> = {}): ReturnType<typeof cardDone> =>
  cardDone({ part: 'reaction', outcomes: [], warmup: null, startedAt: START, endedAt: at(15), otherCard: null, ...over });
const tip = (id: TipRef['id'], n?: number): TipRef => (n === undefined ? { id } : { id, n });

describe('cardDone: the numbers of the end of the card (spec §7.9)', () => {
  it('the card, its start and the minutes from the start to the end, never less than 1', () => {
    expect(card()).toMatchObject({ part: 'reaction', at: START, minutes: 15, otherCard: null });
    expect(card({ endedAt: at(20.4) }).minutes).toBe(20);
    expect(card({ endedAt: at(20.5) }).minutes).toBe(21);
    expect(card({ endedAt: at(0.2) }).minutes).toBe(1);
    expect(card({ endedAt: START }).minutes).toBe(1);
    // An end before the start (a clock set back) or a date that cannot be read: 1 minute.
    expect(card({ endedAt: at(-5) }).minutes).toBe(1);
    expect(card({ endedAt: 'not a date' }).minutes).toBe(1);
    expect(card({ part: 'logic', otherCard: 'reaction' })).toMatchObject({ part: 'logic', otherCard: 'reaction' });
  });

  it('a continued card: the minutes of its sessions started earlier today and of this one, rounded together (U-R52)', () => {
    expect(card({ earlierMs: 6 * 60_000, endedAt: at(4) }).minutes).toBe(10);
    expect(card({ earlierMs: 0.4 * 60_000, endedAt: at(4.2) }).minutes).toBe(5);
    expect(card({ earlierMs: 0 }).minutes).toBe(15);
    // This session's dates cannot be read or run backwards: the earlier sessions alone, never less than 1.
    expect(card({ earlierMs: 6 * 60_000, endedAt: 'not a date' }).minutes).toBe(6);
    expect(card({ earlierMs: 6 * 60_000, endedAt: at(-5) }).minutes).toBe(6);
    expect(card({ earlierMs: 0, endedAt: at(-5) }).minutes).toBe(1);
  });

  it('one row per result in the order played, the verdict as the outcome has it (rule 7 §7.12); the warm-up first', () => {
    const outcomes = [
      outcome({ exercise: 'szmr', verdict: 'better' }),
      outcome({ exercise: 'gonogo', verdict: null }),
      outcome({ exercise: 'pzmr', identity: 'long_run', verdict: 'first' }),
      outcome({ exercise: 'memory', verdict: 'worse', tip: tip('m_worse') }),
    ];
    const warmup: CardWarmup = { today: null, verdict: 'usual' };
    expect(card({ outcomes, warmup }).rows).toEqual([
      { exercise: 'warmup', identity: 'warmup', verdict: 'usual' },
      { exercise: 'szmr', identity: 'main', verdict: 'better' },
      { exercise: 'gonogo', identity: 'main', verdict: null },
      { exercise: 'pzmr', identity: 'long_run', verdict: 'first' },
      { exercise: 'memory', identity: 'main', verdict: 'worse' },
    ]);
    // Without a warm-up no row for it.
    expect(card({ outcomes }).rows[0]).toEqual({ exercise: 'szmr', identity: 'main', verdict: 'better' });
    expect(card({ warmup: { today: null, verdict: null } }).rows).toEqual([{ exercise: 'warmup', identity: 'warmup', verdict: null }]);
  });

  it('the tip: (1) the tip of the first result «Слабее обычного»', () => {
    const outcomes = [
      outcome({ exercise: 'szmr', verdict: 'usual', tip: tip('r_wrong_key', 5) }),
      outcome({ exercise: 'gonogo', verdict: 'worse', tip: tip('r_slower') }),
      outcome({ exercise: 'memory', verdict: 'worse', tip: tip('m_worse') }),
    ];
    expect(card({ outcomes }).tip).toEqual({ exercise: 'gonogo', ref: { id: 'r_slower' } });
    // A result «Слабее обычного» without a tip gives none: the next rule decides.
    const silent = [outcome({ exercise: 'gonogo', verdict: 'worse', tip: null }), outcome({ exercise: 'szmr', verdict: 'usual', tip: tip('r_early', 2) })];
    expect(card({ outcomes: silent }).tip).toEqual({ exercise: 'szmr', ref: { id: 'r_early', n: 2 } });
  });

  it('the tip: (2) else the tip about errors with the largest N, the earlier one on a tie', () => {
    const outcomes = [
      outcome({ exercise: 'szmr', verdict: 'usual', tip: tip('r_wrong_key', 2) }),
      outcome({ exercise: 'gonogo', verdict: 'better', tip: tip('r_nogo', 4) }),
      outcome({ exercise: 'rdo', verdict: 'first', tip: tip('d_early', 4) }),
      outcome({ exercise: 'schulte', verdict: 'usual', tip: tip('t_extra', 3) }),
    ];
    expect(card({ outcomes }).tip).toEqual({ exercise: 'gonogo', ref: { id: 'r_nogo', n: 4 } });
    // Every rule of §7.4 that names a mistake, with or without a count: misses, a table not finished, the hard rows.
    for (const id of ['r_missed', 'd_early', 'd_bias_early', 'd_bias_late', 't_unfinished', 't_extra', 'm_hard', 'm_positions', 's_timeouts', 's_pattern', 's_scattered'] as const) {
      expect(card({ outcomes: [outcome({ exercise: 'pzmr', verdict: 'usual', tip: tip(id) })] }).tip, id).toEqual({ exercise: 'pzmr', ref: { id } });
    }
    // A count beats a tip without one.
    const counted = [outcome({ exercise: 'rdo', verdict: 'usual', tip: tip('d_bias_late') }), outcome({ exercise: 'pzmr', verdict: 'usual', tip: tip('r_missed', 3) })];
    expect(card({ outcomes: counted }).tip).toEqual({ exercise: 'pzmr', ref: { id: 'r_missed', n: 3 } });
  });

  it('the tip: (3) else none («Хорошая тренировка.»): the verdict tips, «no errors» and a result without a tip are no tip about errors', () => {
    const quiet = ['r_slower', 'r_uneven', 'r_stroop_cost', 'r_switch_cost', 'r_noise_cost', 'r_faster', 'r_one_error', 'r_clean', 'r_few_errors', 'd_worse', 'd_better', 'd_even', 't_slower', 't_faster', 't_no_extra', 't_few_extra', 'm_worse', 'm_better', 'm_good', 's_all_correct'] as const;
    for (const id of quiet) {
      expect(card({ outcomes: [outcome({ verdict: 'usual', tip: tip(id) })] }).tip, id).toBeNull();
    }
    expect(card({ outcomes: [outcome({ verdict: null, tip: null })] }).tip).toBeNull();
    expect(card().tip).toBeNull();
  });
});

describe('warmupToday: today’s warm-up from dayForm (F5)', () => {
  const TODAY = '2026-11-27';
  const day = (iso: string, band: number, rts: number[]): FormDay => ({ day: iso, band, rts });
  const earlier = [day('2026-11-24', 2, [300, 310, 320]), day('2026-11-25', 2, [300, 300, 300]), day('2026-11-26', 2, [290, 300, 310])];

  it('three earlier days on the band: today against the usual one, dayForm’s verdict', () => {
    const w = warmupToday([...earlier, day(TODAY, 2, [300, 300, 300])], TODAY, 2, true);
    expect(w).toEqual({
      today: { ms: 300, usualMs: 300, spreadMs: 0, usualSpreadMs: 10, days: 3, slower: false },
      verdict: 'usual',
    });
    expect(warmupToday([...earlier, day(TODAY, 2, [250, 250])], TODAY, 2, true).verdict).toBe('better');
    const slow = warmupToday([...earlier, day(TODAY, 2, [360, 360])], TODAY, 2, true);
    expect(slow.verdict).toBe('worse');
    expect(slow.today?.slower).toBe(true);
  });

  it('fewer than three earlier days: no «обычно», «Первый результат»; the earlier days in the window and on the band count', () => {
    const two = [
      day('2026-11-25', 2, [300]),
      day('2026-11-26', 2, [300]),
      // Another band, an empty day, a day before the 14 days: none of them counts.
      day('2026-11-20', 3, [300]),
      day('2026-11-21', 2, []),
      day('2026-11-12', 2, [300]),
      day(TODAY, 2, [280]),
    ];
    expect(warmupToday(two, TODAY, 2, true)).toEqual({
      today: { ms: 280, usualMs: null, spreadMs: 0, usualSpreadMs: null, days: 2, slower: false },
      verdict: 'first',
    });
    // Two warm-ups of one earlier day count as one day.
    expect(warmupToday([day('2026-11-26', 2, [300]), day('2026-11-26', 2, [310]), day(TODAY, 2, [280])], TODAY, 2, true).today?.days).toBe(1);
  });

  it('the history could not be read: today’s numbers only, no verdict («Без оценки»)', () => {
    expect(warmupToday([...earlier, day(TODAY, 2, [300, 320])], TODAY, 2, false)).toEqual({
      today: { ms: 310, usualMs: null, spreadMs: expect.closeTo(14.142, 3) as number, usualSpreadMs: null, days: 0, slower: false },
      verdict: null,
    });
  });

  it('no clean hit today (every part counted as failed): no numbers and no verdict', () => {
    expect(warmupToday(earlier, TODAY, 2, true)).toEqual({ today: null, verdict: null });
    expect(warmupToday([], TODAY, 2, false)).toEqual({ today: null, verdict: null });
  });
});
