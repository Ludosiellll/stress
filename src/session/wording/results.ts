import { NBSP, noBreakUnits, plural, ruInt } from '../../engine/text';
import type { KeyKind, VerdictId } from '../../engine/verdict';
import { dated, dayMonth, timeText } from './result';

/**
 * The words of «Результаты» (spec §7.11): the rows of «Счёт и логика», «Реакция и внимание» and «Память», the exercise
 * page, the rows of the checks. The numbers come rounded as the card shows them (resultsModel takes them from the same
 * functions); this file only writes them. A number keeps its unit on its line (noBreakUnits).
 */

/** The kinds of the rows of sections 3 and 4; the sets of section 2 have their own words below. */
export type RowKind = Exclude<KeyKind, 'set_correct'>;

const ms = (n: number): string => `${ruInt(n)} мс`;
const percent = (n: number): string => `${ruInt(n)} %`;

/** «Обычно сейчас»: the number as on the card, without «обычно» — «231 мс», «мимо на 24 мс», «1 мин 52 с», «запоминаешь 85 %». */
const NOW_TEXT: Readonly<Record<RowKind, (v: number) => string>> = {
  speed_ms: ms,
  miss_ms: (v) => `мимо на ${ms(v)}`,
  table_s: timeText,
  memory_percent: (v) => `запоминаешь ${percent(v)}`,
};

/** «Две недели назад», short after the first column: «244 мс», «на 31 мс», «2 мин 05 с», «80 %». */
const THEN_TEXT: Readonly<Record<RowKind, (v: number) => string>> = {
  speed_ms: ms,
  miss_ms: (v) => `на ${ms(v)}`,
  table_s: timeText,
  memory_percent: percent,
};

/** The number of a page line, as «Лучший результат» of the card writes it: «231 мс», «мимо на 24 мс», «85 %». */
const PAGE_TEXT: Readonly<Record<RowKind, (v: number) => string>> = {
  speed_ms: ms,
  miss_ms: (v) => `мимо на ${ms(v)}`,
  table_s: timeText,
  memory_percent: percent,
};

export function keyText(kind: RowKind, value: number): string {
  return noBreakUnits(NOW_TEXT[kind](value));
}

export function thenText(kind: RowKind, value: number): string {
  return noBreakUnits(THEN_TEXT[kind](value));
}

const TREND_WORDS: Readonly<Record<Exclude<VerdictId, 'first'>, string>> = { better: 'лучше', usual: 'так же', worse: 'слабее' };

/** The word of a row: «обычно сейчас» against «две недели назад» by the tolerance of §7.2. */
export function trendWord(v: Exclude<VerdictId, 'first'>): string {
  return TREND_WORDS[v];
}

/**
 * The empty cells of a row (§7.11): no result yet; results, but none within the 60 days of «обычно» (a line the spec
 * does not have); none two weeks ago; two weeks ago another variant was played.
 */
export const RESULTS_EMPTY = {
  never: 'ещё не тренировал',
  long: 'давно не тренировал',
  noData: 'нет данных',
  noCompare: 'сравнить пока не с чем',
} as const;

/** The fixed words of the page and of the exercise page. */
export const RESULTS_TEXT = {
  logic: 'Счёт и логика',
  usualRight: 'обычно верно',
  difficulty: 'сложность',
  reaction: 'Реакция и внимание',
  memory: 'Память',
  checks: 'Проверки',
  usualNow: 'обычно сейчас',
  twoWeeksAgo: 'две недели назад',
  more: 'Подробнее',
  moreNote: 'графики и таблицы по каждому упражнению',
  back: 'Назад',
  train: 'Тренировать отдельно',
  loading: 'Загрузка…',
  loadError: 'Не удалось загрузить данные',
  retry: 'Повторить',
} as const;

export const chartEmptyLine = 'График появится после двух тренировок.';

/** The unit of the chart's vertical axis. */
export const CHART_Y_LABELS: Readonly<Record<RowKind, string>> = { speed_ms: 'мс', miss_ms: 'мимо, мс', table_s: 'с', memory_percent: '%' };

/** «Обычно: 231 мс». */
export function usualLine(kind: RowKind, value: number): string {
  return noBreakUnits(`Обычно: ${PAGE_TEXT[kind](value)}`);
}

