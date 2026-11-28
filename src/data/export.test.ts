import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { deriveModuleStates, deriveRatings, MODULE_IDS } from '../engine/derive';
import { defaultExerciseState, deriveExerciseStates, type LogicDeriveItem, type SetBoundary } from '../engine/deriveLogic';
import { R0 } from '../engine/elo';
import { LOGIC_EXERCISE_IDS, type FlaggedItem } from '../engine/types';
import { pinnedBytes, pinnedCaches, PINNED_EXPORTS, pinnedExport, pinnedText, type PinnedExport, type PinnedFile } from '../testing/pinnedFiles';
import { applyMigrations, openSqlJs, sqlJsExecutor } from '../testing/sqlJsExecutor';
import { parseExportBundle } from './bundleSchema';
import { exportBundle, logicDeriveInput, rebuildCaches, toCsv } from './export';
import { importBundle } from './importBundle';
import { MemoryRepository } from './memoryRepository';
import type { Repository } from './repository';
import { block, item, session, trial } from './repository.contract';
import type { LogicItemRow, Settings } from './rows';
import { SqliteRepository } from './sqliteRepository';

const TARGETS: [string, () => Promise<Repository>][] = [
  ['MemoryRepository', () => Promise.resolve(new MemoryRepository())],
  [
    'SqliteRepository (sql.js, all migrations)',
    async () => {
      const db = await openSqlJs();
      applyMigrations(db);
      return new SqliteRepository(sqlJsExecutor(db));
    },
  ],
];

/** `name` restored into a new repository of `make`. */
async function restored(make: () => Promise<Repository>, name: PinnedExport): Promise<Repository> {
  const parsed = parseExportBundle(pinnedText(name));
  if (!parsed.ok) throw new Error(parsed.error);
  const repo = await make();
  const report = await importBundle(repo, parsed.bundle, { pause: () => Promise.resolve() });
  if (report.error !== null) throw new Error(report.error);
  return repo;
}

const COUNTED_KINDS: readonly string[] = ['training', 'free', 'logic'];

/** The input of deriveExerciseStates written out from a file of 0.2.0 or 0.3.0: its sets are the counted series blocks. */
function oldSeriesInput(name: PinnedExport): { items: LogicDeriveItem[]; sets: SetBoundary[] } {
  const raw = pinnedExport(name);
  const kinds = new Map(raw.sessions.map((s) => [s.id, s.kind]));
  const sets: SetBoundary[] = raw.blocks
    .filter((b) => b.module === 'numseries' && COUNTED_KINDS.includes(kinds.get(b.sessionId) ?? ''))
    .map((b) => ({ blockId: b.id, exercise: 'numseries', startedAt: b.startedAt }));
  const ids = new Set(sets.map((x) => x.blockId));
  const items = raw.logicItems
    .filter((i) => ids.has(i.blockId))
    .map((i) => ({ blockId: i.blockId, exercise: 'numseries' as const, family: i.family, difficulty: i.difficulty, dEff: null, correct: i.correct, timeMs: i.timeMs, timeLimitMs: i.timeLimitMs, at: i.at }));
  return { items, sets };
}

describe('toCsv', () => {
  it('is empty for no rows', () => {
    expect(toCsv([])).toBe('');
  });

  it('uses the union of keys in first-seen order, ";" and CRLF', () => {
    const csv = toCsv([
      { a: 1, b: 'x' },
      { b: 'y', c: true },
    ]);
    expect(csv).toBe('a;b;c\r\n1;x;\r\n;y;true');
  });

  it('quotes fields with ;, quotes, CR or LF and doubles inner quotes', () => {
    const csv = toCsv([{ v: 'a;b' }, { v: 'say "hi"' }, { v: 'line1\nline2' }, { v: 'cr\rx' }, { v: 'plain text' }]);
    expect(csv).toBe('v\r\n"a;b"\r\n"say ""hi"""\r\n"line1\nline2"\r\n"cr\rx"\r\nplain text');
  });

  it('writes null and undefined as empty, objects as JSON', () => {
    const csv = toCsv([{ n: null, u: undefined, o: { k: 'a;b' }, arr: ['x', 1], num: -1.5 }]);
    expect(csv).toBe('n;u;o;arr;num\r\n;;"{""k"":""a;b""}";"[""x"",1]";-1.5');
  });

  it('quotes header names that need it', () => {
    expect(toCsv([{ 'a;b': 1 }])).toBe('"a;b"\r\n1');
  });
});

