import { isPatternId, LESSON_IDS, patternOwner, type LessonId, type PatternId } from '../../engine/types';
import { MINUS, noBreakUnits, plural, ruInt } from '../../engine/text';
import { shownValue } from '../../engine/verdict';
import type { ColumnLayout } from '../../modules/arith/column';
import { LESSONS } from '../../modules/lessons';
import type { StoredMemoryMode } from '../../modules/memory/params';
import { TRAINING_SERIES_PATTERNS } from '../../modules/numseries/tasks';
import { EXERCISES } from '../../modules/registry';
import { patternNames, type PatternNames } from '../../modules/tasks/names';
import type { Prompt } from '../../modules/tasks/types';
import type { DetailId, DetailRef, ExerciseOutcome, FlagId, KeyUnit, Mistake, ResultFlag, ResultIdentity, TipId, TipRef, Verdict, WarmupToday } from '../resultModel';
import { givenText, rightText, solutionSteps } from './task';

/**
 * The result card in plain words (spec §7.1–§7.7): the strings of an ExerciseOutcome. Every number comes from the
 * outcome as it is — this file formats, it never counts or rounds on its own (times round through shownValue, the
 * rounding the verdict compared). Numbers keep their units on their line (noBreakUnits).
 */

export interface ResultCardView {
  title: string;
  world: 'paper' | 'device';
  verdict: Verdict | null;
  verdictText: string | null;
  keyLine: string | null;
  tip: string | null;
  difficulty: string | null;
  /** Одно предложение-пометка или null. */
  flag: string | null;
  details: ReadonlyArray<{ label: string; value: string }>;
  mistakes: readonly MistakeView[];
}

export interface MistakeView {
  /** The number of the task in its set or test: «Задание 4» (§8.8). */
  number: number;
  prompt: Prompt;
  given: string;
  right: string;
  solution: readonly string[];
  column: ColumnLayout | null;
  flagRef: { pattern: PatternId; seed: number; targetD: number; given: string | null };
}

// ---------- numbers ----------

/** A whole number as the texts write it (ruInt: «−», groups from 10 000); a fraction with a decimal comma. */
function int(n: number): string {
  if (Number.isSafeInteger(n)) return ruInt(n);
  return `${n < 0 ? MINUS : ''}${String(Math.abs(n)).replace('.', ',')}`;
}

const ms = (n: number): string => `${int(n)} мс`;
const percent = (n: number): string => `${int(n)} %`;
const outOf = (a: number, b: number): string => `${int(a)} из ${int(b)}`;
const times = (n: number): string => `${int(n)} ${plural(n, 'раз', 'раза', 'раз')}`;

const MINUTE_S = 60;

/**
 * A time in seconds (spec §7.2, «Запись времени»): below a minute with a tenth, «38,4 с»; from a minute
 * «{м} мин {сс} с» in whole seconds, «1 мин 32 с». Rounded by shownValue('table_s'), as the verdict compares it.
 */
export function timeText(seconds: number): string {
  const v = shownValue('table_s', seconds);
  if (v < MINUTE_S) return noBreakUnits(`${v.toFixed(1).replace('.', ',')} с`);
  const minutes = Math.floor(v / MINUTE_S);
  const rest = String(v - minutes * MINUTE_S).padStart(2, '0');
  return noBreakUnits(`${String(minutes)} мин ${rest} с`);
}

/** A time limit as set: whole seconds, never in minutes («Время на таблицу: 120 с», §7.6). */
const limit = (s: number): string => `${int(s)} с`;

const withUsual = (first: string, usual: number | null, format: (u: number) => string): string =>
  usual === null ? first : `${first} · обычно ${format(usual)}`;

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const sameDay = (a: Date, b: Date): boolean => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** «27 ноября»: the local day and month of `d`. */
export function dayMonth(d: Date): string {
  return `${String(d.getDate())} ${MONTHS[d.getMonth()] ?? ''}`;
}

