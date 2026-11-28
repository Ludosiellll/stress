import { daysBetween, signedDaysBetween } from '../../engine/dates';
import type { DayPart, PartId, PartMode } from '../../engine/dayPlan';
import type { Segment } from '../../engine/planner';
import { NBSP, plural } from '../../engine/text';
import { isModuleId } from '../../engine/types';
import { mockLevelOf } from '../../engine/mockPlan';
import { EXERCISES } from '../../modules/registry';
import type { ExerciseOutcome } from '../resultModel';
import { LEVEL_WORDS, MOCK_CARD_NOTES } from './mock';
import { resultTitle } from './result';

/**
 * The words of «Сегодня» (spec §8.2, §7.9): the date, the test, the two day cards, the lines under them. A number keeps
 * its noun on its line (a no-break space between them).
 */

const WEEKDAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** «{N} {noun}» with a no-break space. */
const count = (n: number, one: string, few: string, many: string): string => `${String(n)}${NBSP}${plural(n, one, few, many)}`;
const days = (n: number): string => count(n, 'день', 'дня', 'дней');

/** «Пятница, 27 ноября» for the local day `today` (YYYY-MM-DD). */
export function dateLine(today: string): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[weekday] ?? ''}, ${String(d)} ${MONTHS[m - 1] ?? ''}`;
}

export type TestKind = 'days' | 'today' | 'past' | 'unset';

/** The test date at the top of «Сегодня»; `unset` is the text of the link to the settings. */
export function testText(testDate: string | null, today: string): { kind: TestKind; text: string } {
  if (testDate === null) return { kind: 'unset', text: 'Указать дату теста' };
  const left = signedDaysBetween(today, testDate);
  if (left > 0) return { kind: 'days', text: `До теста ${days(left)}` };
  if (left === 0) return { kind: 'today', text: 'Тест сегодня' };
  return { kind: 'past', text: 'Дата теста прошла — обнови её в настройках.' };
}

/** The names of the two cards (§6.1). */
export const CARD_NAMES: Readonly<Record<PartId, string>> = { logic: 'Счёт и логика', reaction: 'Реакция и внимание' };

/** A card on its special day is named after it (§6.5). */
const TITLES: Readonly<Record<PartMode, string>> = { sets: CARD_NAMES.logic, mock: 'Как на тесте', training: CARD_NAMES.reaction, check: 'Проверка' };

/** «около {N} {минут}», at least one minute. */
export function minutesText(minutes: number): string {
  const n = Math.max(1, minutes);
  return `около ${count(n, 'минуты', 'минут', 'минут')}`;
}

/**
 * A row of an expanded card: «{название} — {cardLine}» (§8.3); the warm-up «Разминка — простая реакция, {N} {минуты}»,
 * the long series «Длинная серия: {упражнение} — {N} {сигналов} подряд», the boosted exercise «Усиленное: {упражнение} —
 * труднее обычного». The names are those of the result cards (resultTitle).
 */
export function cardRow(s: Segment): { name: string; line: string } {
  const { module } = s;
  const plain = { name: EXERCISES[module].title, line: EXERCISES[module].cardLine };
  // A set of «Счёт и логика» and «Как на тесте» are their exercise; the purposes below are those of the eleven modules.
  if (!isModuleId(module)) return plain;
  switch (s.purpose) {
    case 'warmup':
      return { name: resultTitle({ exercise: module, identity: 'warmup' }), line: `простая реакция, ${count(Math.round(s.budgetMs / 60_000), 'минута', 'минуты', 'минут')}` };
    case 'test_format':
      return { name: resultTitle({ exercise: module, identity: 'long_run' }), line: `${count(s.trialCount ?? 0, 'сигнал', 'сигнала', 'сигналов')} подряд` };
    case 'finisher':
      return { name: resultTitle({ exercise: module, identity: 'boosted' }), line: 'труднее обычного' };
    default:
      return plain;
  }
}

/** A collapsed card: the names of its rows through « · », in the order of the plan. */
export function compactLine(segments: readonly Segment[]): string {
  return segments.map((s) => cardRow(s).name).join(' · ');
}

const DONE = 'Сделано';

/**
 * The line of a done card (§7.9) from the verdicts of its results: all usual or better; something weaker, named through
 * a comma, each name once; only first results; otherwise «Сделано». No two exercises add up to one number (§7.12, 6).
 */
export function doneLine(outcomes: readonly Pick<ExerciseOutcome, 'exercise' | 'identity' | 'verdict'>[]): string {
  const verdicts = outcomes.map((o) => o.verdict);
  if (verdicts.length > 0 && verdicts.every((v) => v === 'better' || v === 'usual')) return `${DONE} · всё как обычно или лучше`;
  const weaker = [...new Set(outcomes.filter((o) => o.verdict === 'worse').map(resultTitle))];
  if (weaker.length > 0) return `${DONE} · слабее обычного: ${weaker.join(', ')}`;
  if (verdicts.length > 0 && verdicts.every((v) => v === 'first')) return `${DONE} · первые результаты записаны`;
  return DONE;
}

/** The line of a done «Как на тесте» (§7.9): «Сделано · {балл} из 50 · уровень {слово}», the level of the score (mockLevelOf). */
export function mockDoneLine(score: number, total: number): string {
  return `${DONE} · ${String(score)} из ${String(total)} · уровень ${LEVEL_WORDS[mockLevelOf(score, total)]}`;
}

export const POSTPONE_LABEL = 'Не сегодня — обычная тренировка';
const CHECK_NOTE = 'Раз в две недели: те же упражнения, чтобы увидеть, что изменилось.';
const FIRST_CHECK_NOTE = 'Первый замер: с ним будем сравнивать следующие.';
/** A check offered in the taper as a rehearsal, the last one less than two weeks old (ruling U-R40). */
const REHEARSAL_NOTE = 'Перед тестом: те же упражнения, чтобы увидеть, что изменилось.';

/** The line of a done card by its mode (§7.9). */
function doneTextOf(mode: PartMode, o: { outcomes: readonly ExerciseOutcome[]; mock?: { score: number; total: number } | null }): string {
  if (mode === 'check') return DONE;
  if (mode === 'mock') return o.mock == null ? DONE : mockDoneLine(o.mock.score, o.mock.total);
  return doneLine(o.outcomes);
}

/** What a day card says (§8.2). */
export interface CardTexts {
  title: string;
  minutesText: string;
  rows: ReadonlyArray<{ name: string; line: string }>;
  compactLine: string;
  notes: readonly string[];
  doneLine: string | null;
  postponeLabel: string | null;
}

/**
 * The texts of a day card. A training: its rows and names from the plan. «Проверка»: «10 упражнений, около 30 минут»,
 * one line of why — the first check says it is the first, a rehearsal of the taper (`rehearsal`: the last check is less
 * than two weeks old) that it comes before the test — and the link that puts it off; the same line stands for its names
 * when the card is collapsed. A done card: the line of §7.9 and no minutes (it has nothing left); a done check says
 * «Сделано» until task U7 gives it the top line of the check's result; a done «Как на тесте» the line of its score
 * (`mock`, the test done today; «Сделано» without it). `firstCheck`: no check is stored yet; `outcomes`: the results of
 * a done card.
 */
export function cardTexts(
  part: DayPart,
  o: { firstCheck: boolean; rehearsal: boolean; outcomes: readonly ExerciseOutcome[]; mock?: { score: number; total: number } | null },
): CardTexts {
  const done = part.state === 'done';
  const doneText = done ? doneTextOf(part.mode, o) : null;
  if (part.mode === 'check') {
    const note = o.firstCheck ? FIRST_CHECK_NOTE : o.rehearsal ? REHEARSAL_NOTE : CHECK_NOTE;
    const exercises = count(part.plan.segments.length, 'упражнение', 'упражнения', 'упражнений');
    return {
      title: TITLES.check,
      minutesText: done ? '' : `${exercises}, ${minutesText(part.minutes)}`,
      rows: [],
      compactLine: note,
      notes: [note],
      doneLine: doneText,
      postponeLabel: done ? null : POSTPONE_LABEL,
    };
  }
  if (part.mode === 'mock') {
    return {
      title: TITLES.mock,
      minutesText: done ? '' : minutesText(part.minutes),
      rows: [],
      compactLine: MOCK_CARD_NOTES[0] ?? '',
      notes: MOCK_CARD_NOTES,
      doneLine: doneText,
      postponeLabel: done ? null : POSTPONE_LABEL,
    };
  }
  return {
    title: TITLES[part.mode],
    minutesText: done ? '' : minutesText(part.minutes),
    rows: part.plan.segments.map(cardRow),
    compactLine: compactLine(part.plan.segments),
    notes: [],
    doneLine: doneText,
    postponeLabel: null,
  };
}

/** «Тренируешься {N} {дней} подряд» from two days on; null below. */
export function streakLine(n: number): string | null {
  return n >= 2 ? `Тренируешься ${days(n)} подряд` : null;
}

export const TAPER_LINE = 'Последние дни перед тестом: тренировки короче. Тренируйся утром и высыпайся.';
export const ALL_DONE_LINE = 'На сегодня всё. До завтра.';
export const START_LABEL = 'Начать';
export const CONTINUE_LABEL = 'Продолжить';

/** When an exercise was done last (§8.10): «сегодня», «вчера», «{N} {дней} назад», «ещё не делал». */
export function lastDoneText(lastIso: string | null, today: string): string {
  if (lastIso === null) return 'ещё не делал';
  const n = daysBetween(lastIso, today);
  if (n === 0) return 'сегодня';
  if (n === 1) return 'вчера';
  return `${days(n)} назад`;
}
