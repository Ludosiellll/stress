import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseExportBundle } from '../data/bundleSchema';
import { exportBundle } from '../data/export';
import { importBundle } from '../data/importBundle';
import { MemoryRepository } from '../data/memoryRepository';
import { block, item, session } from '../data/repository.contract';
import { logicDeriveInput } from '../data/export';
import type { BlockRow, LogicItemRow, SessionRow } from '../data/rows';
import { localDayIso } from '../engine/dates';
import { planDay, planLogic, planMock } from '../engine/dayPlan';
import { deriveModuleStates } from '../engine/derive';
import { deriveExerciseStates } from '../engine/deriveLogic';
import { EMPTY_RESULTS, diagnosticSegmentSeed, planDiagnostic } from '../engine/diagnostic';
import { currentPhase, firstSessionAt } from '../engine/phases';
import type { Segment } from '../engine/planner';
import { deriveSeed } from '../engine/rng';
import { hashString } from '../engine/rng';
import { PATTERN_IDS, type LogicExerciseId, type ModuleId } from '../engine/types';
import { sessionOutcomes } from '../session/resultModel';
import { cardRow, compactLine, doneLine } from '../session/wording/home';
import { card2Sessions, loadDayInput, loadHomeModel, phaseOfDay } from './homeModel';

const TODAY = '2026-11-27';
const NB = ' ';
/** The instant of local `time` on the day `n` days before TODAY, as the app stores dates. */
function at(n: number, time = '10:00:00'): string {
  const [h, m, s] = time.split(':').map(Number) as [number, number, number];
  return new Date(2026, 10, 27 - n, h, m, s).toISOString();
}
/** The local day `n` days before TODAY, YYYY-MM-DD. */
const dayOf = (n: number): string => localDayIso(at(n));

const COUNTS = { hit: 20, wrong: 0, miss: 0, late: 0, false_start: 0, commission: 0, correct_reject: 0, early: 0, timing_late: 0 };
/** A reaction part as the controller stores it: 20 hits at a median of `medianRt` ms, band 1. */
function reactionPart(id: string, sessionId: string, startedAt: string, module: ModuleId, medianRt: number, flags: BlockRow['flags'] = []): BlockRow {
  return block(id, sessionId, startedAt, {
    module,
    lBefore: 4,
    lAfter: 4,
    flags,
    paramsJson: JSON.stringify({ windowMs: 500, trials: 20, layout: 'keyboard', band: 1, bandLabel: 'полоса 1' }),
    summaryJson: JSON.stringify({ n: 20, medianRt, meanRt: medianRt + 10, counts: COUNTS }),
  });
}

/**
 * A set of `exercise` as the controller stores it (one block, its tasks, the count in summaryJson): `correct` of
 * `total` right, its tasks stored `minutes` after its start.
 */
async function storedSet(repo: MemoryRepository, id: string, sessionId: string, startedAt: string, exercise: LogicExerciseId, correct: number, total: number, minutes = 4): Promise<void> {
  const at = new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
  const family = PATTERN_IDS[exercise][0];
  const items: LogicItemRow[] = Array.from({ length: total }, (_, k) => item(`${id}-${String(k)}`, id, at, { family, correct: k < correct, answer: 0, given: null, dEff: 1000, timeLimitMs: 30_000, timeMs: 10_000 }));
  await repo.addBlock(block(id, sessionId, startedAt, { module: exercise, lBefore: 0, lAfter: 0, summaryJson: JSON.stringify({ correct, total }) }), [], items);
}

/** A check `n` days ago: its session and its row. */
async function check(repo: MemoryRepository, id: string, n: number, number = 1): Promise<void> {
  await repo.createSession(session(id, at(n, '08:00:00'), { kind: 'diagnostic', endedAt: at(n, '08:40:00') }));
  await repo.addDiagnostic({ id: `row-${id}`, sessionId: id, number, at: at(n, '08:40:00'), resultsJson: JSON.stringify(EMPTY_RESULTS) });
}

/** A repository with a check yesterday: the card is a training. */
async function usualDay(): Promise<MemoryRepository> {
  const repo = new MemoryRepository();
  await check(repo, 'c1', 1);
  return repo;
}

const segments = (p: { segments: readonly Segment[] }): string[] => p.segments.map((s) => `${s.module}:${s.purpose}`);