/**
 * « (12 ноября)» — the local day of `iso`; « (сегодня)» on the day of `today`; another year than `today`'s carries the
 * year, « (4 ноября 2025)» (ruling U-R23). Nothing for an unreadable date.
 */
export function dated(iso: string | null, today: Date): string {
  const t = iso === null ? NaN : Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  if (sameDay(d, today)) return ' (сегодня)';
  const year = d.getFullYear() === today.getFullYear() ? '' : ` ${String(d.getFullYear())}`;
  return ` (${dayMonth(d)}${year})`;
}

// ---------- the verdict and the title ----------

const VERDICT_WORDS: Readonly<Record<Verdict, string>> = {
  better: 'Лучше обычного',
  usual: 'Как обычно',
  worse: 'Слабее обычного',
  first: 'Первый результат',
};

/** The verdict in words (§7.2); «Без оценки» without one. */
export function verdictWord(v: Verdict | null): string {
  return v === null ? 'Без оценки' : VERDICT_WORDS[v];
}

const TITLES: Readonly<Record<ResultIdentity, (name: string) => string>> = {
  main: (name) => name,
  set: (name) => name,
  warmup: () => 'Разминка',
  long_run: (name) => `Длинная серия: ${name.toLowerCase()}`,
  boosted: (name) => `Усиленное: ${name.toLowerCase()}`,
};

/** The title of a result (§7.1): the exercise, «Разминка», «Длинная серия: …», «Усиленное: …»; Home names results by it. */
export function resultTitle(o: Pick<ExerciseOutcome, 'exercise' | 'identity'>): string {
  return TITLES[o.identity](EXERCISES[o.exercise].title);
}

// ---------- the key line ----------

/** The unit of a result's number, also when it has none (an unfinished table). */
function unitOf(o: ExerciseOutcome): KeyUnit {
  if (o.key !== null) return o.key.unit;
  if (o.identity === 'set') return 'count';
  switch (o.exercise) {
    case 'rdo':
      return 'miss_ms';
    case 'gorbov':
    case 'schulte':
      return 's';
    case 'memory':
      return 'percent';
    default:
      return 'ms';
  }
}

/** The number written by its unit, as «Лучший результат» shows it. */
const VALUE_TEXT: Readonly<Record<KeyUnit, (nums: readonly number[]) => string>> = {
  ms: ([a = 0]) => ms(a),
  miss_ms: ([a = 0]) => `мимо на ${ms(a)}`,
  s: ([a = 0]) => timeText(a),
  percent: ([a = 0]) => percent(a),
  count: ([a = 0, b]) => (b === undefined ? int(a) : outOf(a, b)),
};

/** «286 мс · обычно 301 мс» and the other lines of §7.2 (column «Строка на карточке»); without «обычно» the first half. */
const KEY_LINES: Readonly<Record<KeyUnit, (o: ExerciseOutcome, key: NonNullable<ExerciseOutcome['key']>) => string>> = {
  ms: (o, k) => withUsual(ms(k.value), o.usual, ms),
  miss_ms: (o, k) => withUsual(`В среднем мимо на ${ms(k.value)}`, o.usual, ms),
  s: (o, k) => withUsual(`${o.exercise === 'gorbov' ? 'Чередование цветов: ' : 'Таблица за '}${timeText(k.value)}`, o.usual, timeText),
  percent: (o, k) => withUsual(`Запомнил ${percent(k.value)}`, o.usual, percent),
  count: (o, k) => withUsual(`Верно ${k.of === null ? int(k.value) : outOf(k.value, k.of)}`, o.usual, int),
};

function keyLine(o: ExerciseOutcome): string | null {
  if (o.unfinished) return withUsual('Не закончил за отведённое время', o.usual, timeText);
  return o.key === null ? null : KEY_LINES[o.key.unit](o, o.key);
}

/**
 * Today's warm-up, which has no card (§7.2): «286 мс · обычно 301 мс»; after one or two earlier warm-ups
 * «286 мс · „обычно“ появится после трёх разминок»; the first one alone.
 */
