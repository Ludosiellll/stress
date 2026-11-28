import type { SwitchRule } from '../engine/reaction/types';
import type { ExerciseId, LayoutId, LogicExerciseId } from '../engine/types';
import { COLORS, COLOR_NAMES, stressorsOf } from '../modules/reaction/common';
import type { PomehParams } from '../modules/reaction/pomeh';
import { STROOP_COLORS, type StroopParams } from '../modules/reaction/stroop';
import type { SzmrParams } from '../modules/reaction/szmr';
import type { TaskSwitchParams } from '../modules/reaction/taskswitch';
import { EXERCISES, reactionModules } from '../modules/registry';
import { plainInstruction, type BlockPlan } from './blocks';
import {
  BOOSTED_BADGE,
  SOUND_BADGE,
  WARMUP_BADGE,
  aliasLine,
  colourMeaning,
  dayKeysBadge,
  featureMeaning,
  keycapLabel,
  longSeriesBadge,
  partLabel,
  partsLine,
  shownRule,
  tasksLine,
} from './wording/instruction';

/** The model of the instruction screen (spec §8.4): what the screen shows before an exercise or one of its parts. */

export interface KeyLine {
  /** Подпись клавиши: «F», «←», «Пробел», «0–9». */
  key: string;
  /** Что она значит; null — значение названо только в тексте правила. */
  meaning: string | null;
}

export interface InstructionView {
  exercise: ExerciseId;
  title: string;
  world: 'paper' | 'device';
  /** «Часть 3 из 5», когда правило показано между частями; иначе null. */
  partLabel: string | null;
  /** «7 частей, около 5 минут» (§6.4), «12 заданий»; null — строки нет. */
  partsLine: string | null;
  rule: string;
  keys: readonly KeyLine[];
  /** Строка под клавишами, когда клавиши описаны одной фразой (таблицы, память); иначе null. */
  keysNote: string | null;
  /** Не больше двух. */
  badges: readonly string[];
  alias: string;
}

export interface InstructionOptions {
  /** The keys of the day to announce (the first rule of a reaction exercise when they differ from the settings); null: none. */
  dayLayout: LayoutId | null;
  /** The part the rule is shown before, between parts; null: before the first one. */
  part: { k: number; n: number } | null;
  /** The parts the exercise plays; null: no line. */
  parts: number | null;
  /** The time budget in minutes; null: the exercise has none (it plays `parts` runs). */
  minutes: number | null;
  /** A warm-up exercise: the plan cannot tell. */
  warmup?: boolean;
}

type ReactionPlan = Extract<BlockPlan, { kind: 'reaction' }>;

/**
 * The rules of the «Счёт и логика» sets (spec §8.4, the table «Правила упражнений»): one string per line of the rule
 * (« · » in the table); the screen shows each on a line of its own.
 */
export const LOGIC_RULES: Readonly<Record<LogicExerciseId, readonly string[]>> = {
  mental: ['Реши пример в уме и введи ответ.'],
  written: [
    'Вычисли на бумаге, в столбик, и введи ответ.',
    'Дробь пиши через косую черту (2/5), смешанное число — через пробел (1 3/4).',
    'Приготовь бумагу и ручку.',
  ],
  percent: [
    'Реши задание и введи число.',
    'Дробь пиши через косую черту: 2/5. Смешанное число — через пробел: 1 3/4.',
    'Если ответ не делится нацело, пиши дробью: 33 1/3.',
  ],
  problems: ['Реши задачу и введи число.', 'Единица ответа уже стоит рядом с полем — её вводить не нужно.', 'Считать можно на бумаге.'],
  numseries: ['Найди правило и введи следующее число.', 'Если в ряду ошибка — введи число, которое должно стоять на её месте.'],
  words: ['Выбери ответ.'],
  proverbs: ['Сравни смысл фраз и выбери ответ.', 'Если нужно найти две фразы — отметь обе.'],
  inference: [
    'Считай утверждения верными, даже если в жизни бывает иначе.',
    'Верно — вывод точно следует; неверно — точно ошибочен; неопределённо — нельзя сказать наверняка. „Некоторые“ — хотя бы один, а может, и все.',
    'Если даны слова вразброс — реши, можно ли собрать из всех них предложение.',
  ],
  details: ['Сравни строки в каждой паре знак за знаком.', 'Введи, в скольких парах они совпадают полностью.'],
};

const DIGITS: KeyLine = { key: '0–9', meaning: 'цифры' };
const COMMA: KeyLine = { key: ',', meaning: 'запятая' };
const SLASH: KeyLine = { key: '/', meaning: 'дробь' };
const ENTER: KeyLine = { key: 'Enter', meaning: 'ответить' };
const SKIP: KeyLine = { key: 'Пробел', meaning: 'пропустить (засчитается как ошибка)' };
const PICK: KeyLine = { key: '1–5', meaning: 'выбрать' };
const NUMBER_KEYS: readonly KeyLine[] = [DIGITS, COMMA, ENTER, SKIP];
const FRACTION_KEYS: readonly KeyLine[] = [DIGITS, COMMA, SLASH, ENTER, SKIP];
const OPTION_KEYS: readonly KeyLine[] = [PICK, ENTER, SKIP];

/** The keys of the sets (spec §8.4, the column «Клавиши»), a line per key with its meaning. */
export const LOGIC_KEYS: Readonly<Record<LogicExerciseId, readonly KeyLine[]>> = {
  mental: NUMBER_KEYS,
  written: NUMBER_KEYS,
  percent: FRACTION_KEYS,
  problems: FRACTION_KEYS,
  numseries: FRACTION_KEYS,
  words: OPTION_KEYS,
  proverbs: OPTION_KEYS,
  inference: OPTION_KEYS,
  details: [DIGITS, ENTER, SKIP],
};

