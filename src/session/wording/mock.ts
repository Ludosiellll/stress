import { MOCK_GOAL, type MockGroup } from '../../engine/mockPlan';
import { plural } from '../../engine/text';
import { EXERCISES } from '../../modules/registry';
import type { MockResultModel, MockTipId } from '../mockResult';
import { dayMonth, mistakeView, type MistakeView } from './result';

/**
 * The result of «Как на тесте» in plain words (spec §5.5): the strings of a MockResultModel. Every number comes from the
 * model as it is; this file formats, it never counts.
 */

/** The result screen (spec §11.4). */
export interface MockResultView {
  /** «Как на тесте · 27 ноября». */
  title: string;
  score: number;
  total: number;
  /** Балл прошлого сохранённого теста; null — этот тест первый. */
  previous: number | null;
  /** Номер деления шкалы, 1…5, и слово уровня. */
  level: 1 | 2 | 3 | 4 | 5;
  levelText: string;
  /** «До цели не хватает 3.» или null, когда цель достигнута. */
  goalLine: string | null;
  /** Строки «подпись — текст» (§5.5): «Получается», «Стоит подтянуть», «Без ответа»; label = null — строка без подписи. */
  typeRows: ReadonlyArray<{ label: string | null; text: string }>;
  tips: readonly string[];
  /** «14 неверных, 9 без ответа» или null. */
  countsLine: string | null;
  figuresNote: string;
  details: ReadonlyArray<{ label: string; value: string }>;
  mistakes: readonly MistakeView[];
  /** The write was given up on («Пропустить»): the result is shown from memory and is not stored (U-R44 c). */
  notSaved: boolean;
}

/** The names of the groups, as the table of §5.1 has them, in the order of «Итого». */
export const GROUP_NAMES: Readonly<Record<MockGroup, string>> = {
  problems: 'задачи на счёт',
  words: 'слова',
  proverbs: 'пословицы',
  inference: 'логические выводы',
  series: 'числовые ряды',
  details: 'внимание к деталям',
  knowledge: 'общие вопросы',
};

/** The words of the levels (§5.4), in small letters as the home line has them. */
export const LEVEL_WORDS: Readonly<Record<1 | 2 | 3 | 4 | 5, string>> = {
  1: 'низкий',
  2: 'ниже среднего',
  3: 'средний',
  4: 'выше среднего',
  5: 'высокий',
};

/** The five parts of the scale with their labels (§5.5). */
export const LEVEL_SCALE: readonly string[] = ['низкий · до 13', 'ниже среднего · 14–18', 'средний · 19–24', 'выше среднего · 25–29', 'высокий · 30 и больше'];

/** The bracket over the two right parts of the scale. */
export const GOAL_LABEL = `цель — ${String(MOCK_GOAL)} и больше`;

/** Under the button, always (§5.5). */
export const FIGURES_NOTE = 'В настоящем тесте есть 4 задания с фигурами. Здесь вместо них 2 задания на внимание и 2 ряда.';

/** The tips (§5.5) by the number of their rule; 7 and 8 — the two fallbacks. */
export const MOCK_TIPS: Readonly<Record<MockTipId, string>> = {
  1: 'Не задерживайся: если за полминуты решения нет — нажми Пробел и иди дальше. Вернёшься в конце.',
  2: 'На одно задание ушло больше полутора минут. За это время можно решить три лёгких.',
  3: 'Сначала пройди быстрые задания: слова и пословицы. Задачи на счёт оставь на второй круг.',
  4: 'Ты торопишься: много ошибок. Дочитывай вопрос до конца и смотри, в чём нужен ответ: в минутах, рублях или процентах.',
  5: 'В заданиях с вариантами отвечай всегда: за неверный ответ баллы не снимают.',
  6: 'Время осталось — потрать его на проверку задач на счёт.',
  7: 'Темп хороший: держи такой же на тесте.',
  8: 'Считай на бумаге: записывай промежуточные числа.',
};

const EVEN_LINE = 'Результат ровный по всем видам заданий.';

/** Above the button of a result that was not saved (U-R44 c). */
export const NOT_SAVED_LINE = 'Результат не сохранён: в «Результатах» его не будет.';

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const names = (groups: readonly MockGroup[]): string => groups.map((g) => GROUP_NAMES[g]).join(' и ');