export function warmupLine(w: Pick<WarmupToday, 'ms' | 'usualMs' | 'days'>): string {
  const today = ms(shownValue('speed_ms', w.ms));
  if (w.usualMs !== null) return noBreakUnits(`${today} · обычно ${ms(shownValue('speed_ms', w.usualMs))}`);
  return noBreakUnits(w.days >= 1 && w.days <= 2 ? `${today} · „обычно“ появится после трёх разминок` : today);
}

// ---------- the tip ----------

/** `n` is set by resultModel on every tip that names a count. */
const count = (t: TipRef): number => t.n ?? 0;
const cost = (t: TipRef): number => t.ms ?? 0;

/**
 * The names of a kind (§2.13); null for a text that is no kind and for a number-series family that is never trained
 * (TRAINING_SERIES_PATTERNS: a held-out family has none).
 */
function namesOf(p: string | null | undefined): PatternNames | null {
  if (p === null || p === undefined || !isPatternId(p)) return null;
  if (patternOwner(p) === 'numseries' && !(TRAINING_SERIES_PATTERNS as readonly PatternId[]).includes(p)) return null;
  return patternNames(p);
}

/** Rule 3 of the sets; also the text of rule 2 whose kind has no names. */
const SCATTERED = 'Ошибки в разных заданиях — посмотри разбор.';
/** The same on the end of the card, which has no review to open (§7.9, U-R52). */
const SCATTERED_ON_CARD = 'Ошибки в разных заданиях.';

/** Rule 2 of the sets (§7.4): «Чаще всего ошибался в заданиях {tipName}. {advice}». */
function weakestKind(t: TipRef): string {
  const names = namesOf(t.pattern);
  return names === null ? SCATTERED : `Чаще всего ошибался в заданиях ${names.tipName}. ${names.advice}`;
}

/** The tip tables of §7.4, one text per row. */
const TIPS: Readonly<Record<TipId, (t: TipRef) => string>> = {
  r_nogo: (t) => `${times(count(t))} нажал, когда было нельзя. Сначала узнай сигнал — потом нажимай.`,
  r_wrong_key: (t) => `${times(count(t))} нажал не ту клавишу. Лучше чуть медленнее, но точно.`,
  r_early: (t) => `${times(count(t))} нажал раньше сигнала. Дождись сигнала — потом нажимай.`,
  r_missed: (t) => `${times(count(t))} не успел нажать. Смотри в центр экрана и держи палец на клавише.`,
  r_slower: () => 'Сегодня медленнее обычного. Так бывает — работай спокойно и точно.',
  r_uneven: () => 'Нажимал неровно: то быстро, то с задержкой. Держи один темп.',
  r_stroop_cost: (t) => `Несовпадение цвета и слова замедляет тебя на ${ms(cost(t))}. Смотри на цвет, не читай слово.`,
  r_switch_cost: (t) => `После смены правила ты отвечаешь на ${ms(cost(t))} дольше. Читай подсказку сразу, как она появилась.`,
  r_noise_cost: (t) => `Помехи замедляют тебя на ${ms(cost(t))}. Смотри только в центр.`,
  r_faster: () => 'Быстрее обычного и без лишних ошибок.',
  r_one_error: () => 'Одна ошибка — почти чисто.',
  r_clean: () => 'Ошибок нет, темп ровный.',
  r_few_errors: () => 'Ошибок мало — так держать.',
  d_early: (t) => `${times(count(t))} нажал слишком рано. Веди точку взглядом до самой отметки.`,
  d_bias_early: () => 'Чаще нажимаешь чуть раньше. Подожди долю секунды.',
  d_bias_late: () => 'Чаще нажимаешь чуть позже. Начинай движение заранее.',
  d_worse: () => 'Сегодня попадаешь менее точно, чем обычно. Следи за точкой, а не за отметкой.',
  d_better: () => 'Точнее обычного.',
  d_even: () => 'Попадаешь ровно, без перекоса.',
  t_unfinished: () => 'Не успел закончить таблицу. Веди взгляд по строкам и не возвращайся назад.',
  t_extra: (t) => `Много лишних нажатий: ${int(count(t))}. Сначала найди число глазами, потом нажимай.`,
  t_slower: () => 'Сегодня медленнее обычного. Смотри в центр таблицы и ищи боковым зрением.',
  t_faster: () => 'Быстрее обычного.',
  t_no_extra: () => 'Без лишних нажатий.',
  t_few_extra: () => 'Лишних нажатий мало.',
  m_hard: () => 'Ряд пока даётся трудно. Дели его на группы по три.',
  m_positions: () => 'Чаще всего ошибка в одной-двух позициях. Проговаривай ряд про себя.',
  m_worse: () => 'Сегодня запоминается хуже обычного. Не торопись с вводом.',
  m_better: () => 'Запоминаешь лучше обычного.',
  m_good: () => 'Хорошо держишь ряд в памяти.',
  s_timeouts: (t) => `${int(count(t))} ${plural(count(t), 'задание', 'задания', 'заданий')} не успел. Сначала точность — скорость придёт сама.`,
  s_pattern: weakestKind,
  s_scattered: () => SCATTERED,
  s_all_correct: () => 'Все ответы верные.',
};

