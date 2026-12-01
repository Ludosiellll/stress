import { describe, expect, it } from 'vitest';
import { deriveModuleStates, MODULE_IDS, storedBand } from '../engine/derive';
import type { ExerciseState } from '../engine/deriveLogic';
import { TARGET_GAP, type Rating } from '../engine/elo';
import type { ModuleState } from '../engine/planner';
import { LOG_LIMIT, type Repository } from './repository';
import { LOGIC_EXERCISE_IDS, type FlaggedItem, type LogicExerciseId, type SeriesRatingKey } from '../engine/types';
import type { BlockRow, DiagnosticRow, LogicItemRow, LogRow, SessionRow, Settings, TrialRow, WellbeingRow } from './rows';

export function session(id: string, startedAt: string, over: Partial<SessionRow> = {}): SessionRow {
  return { id, startedAt, endedAt: null, kind: 'training', phase: 'base', appVersion: '0.1.0', ...over };
}

export function block(id: string, sessionId: string, startedAt: string, over: Partial<BlockRow> = {}): BlockRow {
  return {
    id,
    sessionId,
    module: 'pzmr',
    lBefore: 3,
    lAfter: 3.5,
    paramsJson: '{"windowMs":512}',
    score: 0.85,
    flags: [],
    startedAt,
    summaryJson: '{"medianRt":301.5}',
    ...over,
  };
}

export function trial(id: string, blockId: string, idx: number, over: Partial<TrialRow> = {}): TrialRow {
  return {
    id,
    blockId,
    idx,
    stimulusJson: '{"color":"red"}',
    responseJson: '{"key":"Space"}',
    onsetTs: 1000.25,
    responseTs: 1301.75,
    rtMs: 301.5,
    outcome: 'hit',
    frameDropped: false,
    ...over,
  };
}

export function item(id: string, blockId: string, at: string, over: Partial<LogicItemRow> = {}): LogicItemRow {
  return {
    id,
    blockId,
    family: 'arith',
    seed: 4_000_000_000,
    difficulty: 850,
    answer: -12,
    given: -12,
    correct: true,
    timeMs: 12_345.5,
    timeLimitMs: null,
    at,
    answerText: null,
    givenText: null,
    dEff: null,
    reviewStage: null,
    ...over,
  };
}

function logRow(n: number): LogRow {
  return { id: `log-${String(n)}`, at: `2026-10-14T10:00:00.${String(n % 1000).padStart(3, '0')}Z`, level: 'info', message: `m${String(n)}`, detail: '' };
}

const T1 = '2026-10-01T08:00:00.000Z';
const T2 = '2026-10-02T08:00:00.000Z';
const T3 = '2026-10-03T08:00:00.000Z';

/** The settings of a new database (spec §10.6): written out so the test pins every value. */
const DEFAULTS: Settings = {
  layout: 'keyboard',
  testDate: null,
  lastSelfCheckJson: null,
  stressVolume: 60,
  layoutRotation: true,
  theme: 'light',
  lessonsSeen: [],
  flaggedItems: [],
  mockPostponedOn: null,
  checkPostponedOn: null,
};

/** The block modules that are no ModuleId (0.4.0): the new exercises and «Как на тесте». */
const NEW_BLOCK_MODULES = ['mental', 'written', 'percent', 'problems', 'words', 'proverbs', 'inference', 'details', 'mock'] as const;

const FLAGGED: FlaggedItem = { pattern: 'p_of', seed: 42, targetD: 1150, given: '12,5', at: T2, appVersion: '0.4.0' };