/**
 * The features of each rule of Смена правил on key 0 and key 1, as its instruction names them: a copy of the module's
 * table (its file stays as it is); the test checks the copy against the module's text.
 */
const SWITCH_FEATURES: Readonly<Record<SwitchRule, readonly [string, string]>> = {
  color: ['красная', 'синяя'],
  shape: ['круг', 'квадрат'],
  size: ['большая', 'маленькая'],
};

/** The colour names whose key number is k: `keyOf(c)` for each colour c of `colours`. */
const namesOnKey = (colours: readonly (keyof typeof COLOR_NAMES)[], keyOf: (c: number) => number, k: number): string[] =>
  colours.filter((_, c) => keyOf(c) === k).map((colour) => COLOR_NAMES[colour]);

/**
 * What each key of a reaction block means, one per `plan.keys`, from the block's own parameters by the module's rules
 * (`mapping ?? canonical`); null: the rule's text says it (Простая реакция, Нажать или удержаться, Поймай момент, Реакция
 * при помехах without the choice). Реакция с выбором with inversion shows the unframed mapping: the rule's text says
 * that a white frame turns it over (U-R7).
 */
export function keyMeanings(plan: ReactionPlan): (string | null)[] {
  const keys = plan.keys.map((_, k) => k);
  switch (plan.module) {
    case 'szmr': {
      const p = plan.params as SzmrParams;
      const colours = COLORS.slice(0, p.nColors);
      return keys.map((k) => colourMeaning(namesOnKey(colours, (c) => p.mapping?.[c] ?? c % p.nKeys, k), !p.shapeDistractor));
    }
    case 'stroop': {
      const p = plan.params as StroopParams;
      const colours = STROOP_COLORS.slice(0, p.nColors);
      return keys.map((k) => colourMeaning(namesOnKey(colours, (c) => p.mapping?.[c] ?? c, k), false));
    }
    case 'taskswitch': {
      const { rules } = plan.params as TaskSwitchParams;
      return keys.map((k) => featureMeaning(rules.map((r) => SWITCH_FEATURES[r][k === 0 ? 0 : 1])));
    }
    case 'pomeh': {
      const p = plan.params as PomehParams;
      if (p.mode === 'simple') return keys.map(() => null);
      // Two keys: the red circle's (mapping[0], canonically 0) and the green one's.
      const red = p.mapping?.[0] ?? 0;
      return keys.map((k) => colourMeaning([COLOR_NAMES[k === red ? 'red' : 'green']], true));
    }
    default:
      return keys.map(() => null);
  }
}

function exerciseOf(plan: BlockPlan): ExerciseId {
  switch (plan.kind) {
    case 'reaction':
    case 'table':
      return plan.module;
    case 'memory':
      return 'memory';
    case 'numseries':
      return 'numseries';
    case 'taskset':
      return plan.exercise;
  }
}

/** Whether the block plays sound: a reaction block's stressors (an overload one the finisher too), a memory card's. */
function playsSound(plan: BlockPlan): boolean {
  if (plan.kind === 'reaction') return plan.overload || stressorsOf(reactionModules[plan.module], plan.params).audio !== null;
  return plan.kind === 'memory' && plan.protocol === 'fixed' && plan.params.sound;
}

/** The badges of §8.4 in the order of its table, at most two. */
function badgesOf(plan: BlockPlan, rule: string, o: InstructionOptions): string[] {
  const badges: string[] = [];
  if (plan.kind === 'reaction' && plan.testFormat) badges.push(longSeriesBadge(plan.size));
  if (plan.kind !== 'numseries' && plan.kind !== 'taskset' && plan.overload) badges.push(BOOSTED_BADGE);
  if (playsSound(plan) && !rule.includes('наушник')) badges.push(SOUND_BADGE);
  if (plan.kind === 'reaction' && o.dayLayout !== null) badges.push(dayKeysBadge(o.dayLayout));
  if (o.warmup === true) badges.push(WARMUP_BADGE);
  return badges.slice(0, 2);
}

/**
 * The instruction screen of a block: the module's rule as shown (plainInstruction, the sound line replaced), its keys
 * with their meanings (reaction) or the key hint (tables, memory, number series), the badges, the parts and the alias.
 */
export function instructionView(plan: BlockPlan, layout: LayoutId, o: InstructionOptions): InstructionView {
  const exercise = exerciseOf(plan);
  const info = EXERCISES[exercise];
  const part = o.part === null ? null : partLabel(o.part.k, o.part.n);
  // A set: the rule and the keys of §8.4, its number of tasks in partsLine; no badges (a set has none of them).
  if (plan.kind === 'taskset') {
    return {
      exercise,
      title: info.title,
      world: info.world,
      partLabel: part,
      partsLine: tasksLine(plan.size),
      rule: LOGIC_RULES[plan.exercise].join('\n'),
      keys: LOGIC_KEYS[plan.exercise],
      keysNote: null,
      badges: [],
      alias: aliasLine(info.alias),
    };
  }
  const { text, keysHint } = plainInstruction(plan, layout);
  const rule = shownRule(text);
  const reaction = plan.kind === 'reaction';
  const meanings = reaction ? keyMeanings(plan) : [];
  return {
    exercise,
    title: info.title,
    // Every block plan plays on the device, the number series of «Проверка» too (§9.1); the catalogue's
    // paper is for the logic sets.
    world: 'device',
    partLabel: part,
    partsLine: partsLine(o.parts, o.minutes),
    rule,
    keys: reaction ? plan.keys.map((key, k) => ({ key: keycapLabel(key), meaning: meanings[k] ?? null })) : [],
    keysNote: reaction ? null : keysHint,
    badges: badgesOf(plan, rule, o),
    alias: aliasLine(info.alias),
  };
}