describe('exportBundle', () => {
  it('contains every table and the app version', async () => {
    const repo = new MemoryRepository();
    const s = session('s1', '2026-10-01T08:00:00.000Z');
    await repo.createSession(s);
    const b1 = block('b1', 's1', '2026-10-01T08:01:00.000Z');
    const b2 = block('b2', 's1', '2026-10-01T08:02:00.000Z', { module: 'numseries' });
    await repo.addBlock(b1, [trial('t1', 'b1', 0), trial('t2', 'b1', 1)], []);
    await repo.addBlock(b2, [], [item('i1', 'b2', '2026-10-01T08:02:30.000Z')]);
    const d = { id: 'd1', sessionId: 's1', number: 1, at: '2026-10-01T09:00:00.000Z', resultsJson: '{}' };
    await repo.addDiagnostic(d);
    const w = { id: 'w1', date: '2026-10-01', sleepH: 7, caffeine: false, mood: 3 as const };
    await repo.addWellbeing(w);
    await repo.saveSettings({ testDate: '2026-12-01' });

    const parsed = JSON.parse(await exportBundle(repo, '0.3.1')) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual([
      'appVersion',
      'exportedAt',
      'sessions',
      'blocks',
      'trials',
      'logicItems',
      'diagnostics',
      'wellbeing',
      'settings',
    ]);
    expect(parsed.appVersion).toBe('0.3.1');
    expect(new Date(parsed.exportedAt as string).toISOString()).toBe(parsed.exportedAt);
    expect(parsed.sessions).toEqual([s]);
    expect(parsed.blocks).toEqual([b1, b2]);
    expect(parsed.trials).toEqual([trial('t1', 'b1', 0), trial('t2', 'b1', 1)]);
    expect(parsed.logicItems).toEqual([item('i1', 'b2', '2026-10-01T08:02:30.000Z')]);
    expect(parsed.diagnostics).toEqual([d]);
    expect(parsed.wellbeing).toEqual([w]);
    expect(parsed.settings).toEqual({
      layout: 'keyboard',
      testDate: '2026-12-01',
      lastSelfCheckJson: null,
      stressVolume: 60,
      layoutRotation: true,
      theme: 'light',
      lessonsSeen: [],
      flaggedItems: [],
      mockPostponedOn: null,
      checkPostponedOn: null,
    });
  });
});