/** «Как на тесте · 50 заданий»: what the test on screen holds. */
export function mockHeader(tasks: number): string {
  return `${EXERCISES.mock.title} · ${String(tasks)} ${plural(tasks, 'задание', 'задания', 'заданий')}`;
}

/** The number (§5.5): «27 из 50 · в прошлый раз 24»; on the first test «27 из 50». */
export function scoreLine(v: Pick<MockResultView, 'score' | 'total' | 'previous'>): string {
  const now = `${String(v.score)} из ${String(v.total)}`;
  return v.previous === null ? now : `${now} · в прошлый раз ${String(v.previous)}`;
}

/** The accessible name of the scale (§5.5): «Уровень: выше среднего, 27 баллов. Цель — 25 и больше.» */
export function levelScaleName(v: Pick<MockResultView, 'level' | 'score'>): string {
  return `Уровень: ${LEVEL_WORDS[v.level]}, ${String(v.score)} ${plural(v.score, 'балл', 'балла', 'баллов')}. ${capital(GOAL_LABEL)}.`;
}

/** «мм:сс», whole seconds rounded down. */
function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** « (20 ноября)»; another year than that of the test carries it, « (30 декабря 2025)»; nothing for an unreadable date. */
function dateOf(iso: string, of: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  const year = d.getFullYear() === new Date(of).getFullYear() ? '' : ` ${String(d.getFullYear())}`;
  return ` (${dayMonth(d)}${year})`;
}

/** The lines by kind of task (§5.5): «Получается», «Стоит подтянуть» or, without both, the even line; then «Без ответа». */
function typeRows(m: MockResultModel): MockResultView['typeRows'] {
  const rows: Array<{ label: string | null; text: string }> = [];
  if (m.good.length > 0) rows.push({ label: 'Получается', text: names(m.good) });
  if (m.weak.length > 0) rows.push({ label: 'Стоит подтянуть', text: names(m.weak) });
  if (rows.length === 0) rows.push({ label: null, text: EVEN_LINE });
  if (m.blank !== null) rows.push({ label: 'Без ответа', text: `в основном ${GROUP_NAMES[m.blank]}` });
  return rows;
}

/** Next to the button (§5.5): «{w} {неверных}, {b} без ответа», one of the two alone, or nothing. */
function countsLine(wrong: number, blank: number): string | null {
  const parts = [
    ...(wrong > 0 ? [`${String(wrong)} ${plural(wrong, 'неверный', 'неверных', 'неверных')}`] : []),
    ...(blank > 0 ? [`${String(blank)} без ответа`] : []),
  ];
  return parts.length === 0 ? null : parts.join(', ');
}

/** «Подробнее» (§5.5): each group, the time, the previous test, the goal. */
function details(m: MockResultModel): MockResultView['details'] {
  return [
    ...m.groups.map((g) => ({ label: capital(GROUP_NAMES[g.group]), value: `верно ${String(g.correct)} из ${String(g.total)}` })),
    { label: 'Время', value: `${clock(m.usedMs)} из ${clock(m.limitMs)}` },
    ...(m.previous === null ? [] : [{ label: 'Прошлый раз', value: `${String(m.previous.score)}${dateOf(m.previous.at, m.at)}` }]),
    { label: capital(GOAL_LABEL), value: m.short === null ? 'достигнута.' : `не хватает ${String(m.short)}.` },
  ];
}

/** The result screen of a test (§5.5) from its model; `notSaved` — its write was given up on (U-R44 c). */
export function mockResultView(m: MockResultModel, o: { notSaved?: boolean } = {}): MockResultView {
  return {
    title: `${EXERCISES.mock.title} · ${dayMonth(new Date(m.at))}`,
    score: m.score,
    total: m.total,
    previous: m.previous?.score ?? null,
    level: m.level,
    levelText: capital(LEVEL_WORDS[m.level]),
    goalLine: m.short === null ? null : `До цели не хватает ${String(m.short)}.`,
    typeRows: typeRows(m),
    tips: m.tips.map((t) => MOCK_TIPS[t]),
    countsLine: countsLine(m.wrong, m.unanswered),
    figuresNote: FIGURES_NOTE,
    details: details(m),
    mistakes: m.mistakes.map((r) => mistakeView({ number: m.items.indexOf(r) + 1, task: r.task, given: r.given, reason: r.given === null ? 'skipped' : 'wrong' })),
    notSaved: o.notSaved ?? false,
  };
}