describe('loadDayInput: what the plan of the day reads (spec §6.6)', () => {
  it('the history before today: the module states, the long series, the number of sessions; today: its sessions and blocks', async () => {
    const repo = await usualDay();
    await repo.createSession(session('y', at(1), { endedAt: at(1, '10:20:00') }));
    await repo.addBlock(reactionPart('y1', 'y', at(1, '10:01:00'), 'szmr', 300), [], []);
    await repo.addBlock(reactionPart('y2', 'y', at(1, '10:05:00'), 'gonogo', 300, ['test_format']), [], []);
    await repo.createSession(session('t', at(0)));
    await repo.addBlock(reactionPart('t1', 't', at(0, '10:01:00'), 'szmr', 280, ['warmup']), [], []);
    await repo.addBlock(reactionPart('t2', 't', at(0, '10:03:00'), 'rdo', 280, ['test_format']), [], []);
    // The cache knows today's parts too; the plan does not read it.
    await repo.saveModuleState({ ...(await repo.getModuleStates()).szmr, lSaved: 20, lifetimeBlocks: 9 });

    const i = await loadDayInput(repo, TODAY);
    const sessions = await repo.listSessions();
    const history = sessions.filter((s) => s.id !== 't');
    expect(i.moduleStates).toEqual(deriveModuleStates(history, (await repo.listBlocks()).filter((b) => b.sessionId !== 't')));
    expect(i.moduleStates.szmr).toMatchObject({ lifetimeBlocks: 1, lastTrainedAt: at(1, '10:01:00') });
    expect(i.phase).toEqual(currentPhase({ firstSessionAt: firstSessionAt(sessions), today: TODAY, testDate: null, states: i.moduleStates }));
    expect(i.sessionsBefore).toBe(2);
    expect(i.testFormatRuns).toEqual([at(1, '10:05:00')]);
    expect(i.todaySessions).toEqual([{ id: 't', kind: 'training', startedAt: at(0), endedAt: null }]);
    expect(i.todayBlocks).toEqual([
      { sessionId: 't', module: 'szmr', flags: ['warmup'], items: 0 },
      { sessionId: 't', module: 'rdo', flags: ['test_format'], items: 0 },
    ]);
    expect(i.logic).toEqual({ states: deriveExerciseStates([], []), setDurationsMs: {} });
    expect(i).toMatchObject({ today: TODAY, mock: { lastMockAt: null, logicDays: 0, postponedOn: null, startedMocks: 0 } });
  });

  it('midnight: a session started at 23:50 yesterday and finished at 00:10 today is yesterday’s, its blocks too', async () => {
    const repo = await usualDay();
    await repo.createSession(session('late', at(1, '23:50:00'), { endedAt: at(0, '00:10:00') }));
    await repo.addBlock(reactionPart('l1', 'late', at(1, '23:51:00'), 'pzmr', 300, ['warmup']), [], []);
    await repo.addBlock(reactionPart('l2', 'late', at(0, '00:05:00'), 'szmr', 300, ['test_format']), [], []);
    const i = await loadDayInput(repo, TODAY);
    expect(i.todaySessions).toEqual([]);
    expect(i.todayBlocks).toEqual([]);
    expect(i.sessionsBefore).toBe(2);
    // The long series is the history's, though it was stored after midnight.
    expect(i.testFormatRuns).toEqual([at(0, '00:05:00')]);
    expect(i.moduleStates.szmr.lifetimeBlocks).toBe(1);
  });

  it('the logic items stored with today’s blocks', async () => {
    const repo = await usualDay();
    await repo.createSession(session('f', at(0), { kind: 'free' }));
    await repo.addBlock(block('f1', 'f', at(0, '10:01:00'), { module: 'numseries' }), [], [item('i1', 'f1', at(0, '10:02:00')), item('i2', 'f1', at(0, '10:03:00')), item('i3', 'f1', at(0, '10:04:00'))]);
    await repo.addBlock(block('f2', 'f', at(0, '10:06:00'), { module: 'mental' }), [], []);
    expect((await loadDayInput(repo, TODAY)).todayBlocks).toEqual([
      { sessionId: 'f', module: 'numseries', flags: [], items: 3 },
      { sessionId: 'f', module: 'mental', flags: [], items: 0 },
    ]);
  });

  it('the checks: their dates, every one started, the postponement; the test date; the layout and its training day', async () => {
    const repo = await usualDay();
    await repo.createSession(session('gone', at(3), { kind: 'diagnostic' }));
    await repo.saveSettings({ checkPostponedOn: TODAY, testDate: '2026-12-20', layout: 'pult', layoutRotation: false });
    const i = await loadDayInput(repo, TODAY);
    expect(i).toMatchObject({
      diagnosticDates: [at(1, '08:40:00')],
      diagnosticsStarted: 2,
      checkPostponedOn: TODAY,
      testDate: '2026-12-20',
      layout: { primary: 'pult', rotation: false, trainingDay: 1 },
    });
  });
});

describe('card2Sessions (§6.6)', () => {
  it('the ids of the sessions with a block of an exercise of the card: no number series, no set, no test', () => {
    const rows = [
      { sessionId: 'a', module: 'pzmr' },
      { sessionId: 'b', module: 'numseries' },
      { sessionId: 'c', module: 'memory' },
      { sessionId: 'c', module: 'numseries' },
      { sessionId: 'a', module: 'gorbov' },
      { sessionId: 'd', module: 'mental' },
      { sessionId: 'e', module: 'mock' },
    ] as const;
    expect([...card2Sessions(rows)].sort()).toEqual(['a', 'c']);
    expect(card2Sessions([])).toEqual(new Set());
  });

  it('the training days count by them: a day with only a number-series set does not rotate the layout', async () => {
    const repo = await usualDay();
    await repo.createSession(session('y', at(1, '12:00:00'), { kind: 'free', endedAt: at(1, '12:10:00') }));
    await repo.addBlock(block('y1', 'y', at(1, '12:01:00'), { module: 'numseries' }), [], []);
    expect((await loadHomeModel(repo, TODAY)).cards.reaction.plan.layout).toBe('keyboard');
    await repo.addBlock(block('y2', 'y', at(1, '12:05:00'), { module: 'pzmr' }), [], []);
    expect((await loadHomeModel(repo, TODAY)).cards.reaction.plan.layout).toBe('pult');
  });
});

describe('phaseOfDay (T-R59)', () => {
  it('is the phase of the day from the first session and the test date, as Home and free training compute it', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('d', '2026-10-24T23:30:00', { kind: 'diagnostic' }));
    await repo.createSession(session('t', '2026-11-11T10:00:00'));
    const states = await repo.getModuleStates();
    const sessions = await repo.listSessions();
    for (const testDate of [null, '2026-12-10', '2026-12-02']) {
      const phase = phaseOfDay(states, sessions, { testDate }, TODAY);
      expect(phase).toEqual(currentPhase({ firstSessionAt: firstSessionAt(sessions), today: TODAY, testDate, states }));
      await repo.saveSettings({ testDate });
      expect((await loadDayInput(repo, TODAY)).phase).toEqual(phase);
    }
    expect(phaseOfDay(states, sessions, { testDate: '2026-12-02' }, TODAY)).toMatchObject({ phase: 'taper', dayNumber: 35 });
  });
});