// ---------- the difficulty ----------

type Difficulty = NonNullable<ExerciseOutcome['difficulty']>;

const CHANGES: Readonly<Record<Difficulty['change'], string>> = {
  harder: 'Дальше будет чуть сложнее',
  same: 'Сложность останется такой же',
  easier: 'Дальше будет чуть легче',
};

/** §7.5: the reason, only where the words part from the verdict. */
const REASONS: Readonly<Record<NonNullable<Difficulty['reason']>, string>> = {
  interrupted: 'одна часть была прервана',
  errors: 'мешали ошибки',
  accurate: 'ошибок почти нет',
  uneven: 'нажимал неровно',
};

/**
 * A set rated «сложнее» with «Слабее обычного» (ruling U-R35): the pace rose on the last 10–20 tasks or the rating rose,
 * so the reason speaks of the recent sets, never of today's errors next to their count.
 */
const SET_REASONS: Readonly<Partial<Record<NonNullable<Difficulty['reason']>, string>>> = {
  accurate: 'в последних наборах почти все ответы верные',
};

function difficultyText(d: Difficulty, identity: ResultIdentity): string {
  if (d.reason === null) return `${CHANGES[d.change]}.`;
  const reason = (identity === 'set' ? SET_REASONS[d.reason] : undefined) ?? REASONS[d.reason];
  return `${CHANGES[d.change]}: ${reason}.`;
}

/** The text of a tip (§7.4), its numbers kept on their line. */
export function tipText(t: TipRef): string {
  return noBreakUnits(TIPS[t.id](t));
}

/** A tip on the end of the card (§7.9): as tipText, but no «— посмотри разбор», a review that screen cannot open (U-R52). */
export function cardTipText(t: TipRef): string {
  const text = TIPS[t.id](t);
  return noBreakUnits(text === SCATTERED ? SCATTERED_ON_CARD : text);
}

// ---------- the flags ----------

/** §7.7, one sentence per row. */
const FLAGS: Readonly<Record<FlagId, (f: ResultFlag) => string>> = {
  unreliable_all: () => 'Компьютер притормозил — результат мог получиться неточным и не засчитан.',
  unreliable_some: (f) =>
    (f.n ?? 1) >= 2 ? 'В нескольких частях компьютер притормозил — они в результат не вошли.' : 'В одной из частей компьютер притормозил — она в результат не вошла.',
  interrupted: (f) =>
    (f.n ?? 1) >= 2 ? 'Несколько частей были прерваны и считаются неудачными.' : 'Одна часть была прервана и считается неудачной.',
  boosted: () => 'Это усиленное упражнение — оно труднее обычных. На сложность оно не влияет.',
  mix: () => 'Каждая вторая часть была усиленной — в результат они не вошли.',
  long_run: (f) =>
    f.n === undefined
      ? 'Это длинная серия, как на отборе. На сложность она не влияет.'
      : `Это длинная серия: ${int(f.n)} ${plural(f.n, 'сигнал', 'сигнала', 'сигналов')} подряд, как на отборе. На сложность она не влияет.`,
  slow_warmup: () => 'Разминка сегодня медленнее обычного — работай спокойно, без спешки.',
  fatigue: () => 'Похоже на усталость — последние части на сложность не влияют.',
  no_sound: () => 'Звук не воспроизводился: проверь наушники и громкость помех в настройках.',
  calibration: () => 'Первые тренировки: сложность подбирается и меняется быстро.',
  new_variant: () => 'Задание стало сложнее — сравнить пока не с чем.',
  new_keys: () => 'Сегодня другие кнопки — первые нажатия обычно медленнее.',
};

