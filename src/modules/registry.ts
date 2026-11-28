import type { BandModuleId, ExerciseId, ModuleId, ReactionModuleId } from '../engine/types';
import type { BandFields, ReactionModule } from './reaction/common';
import { gonogo } from './reaction/gonogo';
import { pomeh } from './reaction/pomeh';
import { pzmr } from './reaction/pzmr';
import { rdo } from './reaction/rdo';
import { stroop } from './reaction/stroop';
import { szmr } from './reaction/szmr';
import { taskswitch } from './reaction/taskswitch';

export { L_NORM as lNorm } from '../engine/planner';
export type { ReactionModule } from './reaction/common';

export const reactionModules: Record<ReactionModuleId, ReactionModule<unknown>> = {
  pzmr,
  szmr,
  gonogo,
  rdo,
  stroop,
  taskswitch,
  pomeh,
};

/** The six modules with load bands (F3), their parameters typed as far as the band fields. */
export const bandModules: Readonly<Record<BandModuleId, ReactionModule<BandFields>>> = {
  pzmr,
  szmr,
  gonogo,
  pomeh,
  stroop,
  taskswitch,
};


/** An exercise as the screens name it (spec §8.3). */
export interface ExerciseInfo {
  id: ExerciseId | 'mock';
  /** The plain name. */
  title: string;
  /** What it trains, one sentence (the «Упражнения» page). */
  about: string;
  /** The short line of the day card: lower-case, no full stop. */
  cardLine: string;
  /** What the selection calls it: «На отборе это называют: {alias}». */
  alias: string;
  /** «тетрадь» for «Счёт и логика» and «Как на тесте», «прибор» for the others. */
  world: 'paper' | 'device';
  group: 'logic' | 'reaction' | 'memory';
}

type Row = Omit<ExerciseInfo, 'id' | 'world' | 'group'>;

const paper = (id: ExerciseId | 'mock', row: Row): ExerciseInfo => ({ id, ...row, world: 'paper', group: 'logic' });
const device = (id: ExerciseId, row: Row, group: 'reaction' | 'memory' = 'reaction'): ExerciseInfo => ({ id, ...row, world: 'device', group });