describe('loadHomeModel (spec §8.2, §11.5)', () => {
  it('the first day: the date, the link to the test date, «Счёт и логика» expanded with its four sets; «Проверка» in one line', async () => {
    const repo = new MemoryRepository();
    const phase = (await loadDayInput(repo, TODAY)).phase;
    expect(await loadHomeModel(repo, TODAY)).toEqual({
      dateLine: 'Пятница, 27 ноября',
      test: { kind: 'unset', text: 'Указать дату теста' },
      cards: {
        logic: {
          part: 'logic',
          mode: 'sets',
          state: 'todo',
          title: 'Счёт и логика',
          // A new learner: the sets' defaults at twice the time (0.5.1), 6 + 12 + 6 + 10 and a minute a set.
          minutesText: `около 38${NB}минут`,
          expanded: true,
          rows: [
            { name: 'Устный счёт', line: 'быстрый счёт в уме' },
            { name: 'Счёт на бумаге', line: 'умножение и деление в столбик' },
            { name: 'Слова', line: 'близкие и противоположные по смыслу' },
            { name: 'Проценты и дроби', line: 'скидки, доли, пропорции' },
          ],
          compactLine: 'Устный счёт · Счёт на бумаге · Слова · Проценты и дроби',
          notes: [],
          doneLine: null,
          plan: planLogic({ states: deriveExerciseStates([], []), today: TODAY, seed: hashString(`${TODAY}:logic:0`), phase }),
          postponeLabel: null,
        },
        reaction: {
          part: 'reaction',
          mode: 'check',
          state: 'todo',
          title: 'Проверка',
          minutesText: `10${NB}упражнений, около 30${NB}минут`,
          expanded: false,
          rows: [],
          compactLine: 'Первый замер: с ним будем сравнивать следующие.',
          notes: ['Первый замер: с ним будем сравнивать следующие.'],
          doneLine: null,
          plan: planDiagnostic(1, 1),
          postponeLabel: 'Не сегодня — обычная тренировка',
        },
      },
      next: 'logic',
      streakLine: null,
      taperLine: null,
      allDoneLine: null,
    });
  });

  it('a usual day: «Реакция и внимание» in one line, its rows and names from the plan of the day', async () => {
    const repo = await usualDay();
    const m = await loadHomeModel(repo, TODAY);
    const plan = planDay(await loadDayInput(repo, TODAY)).reaction.plan;
    expect(m.cards.reaction).toEqual({
      part: 'reaction',
      mode: 'training',
      state: 'todo',
      title: 'Реакция и внимание',
      minutesText: `около 15${NB}минут`,
      expanded: false,
      rows: plan.segments.map(cardRow),
      compactLine: compactLine(plan.segments),
      notes: [],
      doneLine: null,
      plan,
      postponeLabel: null,
    });
    expect(m.cards.reaction.rows.map((r) => r.name)).toEqual(['Разминка', 'Реакция с выбором', 'Нажать или удержаться', 'Память']);
    expect(m.cards.reaction.compactLine).toBe('Разминка · Реакция с выбором · Нажать или удержаться · Память');
    expect(m.next).toBe('logic');
  });

  it('the plan does not change after the first exercise: the rest of it, the card started', async () => {
    const repo = await usualDay();
    const first = await loadHomeModel(repo, TODAY);
    await repo.createSession(session('t', at(0)));
    await repo.addBlock(reactionPart('t1', 't', at(0, '10:01:00'), 'pzmr', 280, ['warmup']), [], []);
    await repo.addBlock(reactionPart('t2', 't', at(0, '10:03:00'), 'szmr', 280, ['calibration']), [], []);
    // The cache now knows СЗМР was trained today: a plan read from it would pick another exercise.
    await repo.saveModuleState({ ...(await repo.getModuleStates()).szmr, lSaved: 9, lifetimeBlocks: 1, lastTrainedAt: at(0, '10:03:00') });
    const later = await loadHomeModel(repo, TODAY);
    expect(later.cards.reaction.state).toBe('started');
    expect(segments(later.cards.reaction.plan)).toEqual(segments(first.cards.reaction.plan).slice(2));
    expect(later.cards.reaction.rows).toEqual(first.cards.reaction.rows.slice(2));
    expect(later.cards.reaction.minutesText).toBe(`около 8${NB}минут`);
    expect(later.cards.reaction.plan.seed).toBe(deriveSeed(first.cards.reaction.plan.seed, 'resume:1'));
    expect(later.next).toBe('logic');
  });

  it('a long series stored today does not change the plan: today’s runs are not history', async () => {
    const repo = new MemoryRepository();
    // Day 21, no long series yet: a ПЗМР one opens the plan.
    await check(repo, 'c0', 20);
    await check(repo, 'c1', 1, 2);
    const first = await loadHomeModel(repo, TODAY);
    expect(segments(first.cards.reaction.plan)[0]).toBe('pzmr:test_format');
    expect(first.cards.reaction.rows[0]).toEqual({ name: 'Длинная серия: простая реакция', line: `50${NB}сигналов подряд` });
    await repo.createSession(session('t', at(0)));
    await repo.addBlock(reactionPart('t1', 't', at(0, '10:01:00'), 'pzmr', 280, ['test_format']), [], []);
    const later = await loadHomeModel(repo, TODAY);
    expect(segments(later.cards.reaction.plan)).toEqual(segments(first.cards.reaction.plan).slice(1));
  });

  it('a 0.3.0 training finished today, before the upgrade, makes the card done (Review Focus 1)', async () => {
    const file = parseExportBundle(readFileSync(join(process.cwd(), 'tests/fixtures/export-0.3.0.json'), 'utf8'));
    if (!file.ok) throw new Error(file.error);
    const repo = new MemoryRepository();
    expect((await importBundle(repo, file.bundle, { pause: () => Promise.resolve() })).error).toBeNull();
    const sessions = await repo.listSessions();
    const last = sessions.at(-1) as SessionRow;
    expect(last).toMatchObject({ kind: 'training', appVersion: '0.3.0' });
    const today = localDayIso(last.startedAt);
    const m = await loadHomeModel(repo, today);
    // A check would be due that day (the last one was 14 days before); the training done that day is what counts.
    expect(m.cards.reaction).toMatchObject({ mode: 'training', state: 'done', expanded: false });
    const outcomes = sessionOutcomes(await repo.listBlocks(), sessions, [last.id]);
    expect(outcomes.length).toBeGreaterThan(0);
    expect(m.cards.reaction.doneLine).toBe(doneLine(outcomes));
    expect(m.cards.reaction.doneLine).toMatch(/^Сделано/);
    // Card 1 is still to do: Enter starts it, the day is not over.
    expect(m).toMatchObject({ next: 'logic', allDoneLine: null });
  });

  it('the line of a done card takes its verdicts from sessionOutcomes (Review Focus 2)', async () => {
    const repo = await usualDay();
    // Two days ago «Реакция с выбором» at 300 ms; today 400 ms: weaker than usual. «Нажать или удержаться»: a first result.
    await repo.createSession(session('p', at(2), { endedAt: at(2, '10:20:00') }));
    await repo.addBlock(reactionPart('p1', 'p', at(2, '10:01:00'), 'szmr', 300), [], []);
    await repo.createSession(session('t', at(0), { endedAt: at(0, '10:30:00') }));
    await repo.addBlock(reactionPart('t0', 't', at(0, '10:00:30'), 'pzmr', 280, ['warmup']), [], []);
    await repo.addBlock(reactionPart('t1', 't', at(0, '10:01:00'), 'szmr', 400), [], []);
    await repo.addBlock(reactionPart('t2', 't', at(0, '10:08:00'), 'gonogo', 300), [], []);
    const m = await loadHomeModel(repo, TODAY);
    const outcomes = sessionOutcomes(await repo.listBlocks(), await repo.listSessions(), ['t']);
    expect(outcomes.map((o) => [o.exercise, o.verdict])).toEqual([
      ['szmr', 'worse'],
      ['gonogo', 'first'],
    ]);
    expect(m.cards.reaction).toMatchObject({ state: 'done', doneLine: 'Сделано · слабее обычного: Реакция с выбором', minutesText: '', rows: [] });
    // A done card has nothing left to start (U-R40).
    expect(m.cards.reaction.plan.segments).toEqual([]);
  });

  it('«Проверка» every two weeks: its line; put off today — a training; done today — «Сделано»', async () => {
    const repo = new MemoryRepository();
    await check(repo, 'c1', 14);
    let m = await loadHomeModel(repo, TODAY);
    expect(m.cards.reaction).toMatchObject({ mode: 'check', notes: ['Раз в две недели: те же упражнения, чтобы увидеть, что изменилось.'], plan: planDiagnostic(2, 2) });
    await repo.saveSettings({ checkPostponedOn: TODAY });
    m = await loadHomeModel(repo, TODAY);
    expect(m.cards.reaction).toMatchObject({ mode: 'training', title: 'Реакция и внимание', postponeLabel: null });
    await check(repo, 'c2', 0, 2);
    m = await loadHomeModel(repo, TODAY);
    expect(m.cards.reaction).toMatchObject({ mode: 'check', state: 'done', doneLine: 'Сделано', postponeLabel: null, expanded: false });
    expect(m).toMatchObject({ next: 'logic', allDoneLine: null });
  });

  it('a rehearsal of the taper says it comes before the test; a check due after two weeks says why it is regular (U-R40)', async () => {
    const repo = new MemoryRepository();
    await check(repo, 'c0', 20);
    await check(repo, 'c1', 3, 2);
    await repo.saveSettings({ testDate: dayOf(-5) });
    expect((await loadHomeModel(repo, TODAY)).cards.reaction).toMatchObject({
      mode: 'check',
      notes: ['Перед тестом: те же упражнения, чтобы увидеть, что изменилось.'],
      compactLine: 'Перед тестом: те же упражнения, чтобы увидеть, что изменилось.',
    });
    const regular = new MemoryRepository();
    await check(regular, 'c0', 15);
    await regular.saveSettings({ testDate: dayOf(-5) });
    expect((await loadHomeModel(regular, TODAY)).cards.reaction.notes).toEqual(['Раз в две недели: те же упражнения, чтобы увидеть, что изменилось.']);
  });

  it('the test day itself: no check, the short training of the taper (U-R40)', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ testDate: TODAY });
    expect((await loadHomeModel(repo, TODAY)).cards.reaction).toMatchObject({ mode: 'training', title: 'Реакция и внимание', minutesText: `около 9${NB}минут` });
    await check(repo, 'c1', 3);
    expect((await loadHomeModel(repo, TODAY)).cards.reaction.mode).toBe('training');
    expect((await loadHomeModel(repo, dayOf(1))).cards.reaction.mode).toBe('check');
  });

  it('an abandoned check: the next one keeps its number but gets new seeds (I5)', async () => {
    const repo = new MemoryRepository();
    expect((await loadHomeModel(repo, TODAY)).cards.reaction.plan).toMatchObject({ diagnosticNumber: 1, diagnosticSeedIndex: 1 });
    await repo.createSession(session('abandoned', at(1), { kind: 'diagnostic' }));
    const plan = (await loadHomeModel(repo, TODAY)).cards.reaction.plan;
    expect(plan).toMatchObject({ diagnosticNumber: 1, diagnosticSeedIndex: 2 });
    expect(diagnosticSegmentSeed(plan.diagnosticSeedIndex ?? 0, 'gorbov')).not.toBe(diagnosticSegmentSeed(1, 'gorbov'));
  });

  it('after restoring older checks next to a newer №1, the due date follows the dates (W2-R33)', async () => {
    const old = new MemoryRepository();
    await check(old, 'old-1', 40);
    await check(old, 'old-2', 20, 2);
    const target = new MemoryRepository();
    await check(target, 'new-1', 0);
    const file = parseExportBundle(await exportBundle(old, '0.2.0'));
    if (!file.ok) throw new Error(file.error);
    expect((await importBundle(target, file.bundle, { pause: () => Promise.resolve() })).error).toBeNull();
    // Due is read from today's check, not from the restored one of 20 days ago: today's is done.
    expect((await loadHomeModel(target, TODAY)).cards.reaction).toMatchObject({ mode: 'check', state: 'done' });
    expect((await loadHomeModel(target, dayOf(-1))).cards.reaction.mode).toBe('training');
  });

  it('the long series from the dates of the stored ones; one counted as 0 or with dropped frames uses up its turn (F4, F11, T-R78)', async () => {
    const repo = new MemoryRepository();
    // Day 21: one ПЗМР run 10 days ago — «Реакция с выбором» is due.
    await check(repo, 'c0', 20);
    await check(repo, 'c1', 1, 2);
    await repo.createSession(session('s2', at(10)));
    await repo.addBlock(reactionPart('r1', 's2', at(10, '10:01:00'), 'pzmr', 250, ['test_format']), [], []);
    expect((await loadHomeModel(repo, TODAY)).cards.reaction.plan.segments[0]).toEqual({ module: 'szmr', budgetMs: 0, purpose: 'test_format', trialCount: 70, practiceTrials: 5 });
    // Two days ago the СЗМР run was stopped after 45 %, or lost frames: it still was a run, and the next one is Go/No-Go.
    for (const flags of [['test_format', 'discarded'], ['timing_unreliable', 'test_format']] as const) {
      const r = new MemoryRepository();
      for (const s of await repo.listSessions()) await r.createSession(s);
      for (const d of await repo.listDiagnostics()) await r.addDiagnostic(d);
      for (const b of await repo.listBlocks()) await r.addBlock(b, [], []);
      await r.createSession(session('s3', at(2)));
      await r.addBlock(reactionPart('r2', 's3', at(2, '10:01:00'), 'szmr', 400, [...flags]), [], []);
      expect(segments((await loadHomeModel(r, TODAY)).cards.reaction.plan)).not.toContain('szmr:test_format');
      expect((await loadHomeModel(r, dayOf(-5))).cards.reaction.plan.segments[0]).toMatchObject({ module: 'gonogo', purpose: 'test_format' });
    }
  });

  it('the layout rotates over the training days of the card, not over calendar days (T-R64)', async () => {
    const repo = await usualDay();
    const withBlock = async (id: string, startedAt: string, kind: SessionRow['kind'] = 'training'): Promise<void> => {
      await repo.createSession(session(id, startedAt, { kind }));
      await repo.addBlock(block(`${id}1`, id, startedAt, { module: 'gorbov' }), [], []);
    };
    expect((await loadHomeModel(repo, TODAY)).cards.reaction.plan.layout).toBe('keyboard');
    await withBlock('t', at(2));
    // Two sessions on one day are one training day; today's sessions are not counted.
    await withBlock('f', at(2, '19:00:00'), 'free');
    await withBlock('now', at(0, '08:00:00'));
    expect((await loadHomeModel(repo, TODAY)).cards.reaction.plan.layout).toBe('pult');
  });

  it('the series of days: «Счёт и логика», trainings, tests and checks, finished or with a block, by the day they started', async () => {
    const repo = await usualDay();
    await repo.createSession(session('t', at(0)));
    await repo.addBlock(block('t1', 't', at(0, '10:01:00'), { module: 'memory' }), [], []);
    await repo.createSession(session('m', at(2), { kind: 'mock' }));
    await repo.addBlock(block('m1', 'm', at(2, '10:01:00'), { module: 'mock' }), [], []);
    await repo.createSession(session('l', at(3), { kind: 'logic', endedAt: at(3, '10:20:00') }));
    // Day 4: a free exercise and a training closed before its first part — no training day. The day before: a training
    // started at 23:50 and finished after midnight counts on the day it started.
    await repo.createSession(session('f', at(4), { kind: 'free', endedAt: at(4, '10:10:00') }));
    await repo.createSession(session('e', at(4, '11:00:00')));
    await repo.createSession(session('late', at(5, '23:50:00'), { endedAt: at(4, '00:10:00') }));
    expect((await loadHomeModel(repo, TODAY)).streakLine).toBe(`Тренируешься 4${NB}дня подряд`);
    await repo.createSession(session('x', at(4, '12:00:00'), { kind: 'logic' }));
    await repo.addBlock(block('x1', 'x', at(4, '12:01:00'), { module: 'mental' }), [], []);
    expect((await loadHomeModel(repo, TODAY)).streakLine).toBe(`Тренируешься 6${NB}дней подряд`);
    // One day is no series yet.
    expect((await loadHomeModel(await usualDay(), TODAY)).streakLine).toBeNull();
  });

  it('the test date: days left, the day itself, a past date; the line of the taper', async () => {
    const repo = await usualDay();
    const model = async (testDate: string) => {
      await repo.saveSettings({ testDate });
      return loadHomeModel(repo, TODAY);
    };
    expect(await model('2026-12-20')).toMatchObject({ test: { kind: 'days', text: `До теста 23${NB}дня` }, taperLine: null });
    expect(await model('2026-12-02')).toMatchObject({
      test: { kind: 'days', text: `До теста 5${NB}дней` },
      taperLine: 'Последние дни перед тестом: тренировки короче. Тренируйся утром и высыпайся.',
    });
    expect((await model('2026-12-02')).cards.reaction.minutesText).toBe(`около 9${NB}минут`);
    expect(await model(TODAY)).toMatchObject({ test: { kind: 'today', text: 'Тест сегодня' } });
    expect(await model('2026-11-20')).toMatchObject({ test: { kind: 'past', text: 'Дата теста прошла — обнови её в настройках.' }, taperLine: null });
  });

  it('a damaged session date is an error, not a silent wrong plan', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('bad', 'вчера'));
    await expect(loadHomeModel(repo, TODAY)).rejects.toThrow(RangeError);
  });
});