export function repositoryContract(make: () => Promise<Repository>): void {
  describe('sessions', () => {
    it('round-trips and lists by startedAt', async () => {
      const repo = await make();
      const late = session('s2', T2, { kind: 'diagnostic', phase: 'peak', appVersion: '0.2.0' });
      const early = session('s1', T1, { kind: 'free' });
      await repo.createSession(late);
      await repo.createSession(early);
      expect(await repo.listSessions()).toEqual([early, late]);
    });

    it('finishSession sets endedAt; an unknown id is a no-op', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await repo.finishSession('s1', T2);
      await repo.finishSession('nope', T3);
      expect(await repo.listSessions()).toEqual([session('s1', T1, { endedAt: T2 })]);
    });

    it('rejects a duplicate id and keeps the original', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await expect(repo.createSession(session('s1', T2))).rejects.toThrow();
      expect(await repo.listSessions()).toEqual([session('s1', T1)]);
    });

    it('round-trips the 0.4.0 kinds: «Счёт и логика» and «Как на тесте» (spec §10.1)', async () => {
      const repo = await make();
      const logic = session('s1', T1, { kind: 'logic', phase: 'base', appVersion: '0.4.0' });
      const mock = session('s2', T2, { kind: 'mock', phase: 'none', appVersion: '0.4.0', endedAt: T3 });
      await repo.addSessions([mock, logic]);
      expect(await repo.listSessions()).toEqual([logic, mock]);
    });
  });

  describe('blocks, trials, logic items', () => {
    it('round-trips every field, including flags, nulls, fractions and text', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      const b = block('b1', 's1', T1, {
        module: 'numseries',
        flags: ['fatigued', 'timing_unreliable', 'calibration'],
        paramsJson: '{"q":"a;b\\"c\\nd","ru":"Числовые ряды"}',
        lBefore: 0,
        lAfter: 2.75,
        score: 0,
      });
      const trials = [
        trial('t1', 'b1', 0),
        trial('t2', 'b1', 1, { onsetTs: null, responseTs: null, rtMs: null, outcome: 'miss', frameDropped: true }),
      ];
      const items = [
        item('i1', 'b1', T1, { timeLimitMs: 11_900 }),
        item('i2', 'b1', T2, { family: 'opcycle', given: null, correct: false, timeMs: 40_000, answer: 99_999, seed: 0, timeLimitMs: null }),
      ];
      await repo.addBlock(b, trials, items);
      expect(await repo.listBlocks()).toEqual([b]);
      expect(await repo.listTrials('b1')).toEqual(trials);
      expect(await repo.listLogicItems()).toEqual(items);
    });

    it('lists blocks by startedAt, items by at, trials of one block by idx', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await repo.addBlock(block('b2', 's1', T3), [trial('t3', 'b2', 1), trial('t2', 'b2', 0)], [item('i2', 'b2', T3)]);
      await repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0)], [item('i1', 'b1', T2)]);
      await repo.addBlock(block('b3', 's1', T3), [], []);
      expect((await repo.listBlocks()).map((x) => x.id)).toEqual(['b1', 'b2', 'b3']);
      expect((await repo.listTrials('b2')).map((x) => x.id)).toEqual(['t2', 't3']);
      expect((await repo.listTrials('b1')).map((x) => x.id)).toEqual(['t1']);
      expect(await repo.listTrials('none')).toEqual([]);
      expect((await repo.listLogicItems()).map((x) => x.id)).toEqual(['i1', 'i2']);
    });

    it('listAllTrials returns every trial by block startedAt, then idx (R20)', async () => {
      const repo = await make();
      expect(await repo.listAllTrials()).toEqual([]);
      await repo.createSession(session('s1', T1));
      await repo.addBlock(block('b2', 's1', T3), [trial('t3', 'b2', 1), trial('t2', 'b2', 0)], []);
      await repo.addBlock(block('b1', 's1', T1), [trial('t1b', 'b1', 1), trial('t1a', 'b1', 0)], []);
      await repo.addBlock(block('b3', 's1', T3), [trial('t4', 'b3', 0)], []);
      await repo.addBlock(block('b0', 's1', T2), [], []);
      const all = await repo.listAllTrials();
      expect(all.map((x) => x.id)).toEqual(['t1a', 't1b', 't2', 't3', 't4']);
      expect(all[0]).toEqual(trial('t1a', 'b1', 0));
      if (all[0]) all[0].outcome = 'mutated';
      expect((await repo.listAllTrials())[0]).toEqual(trial('t1a', 'b1', 0));
    });

    it('addBlock is atomic: a duplicate trial id stores nothing', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await expect(
        repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0), trial('t1', 'b1', 1)], [item('i1', 'b1', T1)]),
      ).rejects.toThrow();
      expect(await repo.listBlocks()).toEqual([]);
      expect(await repo.listTrials('b1')).toEqual([]);
      expect(await repo.listLogicItems()).toEqual([]);
    });

    it('addBlock is atomic: a logic item id already stored rejects the whole block', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1)]);
      await expect(
        repo.addBlock(block('b2', 's1', T2), [trial('t1', 'b2', 0)], [item('i2', 'b2', T2), item('i1', 'b2', T2)]),
      ).rejects.toThrow();
      expect((await repo.listBlocks()).map((x) => x.id)).toEqual(['b1']);
      expect(await repo.listTrials('b2')).toEqual([]);
      expect((await repo.listLogicItems()).map((x) => x.id)).toEqual(['i1']);
    });

    it('rejects a duplicate block id and keeps the original', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0)], []);
      await expect(repo.addBlock(block('b1', 's1', T2, { score: 0.1 }), [trial('t9', 'b1', 0)], [])).rejects.toThrow();
      expect(await repo.listBlocks()).toEqual([block('b1', 's1', T1)]);
      expect((await repo.listTrials('b1')).map((x) => x.id)).toEqual(['t1']);
    });

    it('hasBlock tells whether a block id is stored (M8)', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      expect(await repo.hasBlock('b1')).toBe(false);
      await repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0)], []);
      expect(await repo.hasBlock('b1')).toBe(true);
      expect(await repo.hasBlock('b2')).toBe(false);
      await expect(repo.addBlock(block('b2', 's1', T1), [trial('t1', 'b2', 0)], [])).rejects.toThrow();
      expect(await repo.hasBlock('b2')).toBe(false);
    });

    it('rejects a block of an unknown session', async () => {
      const repo = await make();
      await expect(repo.addBlock(block('b1', 'ghost', T1), [], [])).rejects.toThrow();
      expect(await repo.listBlocks()).toEqual([]);
    });

    it('rejects non-finite numbers anywhere in the payload and stores nothing (R23)', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      const bad: [string, () => Promise<void>][] = [
        ['score', () => repo.addBlock(block('b1', 's1', T1, { score: Number.NaN }), [], [])],
        ['lBefore', () => repo.addBlock(block('b1', 's1', T1, { lBefore: Number.POSITIVE_INFINITY }), [], [])],
        ['lAfter', () => repo.addBlock(block('b1', 's1', T1, { lAfter: Number.NaN }), [], [])],
        ['idx', () => repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', Number.NaN)], [])],
        ['rtMs', () => repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0, { rtMs: Number.NaN })], [])],
        ['onsetTs', () => repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0, { onsetTs: Number.NEGATIVE_INFINITY })], [])],
        ['responseTs', () => repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0, { responseTs: Number.NaN })], [])],
        ['timeMs', () => repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1, { timeMs: Number.POSITIVE_INFINITY })])],
        ['difficulty', () => repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1, { difficulty: Number.NaN })])],
        ['answer', () => repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1, { answer: Number.NaN })])],
        ['given', () => repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1, { given: Number.NaN })])],
        ['seed', () => repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1, { seed: Number.NaN })])],
        ['timeLimitMs', () => repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1, { timeLimitMs: Number.NaN })])],
      ];
      for (const [field, write] of bad) {
        await expect(write(), field).rejects.toThrow(new RegExp(`${field} is not a finite number`));
      }
      expect(await repo.listBlocks()).toEqual([]);
      expect(await repo.listAllTrials()).toEqual([]);
      expect(await repo.listLogicItems()).toEqual([]);
      // null stays allowed where the row type allows it.
      await repo.addBlock(
        block('b1', 's1', T1),
        [trial('t1', 'b1', 0, { rtMs: null, onsetTs: null, responseTs: null })],
        [item('i1', 'b1', T1, { given: null })],
      );
      expect(await repo.listBlocks()).toHaveLength(1);
    });

    it('rejects a per-item time limit that is not positive (R36) and stores nothing', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      for (const timeLimitMs of [0, -100]) {
        await expect(repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'b1', T1, { timeLimitMs })])).rejects.toThrow(
          /timeLimitMs is not positive/,
        );
      }
      expect(await repo.listBlocks()).toEqual([]);
      expect(await repo.listLogicItems()).toEqual([]);
    });

    it('listBlockLevels returns the light rows of one module by startedAt (R26)', async () => {
      const repo = await make();
      expect(await repo.listBlockLevels('pzmr')).toEqual([]);
      await repo.createSession(session('s1', T1));
      await repo.createSession(session('s2', T2, { kind: 'diagnostic' }));
      await repo.addBlock(block('b3', 's2', T3, { lAfter: 9, flags: ['timing_unreliable'] }), [trial('t1', 'b3', 0)], []);
      await repo.addBlock(block('b1', 's1', T1, { lAfter: 4, flags: ['calibration'] }), [], []);
      await repo.addBlock(block('bx', 's1', T2, { module: 'gorbov' }), [], []);
      // A band module's params carry noise lists and more: the light row keeps only the band and the window (T-R78).
      const noise = { count: 10, colors: Array<string>(40).fill('gray'), positions: Array<number>(80).fill(0.25) };
      await repo.addBlock(block('b2', 's1', T3, { lAfter: 5, paramsJson: JSON.stringify({ band: 1, windowMs: 480, noise, bandLabel: 'интервал 0,3–3 с' }) }), [], []);
      const rows = await repo.listBlockLevels('pzmr');
      expect(rows.map(({ paramsJson, ...r }) => ({ ...r, params: JSON.parse(paramsJson) as unknown }))).toEqual([
        { id: 'b1', sessionId: 's1', module: 'pzmr', lAfter: 4, flags: ['calibration'], startedAt: T1, params: { band: null, windowMs: 512 } },
        { id: 'b3', sessionId: 's2', module: 'pzmr', lAfter: 9, flags: ['timing_unreliable'], startedAt: T3, params: { band: null, windowMs: 512 } },
        { id: 'b2', sessionId: 's1', module: 'pzmr', lAfter: 5, flags: [], startedAt: T3, params: { band: 1, windowMs: 480 } },
      ]);
      rows[0]?.flags.push('fatigued');
      expect((await repo.listBlockLevels('pzmr'))[0]?.flags).toEqual(['calibration']);
      // The light rows are enough for deriveModuleStates and agree with full rows.
      const sessions = await repo.listSessions();
      expect(deriveModuleStates(sessions, rows).pzmr).toEqual(deriveModuleStates(sessions, await repo.listBlocks()).pzmr);
    });

    it('listBlockLevels reads the band and the window as the full rows do, whatever the params (Р9, T-R78)', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      const params = [
        '{"band":2,"windowMs":360}',
        '{"band":2.0,"windowMs":360.5}',
        '{"band":2.5}',
        '{"band":-1}',
        '{"band":true,"windowMs":true}',
        '{"band":"2","windowMs":"360"}',
        '{"band":{"x":1},"windowMs":[360]}',
        '{"band":null}',
        '{}',
        '[1,2]',
        'null',
        'not json',
        '{"band":3',
      ];
      for (const [i, paramsJson] of params.entries()) {
        await repo.addBlock(block(`b${String(i)}`, 's1', new Date(Date.parse(T1) + i * 1000).toISOString(), { lAfter: i, paramsJson }), [], []);
      }
      const light = await repo.listBlockLevels('pzmr');
      const full = await repo.listBlocks();
      expect(light.map((r) => r.id)).toEqual(full.map((r) => r.id));
      /** A field of the params as a reader of the JSON gets it; undefined: none. */
      const field = (json: string, key: string): unknown => {
        try {
          const v: unknown = JSON.parse(json);
          return typeof v === 'object' && v !== null && !Array.isArray(v) ? ((v as Record<string, unknown>)[key] ?? undefined) : undefined;
        } catch {
          return undefined;
        }
      };
      light.forEach((r, i) => {
        const f = full[i]?.paramsJson ?? '';
        expect(storedBand(r.paramsJson), f).toBe(storedBand(f));
        expect(field(r.paramsJson, 'band') ?? null, f).toEqual(field(f, 'band') ?? null);
        expect(field(r.paramsJson, 'windowMs') ?? null, f).toEqual(field(f, 'windowMs') ?? null);
        // Nothing else rides along.
        expect(Object.keys((JSON.parse(r.paramsJson) as object | null) ?? {}).filter((k) => k !== 'band' && k !== 'windowMs'), f).toEqual([]);
      });
      const sessions = await repo.listSessions();
      expect(deriveModuleStates(sessions, light)).toEqual(deriveModuleStates(sessions, full));
    });

    it('stores blocks of the new exercises and of «Как на тесте» and lists each module alone (spec §10.1)', async () => {
      const repo = await make();
      await repo.addSessions([session('s1', T1, { kind: 'logic' }), session('s2', T2, { kind: 'mock' })]);
      const at = (i: number): string => new Date(Date.parse(T1) + i * 60_000).toISOString();
      const blocks = NEW_BLOCK_MODULES.map((module, i) =>
        block(`b-${module}`, module === 'mock' ? 's2' : 's1', at(i), { module, lBefore: 0, lAfter: 0, score: 0.75, paramsJson: '{"exercise":"x","items":4}' }),
      );
      for (const b of [...blocks].reverse()) await repo.addBlock(b, [], []);
      await repo.addBlock(block('b-pzmr', 's1', at(20)), [], []);
      expect(await repo.listBlocks()).toEqual([...blocks, block('b-pzmr', 's1', at(20))]);
      for (const [i, module] of NEW_BLOCK_MODULES.entries()) {
        expect(await repo.listBlockLevels(module), module).toEqual([
          { id: `b-${module}`, sessionId: module === 'mock' ? 's2' : 's1', module, lAfter: 0, flags: [], startedAt: at(i), paramsJson: '{"band":null,"windowMs":null}' },
        ]);
      }
      expect((await repo.listBlockLevels('pzmr')).map((r) => r.id)).toEqual(['b-pzmr']);
    });

    it('round-trips the four 0.4.0 fields of an item: answer text, given text, D_eff and review stage (spec §10.3)', async () => {
      const repo = await make();
      // «Как на тесте»: one block holds kinds of every exercise (U-R34).
      await repo.createSession(session('s1', T1, { kind: 'mock' }));
      const items = [
        item('i1', 'b1', T1, { family: 'p_fracadd', answer: 0, given: null, answerText: '1 3/4', givenText: '1 3/4', dEff: 1234.5, reviewStage: 1 }),
        item('i2', 'b1', T1, { family: 'v_odd', answer: 0, given: null, correct: false, answerText: '#2+#5', givenText: null, dEff: -12, reviewStage: 2 }),
        item('i3', 'b1', T2, { family: 's_replace', answerText: '-3', givenText: '-3', dEff: 0, reviewStage: 3 }),
        // The longest texts allowed: 64 and 32 characters.
        item('i4', 'b1', T2, { family: 'm_chain', answerText: `${'7'.repeat(63)}−`, givenText: `${'Д'.repeat(31)},`, dEff: 980 }),
        // A row as 0.3.0 wrote it: none of the four.
        item('i5', 'b1', T3),
      ];
      await repo.addBlock(block('b1', 's1', T1, { module: 'mock' }), [], items);
      expect(await repo.listLogicItems()).toEqual(items);
    });

    it('rejects a non-finite D_eff, a review stage outside 1–3 and over-long texts, and stores nothing (spec §10.3)', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1, { kind: 'logic' }));
      const bad: [RegExp, Partial<LogicItemRow>][] = [
        [/dEff is not a finite number/, { dEff: Number.NaN }],
        [/dEff is not a finite number/, { dEff: Number.POSITIVE_INFINITY }],
        [/reviewStage is not 1, 2, 3 or null/, { reviewStage: 0 as 1 }],
        [/reviewStage is not 1, 2, 3 or null/, { reviewStage: 4 as 3 }],
        [/reviewStage is not 1, 2, 3 or null/, { reviewStage: 1.5 as 1 }],
        [/reviewStage is not 1, 2, 3 or null/, { reviewStage: Number.NaN as 1 }],
        [/answerText is longer than 64 characters/, { answerText: '1'.repeat(65) }],
        [/givenText is longer than 32 characters/, { givenText: 'Д'.repeat(33) }],
        // UTF-16 code units: an emoji is two.
        [/givenText is longer than 32 characters/, { givenText: `${'1'.repeat(31)}😀` }],
      ];
      for (const [message, over] of bad) {
        const rows = [item('i0', 'b1', T1, { family: 'm_chain' }), item('i1', 'b1', T1, { family: 'm_chain', ...over })];
        await expect(repo.addBlock(block('b1', 's1', T1, { module: 'mental' }), [], rows), JSON.stringify(over)).rejects.toThrow(message);
      }
      expect(await repo.listBlocks()).toEqual([]);
      expect(await repo.listLogicItems()).toEqual([]);
    });

    it('rejects an item of another exercise in a block of «Счёт и логика» and stores nothing; «Как на тесте» and the eleven modules take any kind (U-R34)', async () => {
      const repo = await make();
      await repo.addSessions([session('s1', T1, { kind: 'logic' }), session('s2', T2, { kind: 'mock' })]);
      const own = item('i1', 'b1', T1, { family: 'm_chain' });
      await expect(repo.addBlock(block('b1', 's1', T1, { module: 'mental' }), [], [own, item('i2', 'b1', T1, { family: 'p_of' })])).rejects.toThrow(
        /logic item i2: p_of is not a kind of mental/,
      );
      expect(await repo.listBlocks()).toEqual([]);
      expect(await repo.listLogicItems()).toEqual([]);
      await repo.addBlock(block('b1', 's1', T1, { module: 'mental' }), [], [own]);
      await repo.addBlock(block('b3', 's2', T2, { module: 'mock' }), [], [item('i4', 'b3', T2, { family: 'p_of' }), item('i5', 'b3', T2, { family: 'v_odd' })]);
      // Number series is one of the eleven modules of 0.3.0, whose blocks are not checked; nor is ПЗМР.
      await repo.addBlock(block('b4', 's1', T2, { module: 'numseries' }), [], [item('i6', 'b4', T2), item('i7', 'b4', T2, { family: 'm_mul' })]);
      await repo.addBlock(block('b5', 's1', T3), [], [item('i8', 'b5', T3)]);
      expect((await repo.listLogicItems()).map((i) => i.id)).toEqual(['i1', 'i4', 'i5', 'i6', 'i7', 'i8']);
    });

    it('a restored block keeps an item of another exercise: the file is not refused, the caches skip it (U-R34)', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1, { kind: 'logic' }));
      const rows = [item('i1', 'b1', T1, { family: 'm_chain' }), item('i2', 'b1', T1, { family: 'p_of' })];
      await repo.addBlock(block('b1', 's1', T1, { module: 'mental' }), [], rows, { restored: true });
      expect(await repo.listLogicItems()).toEqual(rows);
      // The other checks still hold for a restored block.
      await expect(repo.addBlock(block('b2', 's1', T2, { module: 'mental' }), [], [item('i3', 'b2', T2, { family: 'm_chain', dEff: Number.NaN })], { restored: true })).rejects.toThrow(
        /dEff is not a finite number/,
      );
    });

    it('rejects trials or items that name another block', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await expect(repo.addBlock(block('b1', 's1', T1), [trial('t1', 'other', 0)], [])).rejects.toThrow();
      await expect(repo.addBlock(block('b1', 's1', T1), [], [item('i1', 'other', T1)])).rejects.toThrow();
      expect(await repo.listBlocks()).toEqual([]);
    });
  });

  describe('diagnostics and wellbeing', () => {
    it('round-trips diagnostics ordered by at', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1, { kind: 'diagnostic' }));
      const d2: DiagnosticRow = { id: 'd2', sessionId: 's1', number: 2, at: T3, resultsJson: '{"pzmr":{"medianRt":250}}' };
      const d1: DiagnosticRow = { id: 'd1', sessionId: 's1', number: 1, at: T1, resultsJson: '{}' };
      await repo.addDiagnostic(d2);
      await repo.addDiagnostic(d1);
      expect(await repo.listDiagnostics()).toEqual([d1, d2]);
    });

    it('lists diagnostics by at, not by number: a restored older №1…№2 come before a newer local №1 (W2-R33)', async () => {
      const repo = await make();
      await repo.addSessions([session('old', T1, { kind: 'diagnostic' }), session('new', T3, { kind: 'diagnostic' })]);
      const local: DiagnosticRow = { id: 'local-1', sessionId: 'new', number: 1, at: T3, resultsJson: '{}' };
      const restored1: DiagnosticRow = { id: 'old-1', sessionId: 'old', number: 1, at: T1, resultsJson: '{}' };
      const restored2: DiagnosticRow = { id: 'old-2', sessionId: 'old', number: 2, at: T2, resultsJson: '{}' };
      await repo.addDiagnostic(local);
      await repo.addDiagnostics([restored1, restored2]);
      expect((await repo.listDiagnostics()).map((d) => d.id)).toEqual(['old-1', 'old-2', 'local-1']);
    });

    it('diagnostics with the same at keep the order they were stored in', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1, { kind: 'diagnostic' }));
      await repo.addDiagnostics([2, 1, 3].map((n) => ({ id: `d${String(n)}`, sessionId: 's1', number: n, at: T2, resultsJson: '{}' })));
      expect((await repo.listDiagnostics()).map((d) => d.id)).toEqual(['d2', 'd1', 'd3']);
    });

    it('rejects a diagnostic of an unknown session', async () => {
      const repo = await make();
      await expect(repo.addDiagnostic({ id: 'd1', sessionId: 'ghost', number: 1, at: T1, resultsJson: '{}' })).rejects.toThrow();
      expect(await repo.listDiagnostics()).toEqual([]);
    });

    it('round-trips wellbeing ordered by date', async () => {
      const repo = await make();
      const w2: WellbeingRow = { id: 'w2', date: '2026-10-02', sleepH: 7.5, caffeine: true, mood: 5 };
      const w1: WellbeingRow = { id: 'w1', date: '2026-10-01', sleepH: 5, caffeine: false, mood: 1 };
      await repo.addWellbeing(w2);
      await repo.addWellbeing(w1);
      expect(await repo.listWellbeing()).toEqual([w1, w2]);
      await expect(repo.addWellbeing(w1)).rejects.toThrow();
    });
  });

  describe('batch inserts and ids (restore)', () => {
    const diag = (id: string, sessionId: string, number: number): DiagnosticRow => ({ id, sessionId, number, at: T2, resultsJson: '{}' });
    const well = (id: string, date: string): WellbeingRow => ({ id, date, sleepH: 6.5, caffeine: true, mood: 2 });

    it('listIds returns the stored ids of each history table', async () => {
      const repo = await make();
      for (const table of ['sessions', 'blocks', 'diagnostics', 'wellbeing'] as const) expect(await repo.listIds(table)).toEqual(new Set());
      await repo.addSessions([session('s1', T1), session('s2', T2, { kind: 'diagnostic' })]);
      await repo.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0)], []);
      await repo.addBlock(block('b2', 's1', T2), [], []);
      await repo.addDiagnostics([diag('d1', 's2', 1)]);
      await repo.addWellbeingRows([well('w1', '2026-10-01'), well('w2', '2026-10-02')]);
      expect(await repo.listIds('sessions')).toEqual(new Set(['s1', 's2']));
      expect(await repo.listIds('blocks')).toEqual(new Set(['b1', 'b2']));
      expect(await repo.listIds('diagnostics')).toEqual(new Set(['d1']));
      expect(await repo.listIds('wellbeing')).toEqual(new Set(['w1', 'w2']));
    });

    it('addSessions stores a batch; createSession is a batch of one', async () => {
      const repo = await make();
      await repo.addSessions([session('s2', T2), session('s1', T1, { endedAt: T3, kind: 'free' })]);
      await repo.createSession(session('s3', T3));
      await repo.addSessions([]);
      expect(await repo.listSessions()).toEqual([session('s1', T1, { endedAt: T3, kind: 'free' }), session('s2', T2), session('s3', T3)]);
    });

    it('addSessions is atomic: a batch with one stored session writes nothing', async () => {
      const repo = await make();
      await repo.createSession(session('s1', T1));
      await expect(repo.addSessions([session('s2', T2), session('s1', T3), session('s3', T3)])).rejects.toThrow();
      expect(await repo.listSessions()).toEqual([session('s1', T1)]);
    });

    it('addSessions is atomic: an id twice in the batch writes nothing', async () => {
      const repo = await make();
      await expect(repo.addSessions([session('s1', T1), session('s2', T2), session('s1', T3)])).rejects.toThrow();
      expect(await repo.listSessions()).toEqual([]);
    });

    it('addDiagnostics stores a batch; one with an unknown session writes nothing', async () => {
      const repo = await make();
      await repo.addSessions([session('s1', T1, { kind: 'diagnostic' })]);
      await expect(repo.addDiagnostics([diag('d1', 's1', 1), diag('d2', 'ghost', 2)])).rejects.toThrow();
      expect(await repo.listDiagnostics()).toEqual([]);
      await repo.addDiagnostics([diag('d1', 's1', 1), diag('d2', 's1', 2)]);
      expect(await repo.listDiagnostics()).toEqual([diag('d1', 's1', 1), diag('d2', 's1', 2)]);
      await expect(repo.addDiagnostics([diag('d3', 's1', 3), diag('d1', 's1', 1)])).rejects.toThrow();
      expect((await repo.listDiagnostics()).map((d) => d.id)).toEqual(['d1', 'd2']);
    });

    it('addWellbeingRows stores a batch; a stored id rejects the whole batch', async () => {
      const repo = await make();
      await repo.addWellbeingRows([well('w2', '2026-10-02'), well('w1', '2026-10-01')]);
      expect(await repo.listWellbeing()).toEqual([well('w1', '2026-10-01'), well('w2', '2026-10-02')]);
      await expect(repo.addWellbeingRows([well('w3', '2026-10-03'), well('w2', '2026-10-04')])).rejects.toThrow();
      expect((await repo.listWellbeing()).map((w) => w.id)).toEqual(['w1', 'w2']);
    });

    it('storedSettingKeys: none in a new database, then only the keys ever saved', async () => {
      const repo = await make();
      expect(await repo.storedSettingKeys()).toEqual(new Set());
      await repo.saveSettings({ layout: 'pult' });
      expect(await repo.storedSettingKeys()).toEqual(new Set(['layout']));
      // Saving a value equal to the default still counts as saved.
      await repo.saveSettings({ testDate: null });
      expect(await repo.storedSettingKeys()).toEqual(new Set(['layout', 'testDate']));
    });
  });

  describe('caches', () => {
    it('returns defaults for every module of the catalogue, then saved states', async () => {
      const repo = await make();
      const initial = await repo.getModuleStates();
      expect(Object.keys(initial).sort()).toEqual([...MODULE_IDS].sort());
      expect(initial.rdo).toEqual({
        module: 'rdo',
        lSaved: 0,
        sessionEndLevels: [],
        savedHistory: [],
        plateau: false,
        lastTrainedAt: null,
        lifetimeBlocks: 0,
      });
      const s: ModuleState = {
        module: 'gorbov',
        lSaved: 4.5,
        sessionEndLevels: [3, 4.5, 6],
        savedHistory: [3, 3.75, 4.5],
        plateau: true,
        lastTrainedAt: T2,
        lifetimeBlocks: 12,
      };
      await repo.saveModuleState(s);
      await repo.saveModuleState({ ...s, module: 'pzmr', plateau: false, lastTrainedAt: null });
      await repo.saveModuleState({ ...s, lifetimeBlocks: 13 });
      const states = await repo.getModuleStates();
      expect(states.gorbov).toEqual({ ...s, lifetimeBlocks: 13 });
      expect(states.pzmr).toEqual({ ...s, module: 'pzmr', plateau: false, lastTrainedAt: null });
      expect(states.rdo).toEqual(initial.rdo);
    });

    it('ratings start empty; a save replaces the whole cache', async () => {
      const repo = await make();
      expect(await repo.getRatings()).toEqual(new Map());
      const both = new Map([
        ['geom', { rating: 1012.5, n: 3 }],
        ['arith', { rating: 990, n: 1 }],
      ] as const);
      await repo.saveRatings(both);
      expect(await repo.getRatings()).toEqual(both);
      await repo.saveRatings(new Map([['arith', { rating: 1001.25, n: 2 }]]));
      expect(await repo.getRatings()).toEqual(new Map([['arith', { rating: 1001.25, n: 2 }]]));
      await repo.saveRatings(new Map());
      expect(await repo.getRatings()).toEqual(new Map());
    });

    it('ratings keep the error-in-series key next to the families (spec §10.4)', async () => {
      const repo = await make();
      const ratings = new Map<SeriesRatingKey, Rating>([
        ['s_replace', { rating: 987.5, n: 4 }],
        ['letters', { rating: 1010.125, n: 12 }],
      ]);
      await repo.saveRatings(ratings);
      expect(await repo.getRatings()).toEqual(ratings);
      expect([...(await repo.getRatings()).keys()]).toEqual(['s_replace', 'letters']);
    });

    it('exercise states: without a cache each of the nine is at its start — pace −4, 1000 («Устный счёт» 700 + TARGET_GAP), n 0, an empty window, never trained, no sets (spec §10.4, 0.5.1 G1–G2)', async () => {
      const repo = await make();
      const states = await repo.getExerciseStates();
      expect(Object.keys(states)).toEqual([...LOGIC_EXERCISE_IDS]);
      for (const exercise of LOGIC_EXERCISE_IDS) {
        const rating = exercise === 'mental' ? 700 + TARGET_GAP : 1000;
        expect(states[exercise], exercise).toEqual({ exercise, rating, n: 0, pace: -4, paceWindow: [], lastTrainedAt: null, sets: 0 });
      }
    });

    it('saveExerciseStates replaces the whole cache', async () => {
      const repo = await make();
      const defaults = await repo.getExerciseStates();
      const first: Record<LogicExerciseId, ExerciseState> = {
        ...defaults,
        mental: { exercise: 'mental', rating: 1093.25, n: 40, pace: 3, paceWindow: [true, false, true], lastTrainedAt: T2, sets: 2 },
        numseries: { exercise: 'numseries', rating: 1000, n: 12, pace: 1, paceWindow: [true], lastTrainedAt: T1, sets: 4 },
      };
      await repo.saveExerciseStates(first);
      expect(await repo.getExerciseStates()).toEqual(first);
      const second: Record<LogicExerciseId, ExerciseState> = {
        ...defaults,
        written: { exercise: 'written', rating: 940.5, n: 6, pace: 0, paceWindow: [false, false], lastTrainedAt: T3, sets: 1 },
      };
      await repo.saveExerciseStates(second);
      expect(await repo.getExerciseStates()).toEqual(second);
      await repo.saveExerciseStates(defaults);
      expect(await repo.getExerciseStates()).toEqual(defaults);
    });
  });

  describe('settings', () => {
    it('defaults to keyboard, null, null, a stress volume of 60, the layouts rotating, the light theme and nothing seen, marked or postponed', async () => {
      const repo = await make();
      expect(await repo.getSettings()).toEqual(DEFAULTS);
    });

    it('saves and reads the stress volume', async () => {
      const repo = await make();
      await repo.saveSettings({ stressVolume: 0 });
      expect((await repo.getSettings()).stressVolume).toBe(0);
      await repo.saveSettings({ stressVolume: 85, layout: 'mouse' });
      expect(await repo.getSettings()).toEqual({ ...DEFAULTS, layout: 'mouse', stressVolume: 85 });
    });

    it('saves each 0.4.0 key alone and reads it back; the others keep their defaults (spec §10.6)', async () => {
      const values: Partial<Settings>[] = [
        { theme: 'dark' },
        { lessonsSeen: ['reverse_percent', 'chain'] },
        { flaggedItems: [FLAGGED, { ...FLAGGED, pattern: 'v_odd', seed: 7, given: null }] },
        { mockPostponedOn: '2026-12-02' },
        { checkPostponedOn: '2026-12-03' },
      ];
      for (const v of values) {
        const repo = await make();
        await repo.saveSettings(v);
        expect(await repo.getSettings(), JSON.stringify(v)).toEqual({ ...DEFAULTS, ...v });
        expect(await repo.storedSettingKeys()).toEqual(new Set(Object.keys(v)));
      }
      const repo = await make();
      for (const v of values) await repo.saveSettings(v);
      await repo.saveSettings({ theme: 'light', mockPostponedOn: null });
      expect(await repo.getSettings()).toEqual({ ...DEFAULTS, ...values.reduce((a, v) => ({ ...a, ...v }), {}), theme: 'light', mockPostponedOn: null });
    });

    it('saves and reads the layout rotation (F9)', async () => {
      const repo = await make();
      await repo.saveSettings({ layoutRotation: false });
      expect((await repo.getSettings()).layoutRotation).toBe(false);
      expect(await repo.storedSettingKeys()).toEqual(new Set(['layoutRotation']));
      await repo.saveSettings({ layoutRotation: true });
      expect((await repo.getSettings()).layoutRotation).toBe(true);
    });

    it('merges partial saves over defaults and earlier saves', async () => {
      const repo = await make();
      await repo.saveSettings({ testDate: '2026-12-01' });
      expect(await repo.getSettings()).toEqual({ ...DEFAULTS, testDate: '2026-12-01' });
      await repo.saveSettings({ layout: 'pult', lastSelfCheckJson: '{"hz":60}' });
      await repo.saveSettings({});
      expect(await repo.getSettings()).toEqual({ ...DEFAULTS, layout: 'pult', testDate: '2026-12-01', lastSelfCheckJson: '{"hz":60}' });
      await repo.saveSettings({ testDate: null });
      expect(await repo.getSettings()).toEqual({ ...DEFAULTS, layout: 'pult', lastSelfCheckJson: '{"hz":60}' });
    });
  });

  describe('log', () => {
    it('lists newest first up to the limit', async () => {
      const repo = await make();
      for (let n = 0; n < 3; n++) await repo.appendLog(logRow(n));
      expect((await repo.listLog(2)).map((x) => x.id)).toEqual(['log-2', 'log-1']);
      expect(await repo.listLog(10)).toEqual([logRow(2), logRow(1), logRow(0)]);
      expect(await repo.listLog(0)).toEqual([]);
    });

    it('rejects a duplicate log id and keeps the log unchanged', async () => {
      const repo = await make();
      await repo.appendLog(logRow(1));
      await expect(repo.appendLog({ ...logRow(1), message: 'again' })).rejects.toThrow();
      expect(await repo.listLog(10)).toEqual([logRow(1)]);
    });

    it(`keeps exactly ${String(LOG_LIMIT)} entries: the ${String(LOG_LIMIT + 1)}th append drops the oldest`, async () => {
      const repo = await make();
      for (let n = 0; n < LOG_LIMIT; n++) await repo.appendLog(logRow(n));
      let all = await repo.listLog(10_000);
      expect(all).toHaveLength(LOG_LIMIT);
      expect(all.at(-1)?.id).toBe('log-0');
      await repo.appendLog(logRow(LOG_LIMIT));
      all = await repo.listLog(10_000);
      expect(all).toHaveLength(LOG_LIMIT);
      expect(all[0]?.id).toBe(`log-${String(LOG_LIMIT)}`);
      expect(all.at(-1)?.id).toBe('log-1');
    });
  });

  describe('copies', () => {
    it('stored rows are isolated from inputs and from returned values', async () => {
      const repo = await make();
      const s = session('s1', T1);
      const b = block('b1', 's1', T1, { flags: ['calibration'] });
      const t = trial('t1', 'b1', 0);
      const i = item('i1', 'b1', T1);
      await repo.createSession(s);
      await repo.addBlock(b, [t], [i]);
      s.phase = 'mutated';
      b.flags.push('fatigued');
      t.outcome = 'mutated';
      i.correct = false;

      const blocks = await repo.listBlocks();
      blocks[0]?.flags.push('timing_unreliable');
      const sessions = await repo.listSessions();
      if (sessions[0]) sessions[0].endedAt = T3;
      const trials = await repo.listTrials('b1');
      if (trials[0]) trials[0].rtMs = 1;
      const items = await repo.listLogicItems();
      if (items[0]) items[0].given = 0;

      expect(await repo.listSessions()).toEqual([session('s1', T1)]);
      expect(await repo.listBlocks()).toEqual([block('b1', 's1', T1, { flags: ['calibration'] })]);
      expect(await repo.listTrials('b1')).toEqual([trial('t1', 'b1', 0)]);
      expect(await repo.listLogicItems()).toEqual([item('i1', 'b1', T1)]);
    });

    it('caches, settings and log are isolated too', async () => {
      const repo = await make();
      const state: ModuleState = {
        module: 'szmr',
        lSaved: 2,
        sessionEndLevels: [2],
        savedHistory: [2],
        plateau: false,
        lastTrainedAt: T1,
        lifetimeBlocks: 1,
      };
      await repo.saveModuleState(state);
      state.sessionEndLevels.push(99);
      const states = await repo.getModuleStates();
      states.szmr.savedHistory.push(99);
      states.pzmr.sessionEndLevels.push(99);
      const again = await repo.getModuleStates();
      expect(again.szmr).toEqual({ ...state, sessionEndLevels: [2] });
      expect(again.pzmr.sessionEndLevels).toEqual([]);

      const rating = { rating: 1000, n: 0 };
      await repo.saveRatings(new Map([['fib', rating]]));
      rating.n = 50;
      const ratings = await repo.getRatings();
      const fib = ratings.get('fib');
      if (fib) fib.rating = 1;
      expect(await repo.getRatings()).toEqual(new Map([['fib', { rating: 1000, n: 0 }]]));

      const exercises = await repo.getExerciseStates();
      const window = [true, false];
      await repo.saveExerciseStates({ ...exercises, percent: { ...exercises.percent, paceWindow: window, sets: 1 } });
      window.push(true);
      const read = await repo.getExerciseStates();
      (read.percent.paceWindow as boolean[]).push(false);
      expect((await repo.getExerciseStates()).percent).toEqual({ ...exercises.percent, paceWindow: [true, false], sets: 1 });

      const settings = await repo.getSettings();
      settings.layout = 'mouse';
      // The default lists are fresh copies too: pushing into one never reaches the next read or another repository.
      settings.lessonsSeen.push('chain');
      settings.flaggedItems.push(FLAGGED);
      expect(await repo.getSettings()).toEqual(DEFAULTS);
      expect(await (await make()).getSettings()).toEqual(DEFAULTS);
      const flagged = { ...FLAGGED };
      const seen: Settings['lessonsSeen'] = ['motion'];
      await repo.saveSettings({ lessonsSeen: seen, flaggedItems: [flagged] });
      seen.push('chain');
      flagged.seed = 1;
      const stored = await repo.getSettings();
      stored.lessonsSeen.push('average');
      const first = stored.flaggedItems[0];
      if (first) first.given = 'mutated';
      expect(await repo.getSettings()).toEqual({ ...DEFAULTS, lessonsSeen: ['motion'], flaggedItems: [FLAGGED] });

      const log = logRow(1);
      await repo.appendLog(log);
      log.message = 'mutated';
      const listed = await repo.listLog(1);
      if (listed[0]) listed[0].detail = 'mutated';
      expect(await repo.listLog(1)).toEqual([logRow(1)]);
    });
  });
}