describe('exportBundle: the rows of 0.4.0 (spec §10.5)', () => {
  it('writes the four item fields and the new settings as stored; the CSV gets a column per field', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('s1', '2026-12-01T08:00:00.000Z', { kind: 'logic', appVersion: '0.4.0' }));
    const set = block('b1', 's1', '2026-12-01T08:01:00.000Z', { module: 'percent', lBefore: 0, lAfter: 0, score: 0.5, paramsJson: '{"exercise":"percent"}' });
    const items: LogicItemRow[] = [
      item('i1', 'b1', '2026-12-01T08:02:00.000Z', { family: 'p_fracadd', answer: 0, given: null, answerText: '1 3/4', givenText: '7/4', dEff: 1210.25, reviewStage: 2 }),
      item('i2', 'b1', '2026-12-01T08:03:00.000Z', { family: 'p_of', answer: 0, given: null, correct: false, answerText: '12,5', givenText: null, dEff: 980, reviewStage: null }),
    ];
    await repo.addBlock(set, [], items);
    const flagged: FlaggedItem = { pattern: 'p_of', seed: 42, targetD: 1150, given: '12,5', at: '2026-12-01T08:04:00.000Z', appVersion: '0.4.0' };
    const local: Partial<Settings> = { theme: 'dark', lessonsSeen: ['chain'], flaggedItems: [flagged], mockPostponedOn: '2026-12-02', checkPostponedOn: null };
    await repo.saveSettings(local);

    const parsed = JSON.parse(await exportBundle(repo, '0.4.0')) as { logicItems: Record<string, unknown>[]; blocks: Record<string, unknown>[]; settings: unknown };
    expect(parsed.logicItems).toEqual(items);
    expect(parsed.blocks).toEqual([set]);
    expect(parsed.settings).toEqual({ layout: 'keyboard', testDate: null, lastSelfCheckJson: null, stressVolume: 60, layoutRotation: true, ...local });
    const header = (rows: readonly Record<string, unknown>[]): string => toCsv(rows).split('\r\n')[0] ?? '';
    expect(header(parsed.logicItems)).toBe('id;blockId;family;seed;difficulty;answer;given;correct;timeMs;timeLimitMs;at;answerText;givenText;dEff;reviewStage');
    expect(toCsv(parsed.logicItems).split('\r\n')[1]).toBe('i1;b1;p_fracadd;4000000000;850;0;;true;12345.5;;2026-12-01T08:02:00.000Z;1 3/4;7/4;1210.25;2');
    // A set block keeps the columns of every block; its module is the exercise.
    expect(header((await repo.listBlocks()).map((r) => ({ ...r })))).toBe('id;sessionId;module;lBefore;lAfter;paramsJson;score;flags;startedAt;summaryJson');
  });
});

describe('logicDeriveInput (spec §10.7, step 3)', () => {
  const T = (minute: number): string => new Date(Date.parse('2026-12-01T08:00:00.000Z') + minute * 60_000).toISOString();
  const sessions = [
    session('logic', T(0), { kind: 'logic' }),
    session('train', T(100)),
    session('free', T(200), { kind: 'free' }),
    session('diag', T(300), { kind: 'diagnostic' }),
    session('mock', T(400), { kind: 'mock' }),
  ];
  const blocks = [
    block('mental', 'logic', T(1), { module: 'mental' }),
    block('series-l', 'logic', T(2), { module: 'numseries' }),
    block('pzmr', 'train', T(101)),
    block('series-t', 'train', T(102), { module: 'numseries' }),
    block('words', 'free', T(201), { module: 'words' }),
    block('series-d', 'diag', T(301), { module: 'numseries' }),
    block('mock', 'mock', T(401), { module: 'mock' }),
    block('orphan', 'gone', T(500), { module: 'percent' }),
  ];
  const rows = [
    item('m1', 'mental', T(1.1), { family: 'm_addsub', dEff: 1010, timeLimitMs: 20_000 }),
    item('m2', 'mental', T(1.2), { family: 'p_of' }),
    item('s1', 'series-l', T(2.1), { family: 's_replace', dEff: 1100, correct: false, timeLimitMs: 30_000 }),
    item('s2', 'series-l', T(2.2), { family: 'letters' }),
    item('s3', 'series-t', T(102.1), { family: 'geom', timeLimitMs: 25_000 }),
    item('w1', 'words', T(201.1), { family: 'v_odd', timeMs: 4000 }),
    item('d1', 'series-d', T(301.1), { family: 'arith' }),
    item('k1', 'mock', T(401.1), { family: 'k_fact' }),
    item('o1', 'orphan', T(500.1), { family: 'p_of' }),
    item('x1', 'nowhere', T(600), { family: 'arith' }),
  ];
  const derived = (r: LogicItemRow, exercise: LogicDeriveItem['exercise']): LogicDeriveItem => ({
    blockId: r.blockId,
    exercise,
    family: r.family,
    difficulty: r.difficulty,
    dEff: r.dEff,
    correct: r.correct,
    timeMs: r.timeMs,
    timeLimitMs: r.timeLimitMs,
    at: r.at,
  });
  const byId = (id: string): LogicItemRow => rows.find((r) => r.id === id) as LogicItemRow;

  it('the sets: the blocks of the nine exercises in counted sessions (training, free, logic), in the given order', () => {
    expect(logicDeriveInput(sessions, blocks, rows).sets).toEqual([
      { blockId: 'mental', exercise: 'mental', startedAt: T(1) },
      { blockId: 'series-l', exercise: 'numseries', startedAt: T(2) },
      { blockId: 'series-t', exercise: 'numseries', startedAt: T(102) },
      { blockId: 'words', exercise: 'words', startedAt: T(201) },
    ]);
  });

  it('the items of those sets with the exercise of their block; another exercise\'s pattern, diagnostics, «Как на тесте» and unknown blocks stay out', () => {
    expect(logicDeriveInput(sessions, blocks, rows).items).toEqual([
      derived(byId('m1'), 'mental'),
      derived(byId('s1'), 'numseries'),
      derived(byId('s2'), 'numseries'),
      derived(byId('s3'), 'numseries'),
      derived(byId('w1'), 'words'),
    ]);
  });

  it('nothing to derive without counted sets', () => {
    expect(logicDeriveInput([], [], [])).toEqual({ items: [], sets: [] });
    expect(logicDeriveInput(sessions.slice(3), blocks.slice(5), rows.slice(6))).toEqual({ items: [], sets: [] });
  });
});