describe('the card «Счёт и логика» on «Сегодня» (spec §6.2, §6.6, §8.2)', () => {
  const ended = (n: number, time: string): Partial<SessionRow> => ({ kind: 'logic', endedAt: at(n, time) });

  it('loadDayInput: the exercise states and the durations of the sets before today; today’s sets are not history (decision 36)', async () => {
    const repo = await usualDay();
    await repo.createSession(session('y', at(1), ended(1, '10:30:00')));
    await storedSet(repo, 'y1', 'y', at(1, '10:01:00'), 'mental', 15, 20, 4);
    await storedSet(repo, 'y2', 'y', at(1, '10:06:00'), 'percent', 8, 10, 5);
    // A free set counts; a test does not (it moves no rating, spec §5.6).
    await repo.createSession(session('f', at(2), { kind: 'free', endedAt: at(2, '10:10:00') }));
    await storedSet(repo, 'f1', 'f', at(2, '10:01:00'), 'mental', 18, 20, 3);
    await repo.createSession(session('m', at(2, '12:00:00'), { kind: 'mock', endedAt: at(2, '12:20:00') }));
    await repo.addBlock(block('m1', 'm', at(2, '12:01:00'), { module: 'mock' }), [], [item('m1-0', 'm1', at(2, '12:15:00'), { family: 'w_mul', answer: 0, given: null })]);
    await repo.createSession(session('t', at(0), { kind: 'logic' }));
    await storedSet(repo, 't1', 't', at(0, '10:01:00'), 'words', 10, 16, 3);

    const i = await loadDayInput(repo, TODAY);
    const history = (await repo.listSessions()).filter((s) => s.id !== 't');
    const past = logicDeriveInput(history, (await repo.listBlocks()).filter((b) => b.sessionId !== 't'), await repo.listLogicItems());
    expect(i.logic.states).toEqual(deriveExerciseStates(past.items, past.sets));
    expect(i.logic.states.mental).toMatchObject({ sets: 2, lastTrainedAt: at(1, '10:01:00') });
    expect(i.logic.states.words.sets).toBe(0);
    expect(i.logic.states.written.sets).toBe(0);
    // From the start of a set to the time its tasks were stored, in time order.
    expect(i.logic.setDurationsMs).toEqual({ mental: [180_000, 240_000], percent: [300_000] });
    expect(i.todayBlocks).toContainEqual({ sessionId: 't', module: 'words', flags: [], items: 16 });
  });

  it('expanded first: «{название} — {строка}» in the order of the plan, «около {N} минут»; card 2 in one line', async () => {
    const repo = await usualDay();
    await repo.createSession(session('y', at(1), ended(1, '10:30:00')));
    await storedSet(repo, 'y1', 'y', at(1, '10:01:00'), 'written', 4, 6);
    await storedSet(repo, 'y2', 'y', at(1, '10:08:00'), 'proverbs', 8, 12);
    await storedSet(repo, 'y3', 'y', at(1, '10:14:00'), 'numseries', 7, 10);
    const m = await loadHomeModel(repo, TODAY);
    const plan = planDay(await loadDayInput(repo, TODAY)).logic.plan;
    expect(m.cards.logic).toMatchObject({ part: 'logic', mode: 'sets', state: 'todo', title: 'Счёт и логика', expanded: true, minutesText: `около 38${NB}минут`, plan });
    // The example of §8.2: the two exercises of yesterday wait; the verbal set is the third.
    expect(m.cards.logic.rows).toEqual([
      { name: 'Устный счёт', line: 'быстрый счёт в уме' },
      { name: 'Проценты и дроби', line: 'скидки, доли, пропорции' },
      { name: 'Слова', line: 'близкие и противоположные по смыслу' },
      { name: 'Задачи', line: 'скорость, работа, цена' },
    ]);
    expect(m.cards.logic.rows).toEqual(plan.segments.map(cardRow));
    expect(m.cards.reaction.expanded).toBe(false);
    expect(m.next).toBe('logic');
  });

  it('after an Esc in the middle of the card: started, the rest of the plan, the same exercises (Review Focus 4)', async () => {
    const repo = await usualDay();
    const first = await loadHomeModel(repo, TODAY);
    await repo.createSession(session('l', at(0, '09:00:00'), { kind: 'logic' }));
    await storedSet(repo, 'l1', 'l', at(0, '09:01:00'), 'mental', 20, 20);
    await storedSet(repo, 'l2', 'l', at(0, '09:06:00'), 'written', 3, 3);
    // The cache knows today's sets: a plan read from it would put other exercises first.
    const cache = await repo.getExerciseStates();
    await repo.saveExerciseStates({ ...cache, written: { ...cache.written, sets: 1, lastTrainedAt: at(0, '09:06:00') } });
    const later = await loadHomeModel(repo, TODAY);
    expect(later.cards.logic.state).toBe('started');
    expect(later.cards.logic.plan.segments.map((s) => `${s.module}:${String(s.items)}`)).toEqual(['written:3', 'words:16', 'percent:10']);
    expect(later.cards.logic.rows).toEqual(first.cards.logic.rows.slice(1));
    // written 3 of 6 at 12 (two sets not yet behind: twice the time, 0.5.1), words 6, percent 10, a minute a set.
    expect(later.cards.logic.minutesText).toBe(`около 25${NB}минут`);
    expect(later.cards.logic.plan.seed).toBe(deriveSeed(first.cards.logic.plan.seed, 'resume:1'));
    expect(later.next).toBe('logic');
  });

  it('done: the line of its results by sessionOutcomes (Review Focus 2); Enter then starts card 2, expanded', async () => {
    const repo = await usualDay();
    await repo.createSession(session('y', at(1), ended(1, '10:30:00')));
    await storedSet(repo, 'y1', 'y', at(1, '10:01:00'), 'mental', 19, 20);
    await repo.createSession(session('t', at(0), ended(0, '10:40:00')));
    await storedSet(repo, 't1', 't', at(0, '10:01:00'), 'mental', 12, 20);
    await storedSet(repo, 't2', 't', at(0, '10:06:00'), 'written', 5, 6);
    const m = await loadHomeModel(repo, TODAY);
    const outcomes = sessionOutcomes(await repo.listBlocks(), await repo.listSessions(), ['t']);
    expect(outcomes.map((o) => [o.exercise, o.verdict])).toEqual([
      ['mental', 'worse'],
      ['written', 'first'],
    ]);
    expect(m.cards.logic).toMatchObject({ state: 'done', expanded: false, doneLine: 'Сделано · слабее обычного: Устный счёт', minutesText: '', rows: [] });
    expect(m.cards.logic.doneLine).toBe(doneLine(outcomes));
    expect(m.cards.logic.plan.segments).toEqual([]);
    expect(m.cards.reaction.expanded).toBe(true);
    expect(m).toMatchObject({ next: 'reaction', allDoneLine: null });
  });

  it('a card continued after a break: the line counts the sets of every logic session of the day', async () => {
    const repo = await usualDay();
    await repo.createSession(session('a', at(0, '08:00:00'), { kind: 'logic' }));
    await storedSet(repo, 'a1', 'a', at(0, '08:01:00'), 'mental', 18, 20);
    await repo.createSession(session('b', at(0, '18:00:00'), ended(0, '18:30:00')));
    await storedSet(repo, 'b1', 'b', at(0, '18:01:00'), 'written', 5, 6);
    const m = await loadHomeModel(repo, TODAY);
    expect(m.cards.logic).toMatchObject({ state: 'done', doneLine: 'Сделано · первые результаты записаны' });
  });

  it('both cards done: «На сегодня всё. До завтра.»; nothing for Enter', async () => {
    const repo = await usualDay();
    await repo.createSession(session('l', at(0, '08:00:00'), ended(0, '08:20:00')));
    await storedSet(repo, 'l1', 'l', at(0, '08:01:00'), 'mental', 18, 20);
    await repo.createSession(session('t', at(0, '09:00:00'), { endedAt: at(0, '09:20:00') }));
    const m = await loadHomeModel(repo, TODAY);
    expect(m.cards.logic.state).toBe('done');
    expect(m.cards.reaction.state).toBe('done');
    expect(m).toMatchObject({ next: null, allDoneLine: 'На сегодня всё. До завтра.' });
  });

  it('the taper: three sets; the test day: «Устный счёт» only, about 7 minutes at twice the time (0.5.1)', async () => {
    const repo = await usualDay();
    await repo.saveSettings({ testDate: dayOf(-5) });
    expect((await loadHomeModel(repo, TODAY)).cards.logic.rows.map((r) => r.name)).toEqual(['Устный счёт', 'Счёт на бумаге', 'Слова']);
    expect((await loadHomeModel(repo, TODAY)).cards.logic.minutesText).toBe(`около 27${NB}минут`);
    await repo.saveSettings({ testDate: TODAY });
    expect((await loadHomeModel(repo, TODAY)).cards.logic).toMatchObject({ rows: [{ name: 'Устный счёт', line: 'быстрый счёт в уме' }], minutesText: `около 7${NB}минут` });
  });
});