/** «Лучший: 218 мс (12 ноября)»; «(сегодня)» on the day of `today`, the year of another year. */
export function bestLine(kind: RowKind, value: number, at: string, today: Date): string {
  return noBreakUnits(`Лучший: ${PAGE_TEXT[kind](value)}${dated(at, today)}`);
}

// ---------- «Счёт и логика» (section 2 and its page) ----------

/** «18 из 20»: «обычно» of the sets now (§7.2) out of the tasks of a set. */
export function usualSetText(right: number, of: number): string {
  return `${ruInt(right)} из ${ruInt(of)}`;
}

/** The word about the difficulty of a row (§7.11): by the rating now against two weeks ago. */
export type DifficultyWord = 'few' | 'up' | 'down' | 'same';
const DIFFICULTY_WORDS: Readonly<Record<DifficultyWord, string>> = { few: 'мало данных', up: 'растёт', down: 'снижается', same: 'без изменений' };

export function difficultyWord(w: DifficultyWord): string {
  return DIFFICULTY_WORDS[w];
}

/** Under the chart of the rating: what its height means — the rating itself is never a number on screen (U-R37). */
export const RATING_CHART_NOTE = 'Чем выше линия, тем сложнее задания, которые ты решаешь.';

/** What a screen reader says for the chart of the rating: «Сложность заданий после каждого из 9 наборов, с 9 октября по 27 ноября.» */
export function ratingChartLabel(sets: number, from: string, to: string): string {
  return `Сложность заданий после каждого из ${ruInt(sets)}${NBSP}${plural(sets, 'набора', 'наборов', 'наборов')}, с ${from} по ${to}.`;
}

/** The day of a point of the chart: «27 ноября», with the year when it is another one than `today`'s. */
export function chartDay(iso: string, today: Date): string {
  const d = new Date(iso);
  const year = d.getFullYear() === today.getFullYear() ? '' : ` ${String(d.getFullYear())}`;
  return `${dayMonth(d)}${year}`;
}

/** «Обычно верно: 18 из 20». */
export function usualSetLine(right: number, of: number): string {
  return `Обычно верно: ${usualSetText(right, of)}`;
}

/** «Лучший набор: 20 из 20 (19 октября)»; «(сегодня)» on the day of `today`, the year of another year. */
export function bestSetLine(right: number, of: number, at: string, today: Date): string {
  return `Лучший набор: ${usualSetText(right, of)}${dated(at, today)}`;
}

/** The name a screen reader says for a row of section 2: «Устный счёт: обычно верно 18 из 20, сложность растёт». */
export function logicRowLabel(r: { title: string; usual: string; word: string | null }): string {
  if (r.word === null) return `${r.title}: ${r.usual}`;
  const usual = /\d/u.test(r.usual) ? `${RESULTS_TEXT.usualRight} ${r.usual}` : r.usual;
  return `${r.title}: ${usual}, ${RESULTS_TEXT.difficulty} ${r.word}`;
}

/** «Проверка 2 · 13 ноября»; the number alone when the date cannot be read. */
export function checkTitle(n: number, at: string, today: Date): string {
  const t = Date.parse(at);
  if (Number.isNaN(t)) return `Проверка ${String(n)}`;
  const d = new Date(t);
  const year = d.getFullYear() === today.getFullYear() ? '' : ` ${String(d.getFullYear())}`;
  return `Проверка ${String(n)} · ${dayMonth(d)}${year}`;
}

/** «На последней проверке: 7 цифр подряд.» */
export function spanLine(n: number): string {
  return `На последней проверке: ${ruInt(n)}${NBSP}${plural(n, 'цифра', 'цифры', 'цифр')} подряд.`;
}

/** The name a screen reader says for a row: «Простая реакция: обычно сейчас 231 мс, две недели назад 244 мс, лучше». */
export function rowLabel(r: { title: string; now: string | null; then: string | null; word: string | null }): string {
  // «Память: ещё не тренировал» — the empty cells of a row say nothing more.
  if (r.now !== null && r.then === null && r.word === null) return `${r.title}: ${r.now}`;
  const parts = [
    r.now === null ? null : `${RESULTS_TEXT.usualNow} ${r.now}`,
    r.then === null ? null : `${RESULTS_TEXT.twoWeeksAgo} ${r.then}`,
    r.word,
  ].filter((x): x is string => x !== null);
  return parts.length === 0 ? r.title : `${r.title}: ${parts.join(', ')}`;
}