describe('rebuildCaches', () => {
  it('recomputes module states and ratings from history, leaving diagnostics out (R19)', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('t1', '2026-10-01T08:00:00.000Z'));
    await repo.createSession(session('diag', '2026-10-02T08:00:00.000Z', { kind: 'diagnostic' }));
    await repo.createSession(session('f1', '2026-10-03T08:00:00.000Z', { kind: 'free' }));
    await repo.addBlock(block('b1', 't1', '2026-10-01T08:01:00.000Z', { lAfter: 4 }), [], []);
    await repo.addBlock(block('b2', 't1', '2026-10-01T08:02:00.000Z', { module: 'numseries', lAfter: 1 }), [], [
      item('i1', 'b2', '2026-10-01T08:02:10.000Z', { family: 'fib', difficulty: 1200 }),
      item('i2', 'b2', '2026-10-01T08:02:20.000Z', { family: 'fib', difficulty: 1250, correct: false }),
    ]);
    await repo.addBlock(block('b3', 'diag', '2026-10-02T08:01:00.000Z', { module: 'numseries', lAfter: 9 }), [], [
      item('i3', 'b3', '2026-10-02T08:02:10.000Z', { family: 'fib', difficulty: 900 }),
      item('i4', 'b3', '2026-10-02T08:02:20.000Z', { family: 'geom', difficulty: 900 }),
    ]);
    await repo.addBlock(block('b4', 'f1', '2026-10-03T08:01:00.000Z', { module: 'numseries', lAfter: 2 }), [], [
      item('i5', 'b4', '2026-10-03T08:02:10.000Z', { family: 'arith', difficulty: 800, timeMs: 50_000 }),
    ]);
    // Stale caches that the rebuild must overwrite.
    await repo.saveRatings(new Map([['fib', { rating: 5, n: 99 }], ['powers', { rating: 5, n: 99 }]]));
    await repo.saveModuleState({ ...(await repo.getModuleStates()).pzmr, lSaved: 77, lifetimeBlocks: 99 });

    const listBlocks = vi.spyOn(repo, 'listBlocks');
    await rebuildCaches(repo);
    // M6: the light rows per module are enough; the full rows (summaries, scores) are never read.
    expect(listBlocks).not.toHaveBeenCalled();

    const sessions = await repo.listSessions();
    const blocks = await repo.listBlocks();
    const items = await repo.listLogicItems();
    const expectedStates = deriveModuleStates(sessions, blocks);
    const states = await repo.getModuleStates();
    for (const m of MODULE_IDS) expect(states[m]).toEqual(expectedStates[m]);
    expect(states.pzmr.lSaved).toBe(4);
    // M9: number series have no level, so no end levels and never a plateau; their blocks still count.
    expect(states.numseries).toMatchObject({ sessionEndLevels: [], plateau: false, lifetimeBlocks: 2 });

    const nonDiagnostic = items.filter((i) => i.blockId !== 'b3');
    expect(await repo.getRatings()).toEqual(deriveRatings(nonDiagnostic));
    expect((await repo.getRatings()).has('geom')).toBe(false);
    expect((await repo.getRatings()).has('powers')).toBe(false);
    expect((await repo.getRatings()).get('fib')?.n).toBe(2);
    expect((await repo.getRatings()).get('arith')?.rating).toBeLessThan(1000);
  });

  it('dates a module by its last normal block, so a cache stored before W2-R40 heals at start', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('t1', '2026-10-01T08:00:00.000Z'));
    await repo.createSession(session('t2', '2026-10-02T08:00:00.000Z'));
    await repo.addBlock(block('b1', 't1', '2026-10-01T08:01:00.000Z', { module: 'taskswitch', lAfter: 10, paramsJson: '{"band":2}' }), [], []);
    // t2 played taskswitch only as the finisher; the old cache dated the module by it.
    const finisherAt = '2026-10-02T08:40:00.000Z';
    await repo.addBlock(block('b2', 't2', finisherAt, { module: 'taskswitch', lAfter: 13, flags: ['overload'] }), [], []);
    await repo.saveModuleState({ ...(await repo.getModuleStates()).taskswitch, lastTrainedAt: finisherAt, lifetimeBlocks: 2 });

    await rebuildCaches(repo);
    expect((await repo.getModuleStates()).taskswitch).toMatchObject({
      lastTrainedAt: '2026-10-01T08:01:00.000Z',
      lifetimeBlocks: 2,
      lSaved: 10,
    });
  });

  it('a 0.2.0 export restores and rebuildCaches caps the band levels', async () => {
    // A 0.2.0 file: ПЗМР trained to 16, its params without a band (the level was the window).
    const old = new MemoryRepository();
    await old.createSession(session('t1', '2026-10-01T08:00:00.000Z', { appVersion: '0.2.0' }));
    await old.addBlock(block('b1', 't1', '2026-10-01T08:01:00.000Z', { lBefore: 15.5, lAfter: 16, paramsJson: '{"windowMs":283}' }), [], []);
    await old.addBlock(block('b2', 't1', '2026-10-01T08:05:00.000Z', { module: 'rdo', lBefore: 15, lAfter: 16, paramsJson: '{"periodMs":3000}' }), [], []);
    const file = parseExportBundle(await exportBundle(old, '0.2.0'));
    if (!file.ok) throw new Error(file.error);

    const repo = new MemoryRepository();
    const report = await importBundle(repo, file.bundle, { pause: () => Promise.resolve() });
    expect(report.error).toBeNull();
    const states = await repo.getModuleStates();
    // The band module: min(16, L_NORM 8); РДО has no bands and keeps 16. The history row is as it was.
    expect(states.pzmr.lSaved).toBe(8);
    expect(states.rdo.lSaved).toBe(16);
    expect((await repo.listBlocks())[0]?.lAfter).toBe(16);
  });
});

