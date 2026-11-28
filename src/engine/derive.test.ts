import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isPlateau, savedLevel } from './adaptive';
import {
  MODULE_IDS,
  defaultModuleState,
  deriveModuleStates,
  deriveRatings,
  isCleanBlock,
  isCountedSession,
  movesLevel,
  sessionEndPoints,
  storedBand,
} from './derive';
import { R0, updateRating, type Rating } from './elo';
import { effectiveDifficulty } from './itemLimit';
import { L_NORM } from './planner';
import { ALL_PATTERN_IDS, patternOwner, type BlockFlag, type BlockModuleId, type FamilyId, type SessionKind } from './types';

interface S {
  id: string;
  startedAt: string;
  kind: SessionKind;
}
interface B {
  sessionId: string;
  module: BlockModuleId;
  lAfter: number;
  flags: BlockFlag[];
  startedAt: string;
  paramsJson: string;
}

const day = (d: number, hh = 8, mm = 0): string =>
  `2026-10-${String(d).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00.000Z`;
const ses = (id: string, startedAt: string, kind: SessionKind = 'training'): S => ({ id, startedAt, kind });
/** A block of the load-band rules by default (a numeric band, Р9): its level counts as recorded. */
const blk = (sessionId: string, module: BlockModuleId, lAfter: number, startedAt: string, flags: BlockFlag[] = [], paramsJson = '{"band":0}'): B => ({
  sessionId,
  module,
  lAfter,
  flags,
  startedAt,
  paramsJson,
});
/** A block from before the load bands: no band in its params. */
const OLD = '{"windowMs":300}';

describe('isCountedSession', () => {
  it('counts training, free and «Счёт и логика» sessions, never diagnostics or «Как на тесте» (spec §10.1)', () => {
    expect(isCountedSession('training')).toBe(true);
    expect(isCountedSession('free')).toBe(true);
    expect(isCountedSession('logic')).toBe(true);
    expect(isCountedSession('diagnostic')).toBe(false);
    expect(isCountedSession('mock')).toBe(false);
  });
});