// ---------- «Подробнее» ----------

type Pair = readonly [label: string, value: string];
type DetailText = (d: DetailRef, o: ExerciseOutcome, today: Date) => Pair | null;

const one =
  (label: string, format: (a: number) => string): DetailText =>
  (d) => {
    const [a] = d.nums;
    return a === undefined ? null : [label, format(a)];
  };

const two =
  (label: string, format: (a: number, b: number) => string): DetailText =>
  (d) => {
    const [a, b] = d.nums;
    return a === undefined || b === undefined ? null : [label, format(a, b)];
  };

/** A number against its «обычно» when there is one: the warm-up rows. */
const againstUsual =
  (label: string): DetailText =>
  (d) => {
    const [a, b] = d.nums;
    return a === undefined ? null : [label, withUsual(ms(a), b ?? null, ms)];
  };

/** A cost of zero or less slows nothing: «нет», as «Перекос: нет» (ruling U-R19); the sign alone decides. */
const slowsBy = (cost: number, shown: string): string => (cost <= 0 ? 'нет' : shown);

/**
 * The band labels as stored by the modules (§1.3, frozen) → as the card shows them (ruling U-R17): «no-go» is a word
 * of the glossary's left column; «Нажать или удержаться» says it in the card's own words.
 */
const BAND_LABEL_REPLACEMENTS: ReadonlyArray<readonly [from: RegExp, to: string]> = [
  [/^no-go (\d+ %)/u, 'нельзя нажимать на $1 сигналов'],
  [/^no-go — /u, 'нельзя нажимать на '],
];

/** A band label as «Условия» shows it. */
export function shownBandLabel(label: string): string {
  return BAND_LABEL_REPLACEMENTS.reduce((t, [from, to]) => t.replace(from, to), label);
}

const MEMORY_MODES: Readonly<Record<StoredMemoryMode, string>> = {
  digits: 'Цифры',
  positions: 'Клетки',
  card3x3: 'Карточка 3×3',
  letters: 'Буквы',
  card: 'Карточка',
};
const MEMORY_MODE_LABELS: ReadonlyMap<string, string> = new Map(Object.entries(MEMORY_MODES));

const isLessonId = (x: string | null): x is LessonId => x !== null && (LESSON_IDS as readonly string[]).includes(x);

const BEST_LABELS: Readonly<Record<ResultIdentity, string>> = {
  main: 'Лучший результат',
  warmup: 'Лучший результат',
  boosted: 'Лучший результат',
  long_run: 'Лучшая длинная серия',
  set: 'Лучший набор',
};

