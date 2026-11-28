import type { Repository } from '../data/repository';
import type { BlockLevelRow, SessionRow, Settings } from '../data/rows';
import { localDayNumber } from '../engine/dates';
import { planDay, type DayInput, type DayPart, type PartId, type PartMode } from '../engine/dayPlan';
import { deriveModuleStates } from '../engine/derive';
import { trainingDayNumber } from '../engine/layouts';
import { currentPhase, firstSessionAt, type PhaseInfo } from '../engine/phases';
import { isDiagnosticDue, type ModuleState, type SessionPlan } from '../engine/planner';
import { computeStreak } from '../engine/streak';
import { BLOCK_MODULE_IDS, isLogicExerciseId, isReactionCardModule, type BlockModuleId, type ModuleId, type SessionKind } from '../engine/types';
import { sessionOutcomes, type ExerciseOutcome } from '../session/resultModel';
import { ALL_DONE_LINE, TAPER_LINE, cardTexts, dateLine, streakLine, testText, type TestKind } from '../session/wording/home';

export interface DayCardModel {
  part: PartId;
  mode: PartMode;
  state: 'todo' | 'started' | 'done';
  title: string;
  minutesText: string;
  /** Развёрнута карточка, которую запускает Enter (§8.2). */
  expanded: boolean;
  /** Развёрнутая: «название — короткая строка» по порядку плана. */
  rows: ReadonlyArray<{ name: string; line: string }>;
  /** Свёрнутая: названия через « · ». */
  compactLine: string;
  /** Пояснения особого дня («50 заданий за 15 минут, как на настоящем тесте.»). */
  notes: readonly string[];
  /** Строка сделанной карточки (§7.9) или null. */
  doneLine: string | null;
  plan: SessionPlan;
  /** «Не сегодня — обычная тренировка» или null. */
  postponeLabel: string | null;
}

/** «Сегодня» (§8.2, §11.5). `cards.logic` is null until task I3 plans the card «Счёт и логика». */
export interface HomeModel {
  dateLine: string;
  test: { kind: TestKind; text: string };
  cards: { logic: DayCardModel | null; reaction: DayCardModel };
  next: PartId | null;
  streakLine: string | null;
  taperLine: string | null;
  allDoneLine: string | null;
}

/**
 * The phase of the day `today` (local YYYY-MM-DD): from the first session of any kind, the test date and the module
 * states. Home (with the states before today) and free training both take it from here (F15, Р10).
 */
export function phaseOfDay(
  states: Record<ModuleId, ModuleState>,
  sessions: readonly Pick<SessionRow, 'startedAt'>[],
  settings: Pick<Settings, 'testDate'>,
  today: string,
): PhaseInfo {
  return currentPhase({ firstSessionAt: firstSessionAt(sessions), today, testDate: settings.testDate, states });
}

/**
 * The ids of the sessions with a block of an exercise of the card «Реакция и внимание» (REACTION_CARD_MODULES: no number
 * series, no set, no test): only their days are training days for the layout of the day (trainingDayNumber, §6.6).
 */
export function card2Sessions(rows: readonly { sessionId: string; module: BlockModuleId }[]): Set<string> {
  return new Set(rows.filter((r) => isReactionCardModule(r.module)).map((r) => r.sessionId));
}

/** The sessions of the series of days (§6.6, decision 37). */
const STREAK_KINDS: ReadonlySet<SessionKind> = new Set<SessionKind>(['logic', 'training', 'mock', 'diagnostic']);

const byTime = (a: string, b: string): number => Date.parse(a) - Date.parse(b);

/** The number of logic items stored with each of `blocks`; read only when one of them is a block of a logic exercise. */
async function itemsOf(repo: Repository, blocks: readonly BlockLevelRow[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!blocks.some((b) => isLogicExerciseId(b.module))) return counts;
  const ids = new Set(blocks.map((b) => b.id));
  for (const i of await repo.listLogicItems()) if (ids.has(i.blockId)) counts.set(i.blockId, (counts.get(i.blockId) ?? 0) + 1);
  return counts;
}

/** What loadDayInput read, for the rest of the model. */
interface DayReading {
  input: DayInput;
  sessions: SessionRow[];
  today: SessionRow[];
  blocks: BlockLevelRow[];
  /** `at` of every stored check, in time order. */
  checks: readonly string[];
  settings: Settings;
}

/**
 * The day of a session is the local day of its startedAt, and its blocks are of that day too (§6.6): a training started
 * at 23:50 and finished at 00:10 is yesterday's. History is every session of another day (one dated after today — a
 * clock moved back — too); the plan of the day reads only the history, so what is done today never changes it
 * (decision 36). The light block rows (listBlockLevels) of every block module, never the full blocks.
 */