describe('rebuildCaches: the three steps of 0.4.0 (spec §10.7)', () => {
  it('step 3 derives the exercise states from the sets of the counted sessions; step 2 rates the error in a series', async () => {
    const repo = new MemoryRepository();
    const T = (minute: number): string => new Date(Date.parse('2026-12-01T08:00:00.000Z') + minute * 60_000).toISOString();
    await repo.addSessions([session('l1', T(0), { kind: 'logic' }), session('d1', T(100), { kind: 'diagnostic' }), session('m1', T(200), { kind: 'mock' })]);
    await repo.addBlock(block('mental', 'l1', T(1), { module: 'mental' }), [], [
      item('i1', 'mental', T(1.1), { family: 'm_addsub', dEff: 1010, timeLimitMs: 20_000 }),
      item('i2', 'mental', T(1.2), { family: 'm_mul', dEff: 1050, timeLimitMs: 20_000, correct: false }),
    ]);
    await repo.addBlock(block('series', 'l1', T(2), { module: 'numseries' }), [], [
      item('i3', 'series', T(2.1), { family: 's_replace', dEff: 1100, timeLimitMs: 30_000 }),
      item('i4', 'series', T(2.2), { family: 'letters', dEff: 1000, timeLimitMs: 30_000 }),
    ]);
    await repo.addBlock(block('d-series', 'd1', T(101), { module: 'numseries' }), [], [item('i5', 'd-series', T(101.1), { family: 'arith' })]);
    await repo.addBlock(block('mock', 'm1', T(201), { module: 'mock' }), [], [item('i6', 'mock', T(201.1), { family: 'geom' })]);
    await repo.saveExerciseStates({ ...(await repo.getExerciseStates()), details: { ...defaultExerciseState('details'), sets: 9 } });
    const listBlocks = vi.spyOn(repo, 'listBlocks');

    await rebuildCaches(repo);
    expect(listBlocks).not.toHaveBeenCalled();
    const [sessions, blocks, items] = await Promise.all([repo.listSessions(), repo.listBlocks(), repo.listLogicItems()]);
    const input = logicDeriveInput(sessions, blocks, items);
    expect(input.sets.map((x) => x.blockId)).toEqual(['mental', 'series']);
    expect(await repo.getExerciseStates()).toEqual(deriveExerciseStates(input.items, input.sets));
    expect((await repo.getExerciseStates()).mental).toMatchObject({ sets: 1, n: 2, lastTrainedAt: T(1) });
    expect((await repo.getExerciseStates()).details).toEqual(defaultExerciseState('details'));
    expect([...(await repo.getRatings()).keys()]).toEqual(['s_replace', 'letters']);
    expect(await repo.getRatings()).toEqual(deriveRatings(items.filter((i) => i.blockId === 'series')));
  });

  it('the series history before 0.4.0 gives «Числовые ряды» its rating, the sum of n and its sets', async () => {
    const repo = new MemoryRepository();
    const T = (day: number, k = 0): string => new Date(Date.parse('2026-10-01T08:00:00.000Z') + day * 86_400_000 + k * 20_000).toISOString();
    await repo.addSessions([session('t1', T(0)), session('f1', T(1), { kind: 'free' }), session('d1', T(2), { kind: 'diagnostic' })]);
    /** Items as 0.3.0 wrote them (no D_eff, a per-item limit): the k-th of a block `first + k` steps after its start. */
    const oldItems = (blockId: string, day: number, family: 'arith' | 'geom', n: number, first = 1): LogicItemRow[] =>
      Array.from({ length: n }, (_, k) =>
        item(`${blockId}-${family}-${String(k)}`, blockId, T(day, first + k), { family, difficulty: 900 + 10 * k, correct: k % 3 !== 2, timeLimitMs: 30_000 }),
      );
    await repo.addBlock(block('b1', 't1', T(0), { module: 'numseries' }), [], oldItems('b1', 0, 'arith', 7));
    await repo.addBlock(block('b2', 'f1', T(1), { module: 'numseries' }), [], [...oldItems('b2', 1, 'arith', 5), ...oldItems('b2', 1, 'geom', 3, 6)]);
    await repo.addBlock(block('b3', 'd1', T(2), { module: 'numseries' }), [], oldItems('b3', 2, 'arith', 4));

    await rebuildCaches(repo);
    const ratings = await repo.getRatings();
    expect(ratings.get('arith')?.n).toBe(12);
    expect(ratings.get('geom')?.n).toBe(3);
    // Only arith has 10 items: the exercise's rating is its rating; n is the sum over the keys.
    expect((await repo.getExerciseStates()).numseries).toMatchObject({ rating: ratings.get('arith')?.rating, n: 15, sets: 2, lastTrainedAt: T(1) });
    expect(ratings.get('arith')?.rating).not.toBe(R0);
  });
});