describe('deriveModuleStates', () => {
  it('returns defaults for every module of the catalogue without history', () => {
    const states = deriveModuleStates([], []);
    expect(Object.keys(states)).toEqual([...MODULE_IDS]);
    for (const m of MODULE_IDS) {
      expect(states[m]).toEqual({
        module: m,
        lSaved: 0,
        sessionEndLevels: [],
        savedHistory: [],
        plateau: false,
        lastTrainedAt: null,
        lifetimeBlocks: 0,
      });
      expect(states[m]).toEqual(defaultModuleState(m));
    }
  });

  it('derive handles unfinished session', () => {
    // Sessions carry no endedAt here at all: an unfinished session counts like any other.
    const states = deriveModuleStates([ses('s1', day(1))], [blk('s1', 'pzmr', 4, day(1, 8, 1)), blk('s1', 'pzmr', 5, day(1, 8, 3))]);
    expect(states.pzmr.sessionEndLevels).toEqual([5]);
    expect(states.pzmr.lSaved).toBe(5);
    expect(states.pzmr.lifetimeBlocks).toBe(2);
    expect(states.pzmr.lastTrainedAt).toBe(day(1, 8, 3));
  });

  it('takes the last clean block by startedAt, whatever the input order', () => {
    const states = deriveModuleStates(
      [ses('s2', day(2)), ses('s1', day(1))],
      [
        blk('s2', 'szmr', 7, day(2, 8, 9)),
        blk('s1', 'szmr', 3, day(1, 8, 9)),
        blk('s2', 'szmr', 6, day(2, 8, 1)),
        blk('s1', 'szmr', 2, day(1, 8, 1)),
      ],
    );
    expect(states.szmr.sessionEndLevels).toEqual([3, 7]);
    expect(states.szmr.savedHistory).toEqual([3, 5]);
    expect(states.szmr.lastTrainedAt).toBe(day(2, 8, 9));
  });

  it('skips fatigued and timing_unreliable blocks for end levels but counts them in lifetime and lastTrainedAt', () => {
    const states = deriveModuleStates(
      [ses('s1', day(1)), ses('s2', day(2))],
      [
        blk('s1', 'gonogo', 3, day(1, 8, 1), ['calibration']),
        blk('s1', 'gonogo', 9, day(1, 8, 2), ['fatigued']),
        blk('s1', 'gonogo', 8, day(1, 8, 3), ['timing_unreliable']),
        blk('s2', 'gonogo', 1, day(2, 8, 1), ['fatigued', 'calibration']),
      ],
    );
    expect(states.gonogo.sessionEndLevels).toEqual([3]);
    expect(states.gonogo.savedHistory).toEqual([3]);
    expect(states.gonogo.lSaved).toBe(3);
    expect(states.gonogo.lifetimeBlocks).toBe(4);
    expect(states.gonogo.lastTrainedAt).toBe(day(2, 8, 1));
  });

  it('skips overload blocks for end levels and lastTrainedAt but counts them in lifetime (W2-R40)', () => {
    const states = deriveModuleStates(
      [ses('s1', day(1)), ses('s2', day(2))],
      [
        blk('s1', 'szmr', 6, day(1, 8, 1)),
        blk('s1', 'szmr', 11, day(1, 8, 2), ['overload']),
        // s2 plays the module only in overload blocks (a finisher): no end level and no training date for s2.
        blk('s2', 'szmr', 14, day(2, 8, 1), ['overload']),
        blk('s2', 'szmr', 15, day(2, 8, 2), ['overload']),
      ],
    );
    expect(states.szmr.sessionEndLevels).toEqual([6]);
    expect(states.szmr.savedHistory).toEqual([6]);
    expect(states.szmr.lSaved).toBe(6);
    expect(states.szmr.lifetimeBlocks).toBe(4);
    expect(states.szmr.lastTrainedAt).toBe(day(1, 8, 1));
  });

  it('warm-up blocks are like overload blocks for L_saved and lastTrainedAt but count in lifetimeBlocks', () => {
    const states = deriveModuleStates(
      [ses('s1', day(1)), ses('s2', day(2))],
      [
        blk('s1', 'pzmr', 5, day(1, 8, 1), ['warmup']),
        blk('s1', 'pzmr', 7, day(1, 8, 5)),
        // s2 plays ПЗМР only in the warm-up: no end level and no training date for s2.
        blk('s2', 'pzmr', 6, day(2, 8, 1), ['warmup']),
        blk('s2', 'pzmr', 6, day(2, 8, 2), ['warmup']),
      ],
    );
    expect(states.pzmr.sessionEndLevels).toEqual([7]);
    expect(states.pzmr.lSaved).toBe(7);
    expect(states.pzmr.lifetimeBlocks).toBe(4);
    expect(states.pzmr.lastTrainedAt).toBe(day(1, 8, 5));
    expect(isCleanBlock(['warmup'])).toBe(false);
  });

  it('test-format runs are like warm-ups: out of L_saved and lastTrainedAt, in lifetimeBlocks (F4)', () => {
    const states = deriveModuleStates(
      [ses('s1', day(1)), ses('s2', day(2))],
      [
        blk('s1', 'szmr', 4, day(1, 8, 1)),
        // A run keeps the level it was played at (L_saved), whatever its lAfter says; s2 has nothing else of СЗМР.
        blk('s2', 'szmr', 9, day(2, 8, 1), ['test_format']),
      ],
    );
    expect(states.szmr.sessionEndLevels).toEqual([4]);
    expect(states.szmr.lSaved).toBe(4);
    expect(states.szmr.lifetimeBlocks).toBe(2);
    expect(states.szmr.lastTrainedAt).toBe(day(1, 8, 1));
    expect(isCleanBlock(['test_format'])).toBe(false);
  });

  it('a block counted as 0 after Esc is the end level and the training date like any block (F11, T-R10)', () => {
    const states = deriveModuleStates(
      [ses('s1', day(1)), ses('s2', day(2))],
      [blk('s1', 'szmr', 6, day(1, 8, 1)), blk('s2', 'szmr', 7, day(2, 8, 1)), blk('s2', 'szmr', 5, day(2, 8, 5), ['discarded'])],
    );
    expect(states.szmr.sessionEndLevels).toEqual([6, 5]);
    expect(states.szmr.lastTrainedAt).toBe(day(2, 8, 5));
    expect(isCleanBlock(['discarded'])).toBe(true);
    expect(movesLevel(['discarded'])).toBe(true);
    // A counted Esc in a warm-up or a run keeps it out like the flag it was played with.
    expect(movesLevel(['warmup', 'discarded'])).toBe(false);
  });

  it('a module played only in overload blocks counts its blocks but has no training date (W2-R40)', () => {
    const states = deriveModuleStates([ses('s1', day(1))], [blk('s1', 'taskswitch', 13, day(1, 8, 1), ['overload'])]);
    expect(states.taskswitch.lifetimeBlocks).toBe(1);
    expect(states.taskswitch.lastTrainedAt).toBeNull();
  });

  it('isCleanBlock: a block without fatigued, timing_unreliable, overload or warmup', () => {
    expect(isCleanBlock([])).toBe(true);
    expect(isCleanBlock(['calibration'])).toBe(true);
    for (const f of ['fatigued', 'timing_unreliable', 'overload', 'warmup'] as const) expect(isCleanBlock(['calibration', f])).toBe(false);
  });

  it('movesLevel: overload, warm-up and test-format blocks never move the level; the other flags do not matter (T-R38)', () => {
    expect(movesLevel([])).toBe(true);
    for (const f of ['calibration', 'fatigued', 'timing_unreliable'] as const) expect(movesLevel([f])).toBe(true);
    for (const f of ['overload', 'warmup', 'test_format'] as const) expect(movesLevel(['calibration', f])).toBe(false);
  });

  it('ignores diagnostic sessions and blocks of unknown sessions; free sessions count', () => {
    const states = deriveModuleStates(
      [ses('d', day(3), 'diagnostic'), ses('f', day(2), 'free'), ses('t', day(1))],
      [
        blk('t', 'rdo', 2, day(1, 8, 1)),
        blk('f', 'rdo', 4, day(2, 8, 1)),
        blk('d', 'rdo', 20, day(3, 8, 1)),
        blk('ghost', 'rdo', 30, day(4, 8, 1)),
        blk('d', 'gorbov', 20, day(3, 8, 2)),
      ],
    );
    expect(states.rdo.sessionEndLevels).toEqual([2, 4]);
    expect(states.rdo.lifetimeBlocks).toBe(2);
    expect(states.rdo.lastTrainedAt).toBe(day(2, 8, 1));
    expect(states.gorbov).toEqual(defaultModuleState('gorbov'));
  });

  it('skips blocks whose module is no ModuleId: sets of the new exercises and «Как на тесте» (spec §10.1)', () => {
    const sessions = [ses('l', day(1), 'logic'), ses('t', day(2)), ses('m', day(3), 'mock')];
    const reaction = [blk('t', 'rdo', 3, day(2, 8, 1)), blk('l', 'numseries', 0, day(1, 8, 5))];
    const others: B[] = (['mental', 'written', 'percent', 'problems', 'words', 'proverbs', 'inference', 'details', 'mock'] as const).map((m, i) =>
      blk(i < 4 ? 'l' : 't', m, 7, day(i < 4 ? 1 : 2, 9, i)),
    );
    others.push(blk('m', 'mock', 0, day(3, 8, 1)));
    const all = [...others.slice(0, 5), ...reaction, ...others.slice(5)];
    const states = deriveModuleStates(sessions, all);
    expect(Object.keys(states)).toEqual([...MODULE_IDS]);
    expect(states).toEqual(deriveModuleStates(sessions, reaction));
    // A number-series set of a «Счёт и логика» session counts for the module like any counted block.
    expect(states.numseries).toEqual({ ...defaultModuleState('numseries'), lifetimeBlocks: 1, lastTrainedAt: day(1, 8, 5) });
    expect(states.rdo.sessionEndLevels).toEqual([3]);
    const points = sessionEndPoints(sessions, all);
    expect(Object.keys(points)).toEqual([...MODULE_IDS]);
    expect(points).toEqual(sessionEndPoints(sessions, reaction));
  });

  it('keeps modules independent and skips sessions without the module', () => {
    const states = deriveModuleStates(
      [ses('s1', day(1)), ses('s2', day(2)), ses('s3', day(3))],
      [blk('s1', 'schulte', 1, day(1, 9)), blk('s2', 'gorbov', 3, day(2, 9)), blk('s3', 'schulte', 2, day(3, 9))],
    );
    expect(states.schulte.sessionEndLevels).toEqual([1, 2]);
    expect(states.gorbov.sessionEndLevels).toEqual([3]);
    expect(states.gorbov.lifetimeBlocks).toBe(1);
  });

  it('orders by instant, not by text, when offsets differ', () => {
    // 10:00+03:00 is 07:00Z, before 08:00Z.
    const states = deriveModuleStates(
      [ses('late', day(1, 8)), ses('early', '2026-10-01T10:00:00.000+03:00')],
      [blk('late', 'pzmr', 9, day(1, 8, 5)), blk('early', 'pzmr', 1, '2026-10-01T10:05:00.000+03:00')],
    );
    expect(states.pzmr.sessionEndLevels).toEqual([1, 9]);
    expect(states.pzmr.lastTrainedAt).toBe(day(1, 8, 5));
  });

  it('falls back to text order for unparseable dates and keeps input order on ties', () => {
    const states = deriveModuleStates(
      [ses('b', 'zzz'), ses('a', 'aaa')],
      [blk('b', 'pzmr', 2, 'x'), blk('a', 'pzmr', 1, 'x'), blk('a', 'pzmr', 3, 'x')],
    );
    expect(states.pzmr.sessionEndLevels).toEqual([3, 2]);
    expect(states.pzmr.lastTrainedAt).toBe('x');

    const three = deriveModuleStates(
      [ses('m', 'mmm'), ses('z', 'zzz'), ses('a', 'aaa'), ses('d', day(1))],
      [blk('m', 'rdo', 2, day(1)), blk('z', 'rdo', 3, day(1)), blk('a', 'rdo', 1, day(1)), blk('d', 'rdo', 0, day(1))],
    );
    // Text order: '2026-…' < 'aaa' < 'mmm' < 'zzz'.
    expect(three.rdo.sessionEndLevels).toEqual([0, 1, 2, 3]);
  });

  it('flags a plateau after 5 sessions without a new maximum', () => {
    const sessions = [1, 2, 3, 4, 5, 6].map((d) => ses(`s${String(d)}`, day(d)));
    const blocks = sessions.map((s) => blk(s.id, 'gorbov', 5, s.startedAt));
    expect(deriveModuleStates(sessions.slice(0, 5), blocks.slice(0, 5)).gorbov.plateau).toBe(false);
    expect(deriveModuleStates(sessions, blocks).gorbov.plateau).toBe(true);
  });

  it('number series have no level: no end levels and never a plateau, but blocks and dates still count (M9)', () => {
    const sessions = [1, 2, 3, 4, 5, 6, 7].map((d) => ses(`s${String(d)}`, day(d)));
    const blocks = sessions.map((s) => blk(s.id, 'numseries', 0, s.startedAt));
    expect(deriveModuleStates(sessions, blocks).numseries).toEqual({
      ...defaultModuleState('numseries'),
      lifetimeBlocks: 7,
      lastTrainedAt: day(7),
    });
  });

  it('savedHistory, lSaved and plateau agree with savedLevel and isPlateau', () => {
    const flagArb = fc.subarray<BlockFlag>(['fatigued', 'timing_unreliable', 'calibration']);
    const sessionArb = fc.array(fc.record({ lAfter: fc.integer({ min: 0, max: 40 }), flags: flagArb }), { minLength: 1, maxLength: 4 });
    fc.assert(
      fc.property(fc.array(sessionArb, { maxLength: 15 }), (plan) => {
        const sessions = plan.map((_, i) => ses(`s${String(i)}`, day(1 + i)));
        const blocks = plan.flatMap((bs, i) => bs.map((b, j) => blk(`s${String(i)}`, 'pzmr', b.lAfter, day(1 + i, 9, j), b.flags)));
        const ends = plan.flatMap((bs) => {
          const clean = bs.filter((b) => !b.flags.includes('fatigued') && !b.flags.includes('timing_unreliable'));
          const last = clean.at(-1);
          return last ? [last.lAfter] : [];
        });
        const st = deriveModuleStates(sessions, blocks).pzmr;
        expect(st.sessionEndLevels).toEqual(ends);
        expect(st.savedHistory).toEqual(ends.map((_, i) => savedLevel(ends.slice(0, i + 1))));
        expect(st.lSaved).toBe(savedLevel(ends));
        expect(st.plateau).toBe(isPlateau(st.savedHistory));
        expect(st.lifetimeBlocks).toBe(blocks.length);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('old levels after the load bands (F3, Р9, spec §3.1.6)', () => {
  it('blocks without a band count as the old level rule', () => {
    const sessions = [ses('s1', day(1)), ses('s2', day(2)), ses('r1', day(3)), ses('r2', day(4)), ses('x', day(5))];
    const states = deriveModuleStates(sessions, [
      blk('s1', 'pzmr', 16, day(1, 8, 1), [], OLD),
      blk('s2', 'pzmr', 17, day(2, 8, 1), [], '{"band":4}'),
      // РДО has no bands: an old level stays as it is.
      blk('r1', 'rdo', 16, day(3, 8, 1), [], OLD),
      // Unreadable params: the old rule.
      blk('x', 'szmr', 12, day(5, 8, 1), [], 'not json'),
    ]);
    expect(states.pzmr.sessionEndLevels).toEqual([8, 17]);
    expect(states.pzmr.lSaved).toBe(12.5);
    expect(states.rdo.sessionEndLevels).toEqual([16]);
    expect(states.rdo.lSaved).toBe(16);
    expect(states.szmr.sessionEndLevels).toEqual([8]);
    // Only the first session alone: L_saved 16 → 8.
    expect(deriveModuleStates(sessions.slice(0, 1), [blk('s1', 'pzmr', 16, day(1, 8, 1), [], OLD)]).pzmr.lSaved).toBe(8);
    // A level below the new L_norm is not raised.
    expect(deriveModuleStates(sessions.slice(0, 1), [blk('s1', 'pzmr', 5, day(1, 8, 1), [], OLD)]).pzmr.lSaved).toBe(5);
  });

  it('memory levels of 0.2.0 count as recorded: one level then and now, and every old level lies below L_norm 21 (F13)', () => {
    // 0.2.0 played every mode at one level, digits 4 + ⌊L/3⌋ long as now; 6 rows scored by the exact ones held a player
    // near L 9, the 10 rows scored by positions take one to 15–20 (spec §8.5), so an old level is never above the new one.
    const OLD_MEMORY = '{"mode":"card","length":8,"itemMs":540,"gapMs":135,"trials":6}';
    const sessions = [ses('s1', day(1)), ses('s2', day(2))];
    const states = deriveModuleStates(sessions, [
      blk('s1', 'memory', 12.5, day(1, 8, 1), [], OLD_MEMORY),
      blk('s2', 'memory', 13, day(2, 8, 1), [], '{"mode":"card3x3","length":9,"exposureMs":10000,"rows":3,"sound":false,"trials":10}'),
    ]);
    expect(states.memory.sessionEndLevels).toEqual([12.5, 13]);
    expect(states.memory.lSaved).toBe(12.75);
    expect(L_NORM.memory).toBe(21);
  });

  it('a band of the wrong type is no band; the end block of the session decides', () => {
    const sessions = [ses('s1', day(1)), ses('s2', day(2)), ses('s3', day(3))];
    const states = deriveModuleStates(sessions, [
      blk('s1', 'gonogo', 15, day(1, 8, 1), [], '{"band":"3"}'),
      blk('s2', 'gonogo', 15, day(2, 8, 1), [], '{"band":-1}'),
      // An early block of s3 with a band, the end block without: the old rule.
      blk('s3', 'gonogo', 14, day(3, 8, 1), [], '{"band":3}'),
      blk('s3', 'gonogo', 15, day(3, 8, 2), [], OLD),
    ]);
    expect(states.gonogo.sessionEndLevels).toEqual([8, 8, 8]);
  });

  it('sessionEndPoints keeps the recorded levels and marks the load rule', () => {
    const sessions = [ses('s1', day(1)), ses('s2', day(2)), ses('d', day(3), 'diagnostic')];
    const points = sessionEndPoints(sessions, [
      blk('s2', 'pzmr', 17, day(2, 8, 1), [], '{"band":4}'),
      blk('s1', 'pzmr', 16, day(1, 8, 1), [], OLD),
      blk('s1', 'pzmr', 18, day(1, 8, 2), ['fatigued'], OLD),
      blk('d', 'pzmr', 30, day(3, 8, 1), [], '{"band":7}'),
      blk('s1', 'numseries', 0, day(1, 8, 3)),
    ]);
    expect(points.pzmr).toEqual([
      { level: 16, loadRule: false },
      { level: 17, loadRule: true },
    ]);
    expect(points.numseries).toEqual([]);
    expect(Object.keys(points)).toEqual([...MODULE_IDS]);
  });

  it('plateau counts only load-rule points: capped old levels never make a plateau on the upgrade day (T-R13)', () => {
    const old = [1, 2, 3, 4, 5, 6, 7].map((d) => ses(`o${String(d)}`, day(d)));
    const oldBlocks = old.map((s) => blk(s.id, 'pzmr', 16, s.startedAt, [], OLD));
    // Seven old sessions at 16: all capped at 8, which would be 6 sessions without a new maximum.
    expect(deriveModuleStates(old, oldBlocks).pzmr).toMatchObject({ lSaved: 8, plateau: false });
    const fresh = [10, 11, 12, 13, 14, 15].map((d) => ses(`n${String(d)}`, day(d)));
    const freshBlocks = fresh.map((s) => blk(s.id, 'pzmr', 8, s.startedAt));
    // The upgrade day: one load-rule session.
    expect(deriveModuleStates([...old, ...fresh.slice(0, 1)], [...oldBlocks, ...freshBlocks.slice(0, 1)]).pzmr.plateau).toBe(false);
    // Five load-rule sessions are the first maximum and four after it: no plateau yet. The sixth is the fifth without
    // a new maximum: a plateau again.
    expect(deriveModuleStates([...old, ...fresh.slice(0, 5)], [...oldBlocks, ...freshBlocks.slice(0, 5)]).pzmr.plateau).toBe(false);
    expect(deriveModuleStates([...old, ...fresh], [...oldBlocks, ...freshBlocks]).pzmr.plateau).toBe(true);
    // Modules without bands keep the plateau over every session (old params or not).
    const gorbov = old.slice(0, 6).map((s) => blk(s.id, 'gorbov', 5, s.startedAt, [], OLD));
    expect(deriveModuleStates(old.slice(0, 6), gorbov).gorbov.plateau).toBe(true);
  });

  it('property: the plateau is isPlateau of the saved levels at the load-rule points, old points mixed in (T-R13)', () => {
    const pointArb = fc.record({ level: fc.integer({ min: 0, max: 30 }), loadRule: fc.boolean() });
    fc.assert(
      fc.property(fc.array(pointArb, { maxLength: 15 }), (plan) => {
        const sessions = plan.map((_, i) => ses(`s${String(i)}`, day(1 + i)));
        const blocks = plan.map((p, i) => blk(`s${String(i)}`, 'pzmr', p.level, day(1 + i), [], p.loadRule ? '{"band":0}' : OLD));
        const ends = plan.map((p) => (p.loadRule ? p.level : Math.min(p.level, L_NORM.pzmr)));
        const saved = ends.map((_, i) => savedLevel(ends.slice(0, i + 1)));
        const st = deriveModuleStates(sessions, blocks).pzmr;
        expect(st.savedHistory).toEqual(saved);
        expect(st.plateau).toBe(isPlateau(saved.filter((_, i) => plan[i]?.loadRule)));
      }),
      { numRuns: 1000 },
    );
  });

  it('storedBand: a whole number from 0, else null', () => {
    expect(storedBand('{"band":0}')).toBe(0);
    expect(storedBand('{"band":4,"windowMs":300}')).toBe(4);
    for (const text of ['{"windowMs":300}', '{"band":"3"}', '{"band":-1}', '{"band":1.5}', '{"band":null}', 'not json', '[1]', 'null']) {
      expect(storedBand(text), text).toBeNull();
    }
  });
});

describe('deriveRatings', () => {
  const FAMS: readonly FamilyId[] = ['arith', 'geom', 'second', 'alt', 'fib', 'linrec', 'powers', 'opcycle'];

  it('is empty without items', () => {
    expect(deriveRatings([])).toEqual(new Map());
  });

  it('counts success only when correct within 40 s for rows without a limit', () => {
    const start: Rating = { rating: R0, n: 0 };
    const at = (correct: boolean, timeMs: number) =>
      deriveRatings([{ family: 'geom', difficulty: 900, correct, timeMs, timeLimitMs: null }]).get('geom');
    expect(at(true, 40000)).toEqual(updateRating(start, 900, true));
    expect(at(true, 40000.5)).toEqual(updateRating(start, 900, false));
    expect(at(false, 1000)).toEqual(updateRating(start, 900, false));
  });

  it('deriveRatings uses the stored limit and the effective difficulty', () => {
    const start: Rating = { rating: R0, n: 0 };
    const dEff = effectiveDifficulty(950, 11900);
    const at = (timeMs: number) =>
      deriveRatings([{ family: 'arith', difficulty: 950, correct: true, timeMs, timeLimitMs: 11900 }]).get('arith');
    expect(at(11000)).toEqual(updateRating(start, dEff, true));
    expect(at(11900)).toEqual(updateRating(start, dEff, true));
    expect(at(12000)).toEqual(updateRating(start, dEff, false));
  });

  it('rates the series families and the error in a series only: every other pattern is skipped (spec §10.7)', () => {
    const base = { difficulty: 900, correct: true, timeMs: 5000, timeLimitMs: 20_000 } as const;
    for (const p of ALL_PATTERN_IDS) {
      const ratings = deriveRatings([{ ...base, family: p }]);
      expect([...ratings.keys()], p).toEqual(patternOwner(p) === 'numseries' ? [p] : []);
    }
    const others = (['m_addsub', 'p_of', 'v_odd', 'k_fact', 'l_cat', 'd_numbers'] as const).map((p) => ({ ...base, family: p, correct: false }));
    const series = [{ ...base, family: 's_replace' }, { ...base, family: 'letters', correct: false }] as const;
    const ratings = deriveRatings([...others, ...series, ...others]);
    expect([...ratings.keys()]).toEqual(['s_replace', 'letters']);
    expect(ratings).toEqual(deriveRatings(series));
    const start: Rating = { rating: R0, n: 0 };
    expect(ratings.get('s_replace')).toEqual(updateRating(start, effectiveDifficulty(900, 20_000), true));
    expect(ratings.get('letters')).toEqual(updateRating(start, effectiveDifficulty(900, 20_000), false));
  });

  it('a 0.4.0 row moves by its stored D_eff; a row without one by the D_eff of its limit, as before', () => {
    const start: Rating = { rating: R0, n: 0 };
    const row = { family: 's_replace', difficulty: 950, correct: true, timeMs: 9000, timeLimitMs: 11_900 } as const;
    expect(deriveRatings([{ ...row, dEff: 1234.5 }]).get('s_replace')).toEqual(updateRating(start, 1234.5, true));
    const old = updateRating(start, effectiveDifficulty(950, 11_900), true);
    expect(deriveRatings([{ ...row, dEff: null }]).get('s_replace')).toEqual(old);
    expect(deriveRatings([row]).get('s_replace')).toEqual(old);
    // The success rule is the stored limit's either way.
    expect(deriveRatings([{ ...row, dEff: 1234.5, timeMs: 12_000 }]).get('s_replace')).toEqual(updateRating(start, 1234.5, false));
  });

  it('rebuild gives W1 ratings for rows without a limit', () => {
    const itemArb = fc.record({
      family: fc.constantFrom(...FAMS),
      difficulty: fc.integer({ min: 500, max: 2000 }),
      correct: fc.boolean(),
      timeMs: fc.integer({ min: 0, max: 80000 }),
      timeLimitMs: fc.constant(null),
    });
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 60 }), (items) => {
        const expected = new Map<FamilyId, Rating>();
        for (const it of items) {
          const r = expected.get(it.family) ?? { rating: R0, n: 0 };
          expected.set(it.family, updateRating(r, it.difficulty, it.correct && it.timeMs <= 40000));
        }
        expect(deriveRatings(items)).toEqual(expected);
      }),
      { numRuns: 1000 },
    );
  });
});
