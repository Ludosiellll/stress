import type { SwitchRule } from '../engine/reaction/types';
import type { ExerciseId, LayoutId } from '../engine/types';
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
  if (plan.kind !== 'numseries' && plan.overload) badges.push(BOOSTED_BADGE);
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
  const { text, keysHint } = plainInstruction(plan, layout);
  const rule = shownRule(text);
  const reaction = plan.kind === 'reaction';
  const meanings = reaction ? keyMeanings(plan) : [];
  return {
    exercise,
    title: info.title,
    // Every block plan plays on the device, number series too (Проверка, old-style sessions; §9.1); the catalogue's
    // paper is for the logic sets.
    world: 'device',
    partLabel: o.part === null ? null : partLabel(o.part.k, o.part.n),
    partsLine: partsLine(o.parts, o.minutes),
    rule,
    keys: reaction ? plan.keys.map((key, k) => ({ key: keycapLabel(key), meaning: meanings[k] ?? null })) : [],
    keysNote: reaction ? null : keysHint,
    badges: badgesOf(plan, rule, o),
    alias: aliasLine(info.alias),
  };
}