/** The rows of §7.6 by label; null — the row has nothing to show. */
const DETAILS: Readonly<Record<DetailId, DetailText>> = {
  signals: one('Сигналов', int),
  correct_presses: two('Верных нажатий', outOf),
  early: one('Раньше сигнала', int),
  wrong_key: one('Не та клавиша', int),
  nogo_presses: one('Нажал, когда нельзя', int),
  missed: one('Не успел', int),
  mean_time: one('Среднее время', ms),
  evenness: one('Ровность', (a) => (a === 0 ? 'ровно' : 'неровно')),
  window: (d) => {
    const [a, b] = d.nums;
    if (a === undefined) return null;
    return ['Время на ответ', b === undefined ? ms(a) : `${int(a)} → ${ms(b)}`];
  },
  conditions: (d) => (d.text === null ? null : ['Условия', shownBandLabel(d.text)]),
  stroop_same: one('Цвет и слово совпадают', ms),
  stroop_diff: one('Не совпадают', ms),
  stroop_cost: one('Несовпадение замедляет', (a) => slowsBy(a, `на ${ms(a)}`)),
  switch_same: one('Правило то же', ms),
  switch_changed: one('Правило сменилось', ms),
  switch_cost: one('Задержка после смены', (a) => slowsBy(a, ms(a))),
  noise_off: one('Без помех', ms),
  noise_on: one('С помехами', ms),
  noise_cost: one('Помехи замедляют', (a) => slowsBy(a, `на ${ms(a)}`)),
  norm: two('Для сравнения', (a, b) => `у половины людей ${int(a)}–${ms(b)} (опубликованные данные для прибора плюс 30 мс на клавиатуру).`),
  rdo_hits: two('Попал точно', outOf),
  rdo_early: one('Рано', int),
  rdo_late: one('Поздно', int),
  rdo_bias: one('Перекос', (a) => (a === 0 ? 'нет' : `на ${ms(Math.abs(a))} ${a < 0 ? 'раньше' : 'позже'}`)),
  rdo_tolerance: one('Точность, которую требует задание', (a) => `±${ms(a)}`),
  gorbov_black: one('Чёрные по порядку', timeText),
  gorbov_red: one('Красные в обратном порядке', timeText),
  gorbov_alternate: one('С чередованием', timeText),
  extra_clicks: one('Лишних нажатий', int),
  table_limit: one('Время на таблицу', limit),
  tables: one('Таблиц', int),
  unfinished_tables: one('Не закончено', int),
  memory_exact_rows: two('Рядов без единой ошибки', outOf),
  memory_mode: (d) => {
    const label = MEMORY_MODE_LABELS.get(d.text ?? '');
    const [a] = d.nums;
    return label === undefined || a === undefined ? null : [label, percent(a)];
  },
  memory_length: one('Длина ряда', int),
  set_correct: two('Верно', outOf),
  set_timeouts: one('Не успел', int),
  set_skipped: one('Пропустил', int),
  set_mean_time: one('Среднее время на задание', timeText),
  set_limit: one('Времени на задание', (a) => `до ${limit(a)}`),
  /** «{title вида}: 3 из 3» — the title of the kind as patternNames gives it. */
  set_kind: (d) => {
    const names = namesOf(d.text);
    const [a, b] = d.nums;
    return names === null || a === undefined || b === undefined ? null : [names.title, outOf(a, b)];
  },
  /** «Как решать: {заголовок урока}», the lesson of the kind the tip names. */
  set_lesson: (d) => (isLessonId(d.text) ? ['Как решать', LESSONS[d.text].title] : null),
  run_signals: one('Сигналов подряд', int),
  run_errors: one('Ошибок', int),
  run_early: one('Раньше сигнала', int),
  run_thirds: (d) => {
    const [a, b, c] = d.nums;
    return a === undefined || b === undefined || c === undefined ? null : ['В начале, середине и конце', `${int(a)} / ${int(b)} / ${ms(c)}`];
  },
  best: (d, o, today) => (d.nums.length === 0 ? null : [BEST_LABELS[o.identity], `${VALUE_TEXT[unitOf(o)](d.nums)}${dated(d.at, today)}`]),
  warmup_today: againstUsual('Разминка сегодня'),
  warmup_spread: againstUsual('Ровность в разминке'),
  parts_played: two('Сыграно частей', outOf),
};

/**
 * The first row of «Подробнее» repeats the key number as the card shows it (§7.12 rule 8, ruling U-R20); null where a
 * row of §7.6 already carries it («С чередованием», «Верно»).
 */