/** The catalogue of spec §8.3, in the order of its table. */
export const EXERCISES: Readonly<Record<ExerciseId | 'mock', ExerciseInfo>> = Object.freeze({
  mental: paper('mental', {
    title: 'Устный счёт',
    about: 'Быстрый счёт в уме: сложение, умножение, деление, цепочки.',
    cardLine: 'быстрый счёт в уме',
    alias: 'устный счёт, арифметический счёт',
  }),
  written: paper('written', {
    title: 'Счёт на бумаге',
    about: 'Умножение и деление в столбик, десятичные и смешанные числа.',
    cardLine: 'умножение и деление в столбик',
    alias: 'вычисления на бумаге, деление в столбик',
  }),
  percent: paper('percent', {
    title: 'Проценты и дроби',
    about: 'Проценты, дроби и пропорции — основа половины задач теста.',
    cardLine: 'скидки, доли, пропорции',
    alias: 'задачи на проценты и дроби (КОТ)',
  }),
  problems: paper('problems', {
    title: 'Задачи',
    about: 'Текстовые задачи: цена, скорость, работа, части, возраст, смеси.',
    cardLine: 'скорость, работа, цена',
    alias: 'арифметические задачи (КОТ)',
  }),
  numseries: paper('numseries', {
    title: 'Числовые ряды',
    about: 'Найти закономерность и продолжить ряд.',
    cardLine: 'найти правило и продолжить ряд',
    alias: 'числовые ряды, закономерности',
  }),
  words: paper('words', {
    title: 'Слова',
    about: 'Противоположные и близкие слова, лишнее слово, аналогии.',
    cardLine: 'близкие и противоположные по смыслу',
    alias: 'антонимы, аналогии, исключение лишнего (КОТ)',
  }),
  proverbs: paper('proverbs', {
    title: 'Пословицы',
    about: 'Сравнить смысл двух фраз, найти две с одним смыслом.',
    cardLine: 'общий смысл двух фраз',
    alias: 'пословицы: сравнение смысла (КОТ)',
  }),
  inference: paper('inference', {
    title: 'Логические выводы',
    about: 'Верен ли вывод из двух утверждений; можно ли собрать предложение.',
    cardLine: 'следует ли вывод из условий',
    alias: 'силлогизмы, логичность умозаключений (КОТ)',
  }),
  details: paper('details', {
    title: 'Внимание к деталям',
    about: 'Найти одинаковые пары чисел и фамилий.',
    cardLine: 'найти одинаковые пары',
    alias: 'сверка, внимание к деталям (КОТ)',
  }),
  mock: paper('mock', {
    title: 'Как на тесте',
    about: '50 разных заданий за 15 минут.',
    cardLine: '50 заданий за 15 минут',
    alias: 'КОТ — краткий ориентировочный тест',
  }),
  pzmr: device('pzmr', {
    title: 'Простая реакция',
    about: 'Нажать как можно быстрее, когда появится сигнал.',
    cardLine: 'нажать, как только появится сигнал',
    alias: 'простая зрительно-моторная реакция (ПЗМР)',
  }),
  szmr: device('szmr', {
    title: 'Реакция с выбором',
    about: 'Разным сигналам — разные клавиши.',
    cardLine: 'на каждый сигнал своя клавиша',
    alias: 'сложная зрительно-моторная реакция, реакция выбора (СЗМР)',
  }),
  gonogo: device('gonogo', {
    title: 'Нажать или удержаться',
    about: 'На один сигнал нажимать, на другой — нет.',
    cardLine: 'нажимать не на каждый сигнал',
    alias: 'реакция различения, Go/No-Go',
  }),
  rdo: device('rdo', {
    title: 'Поймай момент',
    about: 'Нажать точно в тот момент, когда точка дойдёт до отметки.',
    cardLine: 'нажать точно в срок',
    alias: 'реакция на движущийся объект (РДО)',
  }),
  pomeh: device('pomeh', {
    title: 'Реакция при помехах',
    about: 'Отвечать на свой сигнал, когда вокруг отвлекают.',
    cardLine: 'отвечать, когда отвлекают',
    alias: 'помехоустойчивость',
  }),
  stroop: device('stroop', {
    title: 'Цвет и слово',
    about: 'Отвечать по цвету букв, а не по слову.',
    cardLine: 'отвечать по цвету, а не по слову',
    alias: 'тест Струпа',
  }),
  taskswitch: device('taskswitch', {
    title: 'Смена правил',
    about: 'Правило ответа меняется — успевай переключаться.',
    cardLine: 'успевать за сменой правила',
    alias: 'переключение внимания',
  }),
  gorbov: device('gorbov', {
    title: 'Красно-чёрная таблица',
    about: 'Искать числа двух цветов по порядку и чередуя.',
    cardLine: 'числа двух цветов по порядку',
    alias: 'красно-чёрные таблицы Шульте — Горбова',
  }),
  schulte: device('schulte', {
    title: 'Поиск чисел',
    about: 'Найти все числа таблицы по порядку.',
    cardLine: 'найти числа по порядку',
    alias: 'таблицы Шульте',
  }),
  memory: device(
    'memory',
    {
      title: 'Память',
      about: 'Запомнить ряд цифр, букв или клеток и повторить.',
      cardLine: 'запомнить ряд и повторить',
      alias: 'оперативная память, запоминание чисел',
    },
    'memory',
  ),
});

/**
 * The plain name of each module: its title in the catalogue (§7.13, §8.3). The reaction modules carry the same name
 * as their `title`.
 */
export const moduleTitles: Readonly<Record<ModuleId, string>> = Object.freeze({
  pzmr: EXERCISES.pzmr.title,
  szmr: EXERCISES.szmr.title,
  gonogo: EXERCISES.gonogo.title,
  rdo: EXERCISES.rdo.title,
  gorbov: EXERCISES.gorbov.title,
  schulte: EXERCISES.schulte.title,
  stroop: EXERCISES.stroop.title,
  taskswitch: EXERCISES.taskswitch.title,
  pomeh: EXERCISES.pomeh.title,
  memory: EXERCISES.memory.title,
  numseries: EXERCISES.numseries.title,
});

/** The order of the catalogue table (spec §8.3). */
export const EXERCISE_ORDER: readonly (ExerciseId | 'mock')[] = Object.freeze([
  'mental',
  'written',
  'percent',
  'problems',
  'numseries',
  'words',
  'proverbs',
  'inference',
  'details',
  'mock',
  'pzmr',
  'szmr',
  'gonogo',
  'rdo',
  'pomeh',
  'stroop',
  'taskswitch',
  'gorbov',
  'schulte',
  'memory',
] as const);