async function readDay(repo: Repository, today: string): Promise<DayReading> {
  const [sessions, diagnostics, settings, levels] = await Promise.all([
    repo.listSessions(),
    repo.listDiagnostics(),
    repo.getSettings(),
    Promise.all(BLOCK_MODULE_IDS.map((m) => repo.listBlockLevels(m))),
  ]);
  const blocks = levels.flat().sort((a, b) => byTime(a.startedAt, b.startedAt));
  const day = localDayNumber(today);
  const isToday = (s: SessionRow): boolean => localDayNumber(s.startedAt) === day;
  const history = sessions.filter((s) => !isToday(s));
  const todays = sessions.filter(isToday);
  const historyIds = new Set(history.map((s) => s.id));
  const todayIds = new Set(todays.map((s) => s.id));
  const past = blocks.filter((b) => historyIds.has(b.sessionId));
  const todayBlocks = blocks.filter((b) => todayIds.has(b.sessionId));
  const moduleStates = deriveModuleStates(history, past);
  const items = await itemsOf(repo, todayBlocks);
  const input: DayInput = {
    today,
    phase: phaseOfDay(moduleStates, sessions, settings, today),
    moduleStates,
    todaySessions: todays.map(({ id, kind, startedAt, endedAt }) => ({ id, kind, startedAt, endedAt })),
    todayBlocks: todayBlocks.map((b) => ({ sessionId: b.sessionId, module: b.module, flags: b.flags, items: items.get(b.id) ?? 0 })),
    sessionsBefore: history.length,
    diagnosticDates: diagnostics.map((d) => d.at),
    // Seeds count every check ever started, so an abandoned one is not replayed with the same tables (I5).
    diagnosticsStarted: sessions.filter((s) => s.kind === 'diagnostic').length,
    testDate: settings.testDate,
    checkPostponedOn: settings.checkPostponedOn,
    // The layout rotates over the training days of the card «Реакция и внимание» (T-R64, §6.6).
    layout: { primary: settings.layout, rotation: settings.layoutRotation, trainingDay: trainingDayNumber(sessions, today, card2Sessions(blocks)) },
    // The long series by their flag, whatever the session: the planner needs their dates and their number (F4).
    testFormatRuns: past.filter((b) => b.flags.includes('test_format')).map((b) => b.startedAt),
    logic: null,
    mock: null,
  };
  return { input, sessions, today: todays, blocks, checks: input.diagnosticDates, settings };
}

/** The input of the plan of the day (planDay) for the local day `today` (YYYY-MM-DD), read from the repository. */
export async function loadDayInput(repo: Repository, today: string): Promise<DayInput> {
  return (await readDay(repo, today)).input;
}

/** A day card from its part of the plan; `next` is the card Enter starts, the expanded one. */
function cardModel(part: DayPart, next: PartId | null, o: { firstCheck: boolean; rehearsal: boolean; outcomes: readonly ExerciseOutcome[] }): DayCardModel {
  return { part: part.part, mode: part.mode, state: part.state, expanded: part.part === next, plan: part.plan, ...cardTexts(part, o) };
}

/**
 * Everything «Сегодня» shows at the local date `today` (YYYY-MM-DD): the plan of the day (planDay) and its words; a check
 * offered while the last one is less than two weeks old is a rehearsal of the taper and says so (U-R40). A done
 * training card says how its results went, by the verdicts sessionOutcomes gives today's trainings — the ones their
 * result cards showed (Review Focus 2); only then are the full blocks read. The series of days counts the sessions of
 * both cards and the checks that finished or stored a block, on the day they started (§6.6).
 */
export async function loadHomeModel(repo: Repository, today: string): Promise<HomeModel> {
  const day = await readDay(repo, today);
  const plan = planDay(day.input);
  const r = plan.reaction;
  const trainings = day.today.filter((s) => s.kind === 'training').map((s) => s.id);
  const outcomes = r.state === 'done' && r.mode === 'training' ? sessionOutcomes(await repo.listBlocks(), day.sessions, trainings) : [];
  const withBlocks = new Set(day.blocks.map((b) => b.sessionId));
  const trained = day.sessions.filter((s) => STREAK_KINDS.has(s.kind) && (s.endedAt !== null || withBlocks.has(s.id))).map((s) => s.startedAt);
  return {
    dateLine: dateLine(today),
    test: testText(day.settings.testDate, today),
    cards: { logic: null, reaction: cardModel(r, plan.next, { firstCheck: day.checks.length === 0, rehearsal: !isDiagnosticDue(day.checks.at(-1) ?? null, today), outcomes }) },
    next: plan.next,
    streakLine: streakLine(computeStreak(trained, today)),
    taperLine: day.input.phase.phase === 'taper' ? TAPER_LINE : null,
    allDoneLine: plan.next === null ? ALL_DONE_LINE : null,
  };
}