const KEY_ROWS: Readonly<Record<KeyUnit, (o: ExerciseOutcome, value: number) => Pair | null>> = {
  ms: (o, v) => [o.identity === 'long_run' ? 'Среднее время' : 'Скорость', ms(v)],
  miss_ms: (_o, v) => ['В среднем мимо', `на ${ms(v)}`],
  s: (o, v) => (o.exercise === 'gorbov' ? null : ['Таблица', timeText(v)]),
  percent: (_o, v) => ['Запомнил', percent(v)],
  count: () => null,
};

/**
 * Rows the model keeps but the card does not show in this release: lessons «Как решать» are not shown anywhere yet
 * (ruling U-R38), so neither is the row that names one. Task I4b shows it again.
 */
const HIDDEN_DETAILS: ReadonlySet<DetailId> = new Set<DetailId>(['set_lesson']);

function detailRows(o: ExerciseOutcome, today: Date): Array<{ label: string; value: string }> {
  const key = o.key === null ? null : KEY_ROWS[o.key.unit](o, o.key.value);
  const pairs = [key, ...o.details.filter((d) => !HIDDEN_DETAILS.has(d.id)).map((d) => DETAILS[d.id](d, o, today))];
  const rows = pairs.flatMap((pair) => (pair === null ? [] : [{ label: pair[0], value: noBreakUnits(pair[1]) }]));
  // Every flag but the one on the card: a row without a label (§7.6).
  const flags = o.flags.slice(1).map((f) => ({ label: '', value: FLAGS[f.id](f) }));
  return [...rows, ...flags];
}

// ---------- the mistakes ----------

/**
 * A wrong task of a set or of «Как на тесте» for the mistakes screen (§8.8): its number, the task as shown, the given
 * answer as text, the right one with its unit, the steps without «Ответ: …», the column layout and what «Задание с ошибкой?» stores.
 */
export function mistakeView(m: Mistake): MistakeView {
  const { task } = m;
  return {
    number: m.number,
    prompt: task.prompt,
    given: givenText(task, m.given),
    right: rightText(task),
    solution: solutionSteps(task),
    column: task.column,
    flagRef: { pattern: task.pattern, seed: task.seed, targetD: task.targetD, given: m.given },
  };
}

/** The heading of the mistakes screen: «Ошибки (2)», as on the button that opens it (§8.8). */
export const mistakesTitle = (n: number): string => mistakesButton(n);

/** The heading of one mistake: «Задание 4» (§8.8). */
export function mistakeNumber(n: number): string {
  return `Задание ${String(n)}`;
}

/** The small link under a mistake (§3.9). */
export const FLAG_LINK = 'Задание с ошибкой?';
/** What replaces it once the task is flagged (§3.9). */
export const FLAGGED_LINE = 'Отмечено. Это задание больше не появится.';
/** The main button of the mistakes screen after a set: «Назад — Enter» (§8.8). */
export const MISTAKES_BACK = 'Назад';

// ---------- the card ----------

/** The folded block under the card (§7.6). */
export const DETAILS_LABEL = 'Подробнее';

/** The second button of a set's card: «Ошибки (2)» (§7.1, §8.8). */
export function mistakesButton(n: number): string {
  return `Ошибки (${String(n)})`;
}

const text = (s: string | null): string | null => (s === null ? null : noBreakUnits(s));

/**
 * The result card (§7.1): title, verdict, key line, tip, difficulty, one flag, «Подробнее» and, for a set, its mistakes.
 * `today` dates «Лучший результат» («(сегодня)», the year of another year): the day the card is shown.
 */
export function resultCard(o: ExerciseOutcome, today: Date): ResultCardView {
  const [flag] = o.flags;
  return {
    title: resultTitle(o),
    world: o.world,
    verdict: o.verdict,
    verdictText: verdictWord(o.verdict),
    keyLine: text(keyLine(o)),
    tip: o.tip === null ? null : tipText(o.tip),
    difficulty: o.difficulty === null ? null : difficultyText(o.difficulty, o.identity),
    flag: flag === undefined ? null : FLAGS[flag.id](flag),
    details: detailRows(o, today),
    mistakes: o.mistakes.map(mistakeView),
  };
}