describe('«Как на тесте» on «Сегодня» (spec §5.7, §6.5, §8.2; ruling U-R50)', () => {
  const ended = (n: number, time: string): Partial<SessionRow> => ({ kind: 'logic', endedAt: at(n, time) });
  /** Card 1 finished with one set `n` days ago. */
  async function setsDay(repo: MemoryRepository, n: number, id = `l${String(n)}`): Promise<void> {
    await repo.createSession(session(id, at(n), ended(n, '10:30:00')));
    await storedSet(repo, `${id}-1`, id, at(n, '10:01:00'), 'mental', 18, 20);
  }
  /** A test `n` days ago with `score` of 50 stored; `stored: false` — its write was given up on (no block). */
  async function test(repo: MemoryRepository, id: string, n: number, score: number, o: { finished?: boolean; stored?: boolean } = {}): Promise<void> {
    await repo.createSession(session(id, at(n, '12:00:00'), { kind: 'mock', phase: 'none', endedAt: o.finished === false ? null : at(n, '12:20:00') }));
    if (o.stored !== false) await repo.addBlock(block(`${id}-b`, id, at(n, '12:01:00'), { module: 'mock', lBefore: 0, lAfter: 0, score: score / 50, summaryJson: JSON.stringify({ score, total: 50 }) }), [], []);
  }

  it('loadDayInput: the last stored test, the days of sets since it, the day put off, every test started', async () => {
    const repo = await usualDay();
    expect((await loadDayInput(repo, TODAY)).mock).toEqual({ lastMockAt: null, logicDays: 0, postponedOn: null, startedMocks: 0 });
    await setsDay(repo, 20);
    await test(repo, 'm1', 15, 22);
    await setsDay(repo, 12);
    // Two finished sessions of sets on one day are one day; an unfinished one and a free set are none.
    await setsDay(repo, 9, 'a');
    await setsDay(repo, 9, 'b');
    await repo.createSession(session('open', at(8), { kind: 'logic' }));
    await repo.createSession(session('free', at(7), { kind: 'free', endedAt: at(7, '10:20:00') }));
    // A test left before its result, and one whose write was given up on: started, never stored.
    await test(repo, 'gone', 6, 0, { finished: false, stored: false });
    await test(repo, 'lost', 5, 30, { stored: false });
    await setsDay(repo, 0);
    await repo.saveSettings({ mockPostponedOn: '2026-11-20' });
    const i = await loadDayInput(repo, TODAY);
    expect(i.mock).toEqual({ lastMockAt: at(15, '12:01:00'), logicDays: 2, postponedOn: '2026-11-20', startedMocks: 3 });
  });

  it('a test of any origin starts the week again: the days of sets count from the last one stored', async () => {
    const repo = await usualDay();
    await setsDay(repo, 4);
    await setsDay(repo, 3);
    await test(repo, 'm1', 2, 20);
    await setsDay(repo, 1);
    expect((await loadDayInput(repo, TODAY)).mock).toMatchObject({ lastMockAt: at(2, '12:01:00'), logicDays: 1, startedMocks: 1 });
  });

  it('due (two days of sets behind, no test yet): card 1 is «Как на тесте», about 20 minutes, its two lines and the link to put it off', async () => {
    const repo = await usualDay();
    await setsDay(repo, 2);
    await setsDay(repo, 1);
    const m = await loadHomeModel(repo, TODAY);
    expect(m.cards.logic).toMatchObject({
      part: 'logic',
      mode: 'mock',
      state: 'todo',
      expanded: true,
      title: 'Как на тесте',
      minutesText: `около 20${NB}минут`,
      rows: [],
      notes: ['50 заданий за 15 минут, как на настоящем тесте.', 'Потом — разбор ошибок.'],
      doneLine: null,
      postponeLabel: 'Не сегодня — обычная тренировка',
    });
    expect(m.cards.logic.plan).toEqual(planMock(0));
    expect(m.next).toBe('logic');
  });

  it('put off today («Не сегодня» wrote mockPostponedOn): the usual sets; due again tomorrow', async () => {
    const repo = await usualDay();
    await setsDay(repo, 2);
    await setsDay(repo, 1);
    await repo.saveSettings({ mockPostponedOn: TODAY });
    const m = await loadHomeModel(repo, TODAY);
    expect(m.cards.logic).toMatchObject({ mode: 'sets', title: 'Счёт и логика', postponeLabel: null });
    expect(m.cards.logic.rows.map((r) => r.name)[0]).toBe('Устный счёт');
    expect((await loadHomeModel(repo, dayOf(-1))).cards.logic.mode).toBe('mock');
  });

  it('a week after a test with two days of sets since: due again; with one: the sets (U-R50)', async () => {
    const repo = await usualDay();
    await test(repo, 'm1', 8, 24);
    await setsDay(repo, 7);
    expect((await loadHomeModel(repo, TODAY)).cards.logic.mode).toBe('sets');
    await setsDay(repo, 2);
    expect((await loadHomeModel(repo, TODAY)).cards.logic.mode).toBe('mock');
    expect((await loadHomeModel(repo, TODAY)).cards.logic.plan).toEqual(planMock(1));
  });

  it('done today: the line of its score and level; a result that was not saved: «Сделано»', async () => {
    const repo = await usualDay();
    await setsDay(repo, 2);
    await setsDay(repo, 1);
    await test(repo, 'm0', 0, 27);
    const m = await loadHomeModel(repo, TODAY);
    expect(m.cards.logic).toMatchObject({ mode: 'mock', state: 'done', expanded: false, doneLine: 'Сделано · 27 из 50 · уровень выше среднего', postponeLabel: null, minutesText: '' });
    expect(m.next).toBe('reaction');
    const lost = await usualDay();
    await setsDay(lost, 2);
    await setsDay(lost, 1);
    await test(lost, 'm0', 0, 27, { stored: false });
    expect((await loadHomeModel(lost, TODAY)).cards.logic).toMatchObject({ mode: 'mock', state: 'done', doneLine: 'Сделано' });
  });

  it('a test left before its end stays to do, with the tasks of the next test', async () => {
    const repo = await usualDay();
    await setsDay(repo, 2);
    await setsDay(repo, 1);
    await test(repo, 'gone', 0, 0, { finished: false, stored: false });
    const m = await loadHomeModel(repo, TODAY);
    expect(m.cards.logic).toMatchObject({ mode: 'mock', state: 'todo', plan: planMock(1) });
  });
});