describe.each(TARGETS)('rebuildCaches over the pinned files in %s (spec §10.7, Review Focus 1)', (_name, make) => {
  it('the history of 0.3.0 gives the module states and the series ratings 0.3.0 computed from it (caches-0.3.0.json)', async () => {
    const repo = await restored(make, 'export-0.3.0.json');
    // Stale caches the rebuild must replace.
    await repo.saveModuleState({ ...(await repo.getModuleStates()).pzmr, lSaved: 77 });
    await repo.saveRatings(new Map([['fib', { rating: 5, n: 99 }]]));
    await rebuildCaches(repo);
    const expected = pinnedCaches();
    expect(expected.appVersion).toBe('0.3.0');
    expect(await repo.getModuleStates()).toEqual(expected.moduleStates);
    expect(Object.fromEntries(await repo.getRatings())).toEqual(expected.ratings);
  });

  it.each(PINNED_EXPORTS)('%s: the exercise states are deriveExerciseStates over the items of the counted sessions, a set per block', async (name) => {
    const repo = await restored(make, name);
    await rebuildCaches(repo);
    const { items, sets } = oldSeriesInput(name);
    expect(sets.length).toBeGreaterThan(10);
    const states = await repo.getExerciseStates();
    expect(states).toEqual(deriveExerciseStates(items, sets));
    for (const e of LOGIC_EXERCISE_IDS.filter((x) => x !== 'numseries')) expect(states[e], e).toEqual(defaultExerciseState(e));
    // «Числовые ряды» have their history from the first day: the sets, the items and the date of the last set.
    const ratings = await repo.getRatings();
    const rated = [...ratings.values()].filter((r) => r.n >= 10);
    expect(states.numseries).toMatchObject({
      sets: sets.length,
      n: [...ratings.values()].reduce((sum, r) => sum + r.n, 0),
      lastTrainedAt: sets.at(-1)?.startedAt,
      rating: rated.length === 0 ? R0 : rated.reduce((sum, r) => sum + r.rating, 0) / rated.length,
    });
    expect(states.numseries.n).toBe(items.length);
  });

  it('the series of the 0.2.0 file reach 10 items in some families: the exercise is rated by them', async () => {
    const repo = await restored(make, 'export-0.2.0.json');
    const rated = [...(await repo.getRatings()).values()].filter((r) => r.n >= 10);
    expect(rated.length).toBeGreaterThan(0);
    expect((await repo.getExerciseStates()).numseries.rating).not.toBe(R0);
  });
});

describe('the pinned files', () => {
  /** sha256 of the bytes written by scripts/make-fixture.mjs; a change of any byte is a change of the history they pin. */
  const SHA256: Readonly<Record<PinnedFile, string>> = {
    'export-0.2.0.json': '40c72a544981d7e3e9fda3afd319d05823099d13c11d9318917f5584571be817',
    'export-0.3.0.json': 'fd2589b8df1e24592d619dd2b5698b75f4652056978d467efe8582b9e85a269f',
    'caches-0.3.0.json': '81455d357bf90ad0f26e604a15fea17f406fb456e894bc2480c4d38cb02e8a1b',
  };

  it.each(Object.entries(SHA256) as [PinnedFile, string][])('%s has not changed', (name, sha) => {
    expect(createHash('sha256').update(pinnedBytes(name)).digest('hex')).toBe(sha);
  });
});
