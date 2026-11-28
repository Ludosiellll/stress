/**
 * The module catalogue: every other list of modules (free training, progress charts, caches, dispatch) reads
 * these. New modules are inserted before 'numseries' in MODULE_IDS; reaction modules are also appended to
 * REACTION_MODULE_IDS.
 */
export const REACTION_MODULE_IDS = ['pzmr', 'szmr', 'gonogo', 'rdo', 'stroop', 'taskswitch', 'pomeh'] as const;
export type ReactionModuleId = (typeof REACTION_MODULE_IDS)[number];
export const MODULE_IDS = [
  'pzmr',
  'szmr',
  'gonogo',
  'rdo',
  'gorbov',
  'schulte',
  'stroop',
  'taskswitch',
  'pomeh',
  'memory',
  'numseries',
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

const REACTION_SET: ReadonlySet<string> = new Set<string>(REACTION_MODULE_IDS);

/** Modules played by ReactionModule + ReactionBlockRunner ('memory' is not one: it has its own presentation and answers). */
export function isReactionModule(m: BlockModuleId): m is ReactionModuleId {
  return REACTION_SET.has(m);
}

/**
 * The exercises of the card «Реакция и внимание» (spec §6.3, §6.6): every module but number series, which went to the
 * card «Счёт и логика». The one list of the card: its calibration (phases), its training days (card2Sessions) and its
 * two pools, MAIN_POOL ∪ SHORT_POOL (the planner's tests hold them to it).
 */
export const REACTION_CARD_MODULES: readonly ModuleId[] = MODULE_IDS.filter((m) => m !== 'numseries');

const REACTION_CARD_SET: ReadonlySet<string> = new Set<string>(REACTION_CARD_MODULES);

/** One of REACTION_CARD_MODULES: a block of the card «Реакция и внимание». */
export function isReactionCardModule(m: BlockModuleId): m is ModuleId {
  return REACTION_CARD_SET.has(m);
}

/** The reaction modules whose level is a load band every 4 levels (F3); their ladders live in the modules. */
export const BAND_MODULES = ['pzmr', 'szmr', 'gonogo', 'pomeh', 'stroop', 'taskswitch'] as const satisfies readonly ReactionModuleId[];
export type BandModuleId = (typeof BAND_MODULES)[number];

const BAND_SET: ReadonlySet<string> = new Set<string>(BAND_MODULES);

/** One of BAND_MODULES. */
export function isBandModule(m: BlockModuleId): m is BandModuleId {
  return BAND_SET.has(m);
}

/**
 * The device the app runs on (phone spec §3.1): the laptop's full app, or the phone's «Счёт и логика» and «Как на тесте».
 * Known once at start (Platform.profile); the laptop is the default everywhere.
 */
export type Profile = 'desktop' | 'mobile';

export type TableModuleId = 'gorbov' | 'schulte';
export type LayoutId = 'keyboard' | 'mouse' | 'pult';
export type InputKey = string;
/**
 * discarded (F11): Esc after 30 % of a training or free block counted it as s = 0. It moves the level like any block
 * (deriveModuleStates), and nothing else: fatigue, the previous score of g = 2, the window floor, the history and the
 * personal bests leave it out (T-R10).
 */
export type BlockFlag = 'fatigued' | 'timing_unreliable' | 'calibration' | 'overload' | 'warmup' | 'test_format' | 'discarded';
/** logic: the «Счёт и логика» day card; mock: «Как на тесте» (0.4.0). */
export type SessionKind = 'training' | 'diagnostic' | 'free' | 'logic' | 'mock';
/** Number-series families: the 8 of 0.1.0 and the 6 of F12 (letters, addsub and primes train; the last 3 are held out). */
export type FamilyId =
  | 'arith'
  | 'geom'
  | 'second'
  | 'alt'
  | 'fib'
  | 'linrec'
  | 'powers'
  | 'opcycle'
  | 'letters'
  | 'addsub'
  | 'primes'
  | 'powstep'
  | 'twostep'
  | 'digitsum';

/** «Счёт и логика» (0.4.0): exercises, task patterns and lessons. Identifiers only: the engine does not import modules. */
export const LOGIC_EXERCISE_IDS = ['mental', 'written', 'percent', 'problems', 'numseries', 'words', 'proverbs', 'inference', 'details'] as const;
export type LogicExerciseId = (typeof LOGIC_EXERCISE_IDS)[number];
export type ExerciseId = ModuleId | LogicExerciseId;
export type BlockModuleId = ExerciseId | 'mock';

/** Every value of blocks.module (spec §10.1): the 11 modules, then the new exercises ('numseries' is both), then 'mock'. */
export const BLOCK_MODULE_IDS = [
  ...MODULE_IDS,
  'mental',
  'written',
  'percent',
  'problems',
  'words',
  'proverbs',
  'inference',
  'details',
  'mock',
] as const satisfies readonly BlockModuleId[];

const MODULE_SET: ReadonlySet<string> = new Set<string>(MODULE_IDS);
const LOGIC_EXERCISE_SET: ReadonlySet<string> = new Set<string>(LOGIC_EXERCISE_IDS);

export function isModuleId(m: string): m is ModuleId {
  return MODULE_SET.has(m);
}

export function isLogicExerciseId(m: string): m is LogicExerciseId {
  return LOGIC_EXERCISE_SET.has(m);
}

/** A row (a block, a light block row) whose module is one of the 11 modules. */
export type ModuleRow<T extends { module: string }> = T & { module: ModuleId };

/**
 * A row (a block, a light block row) of one of the 11 modules: narrows the whole row as isModuleId narrows its module.
 * Code that reads blocks.module as a ModuleId skips the other rows by it (spec §10.1).
 */
export function isModuleRow<T extends { module: string }>(row: T): row is ModuleRow<T> {
  return isModuleId(row.module);
}

export const NUMERIC_EXERCISES = ['written', 'percent', 'problems', 'numseries'] as const; // 'mental' comes every day
export const VERBAL_EXERCISES = ['words', 'proverbs', 'inference', 'details'] as const;

/** Tasks in one set of each exercise (spec §2.1); under the e2e scale the size is scaledCount(n, scale). */
export const SET_SIZE: Readonly<Record<LogicExerciseId, number>> = {
  mental: 20,
  written: 6,
  percent: 10,
  problems: 8,
  numseries: 10,
  words: 16,
  proverbs: 12,
  inference: 12,
  details: 8,
};

export const PATTERN_IDS = {
  mental: ['m_addsub', 'm_mul', 'm_div', 'm_chain', 'm_fact', 'm_fracof'],
  written: ['w_mul', 'w_muldec', 'w_div', 'w_divdec', 'w_mixed'],
  percent: ['p_of', 'p_whole', 'p_what', 'p_change', 'p_discount', 'p_reverse', 'p_twice', 'p_rest',
            'p_smallest', 'p_fracadd', 'p_fracmul', 'p_convert', 'p_direct', 'p_inverse', 'p_rate'],
  problems: ['t_price', 't_profitcount', 't_margin', 't_profitpct', 't_motion', 't_towards', 't_chase', 't_river', 't_work',
             't_parts', 't_split', 't_age', 't_average', 't_mixture', 't_units', 't_twocond', 't_peritem'],
  numseries: ['arith', 'geom', 'second', 'alt', 'fib', 'linrec', 'powers', 'opcycle', 'letters', 'addsub', 'primes',
              'powstep', 'twostep', 'digitsum', 's_replace'],
  words: ['v_antonym', 'v_pair', 'v_odd', 'v_analogy'],
  proverbs: ['pr_pair', 'pr_two'],
  inference: ['l_cat', 'l_order', 'l_rel', 'l_curated', 'l_wordorder'],
  details: ['d_numbers', 'd_names'],
  mock: ['k_fact'],
} as const;
export type PatternId = (typeof PATTERN_IDS)[keyof typeof PATTERN_IDS][number];
/** A series family (FamilyId) or the error-in-series pattern: the keys of the series ratings. */
export type SeriesRatingKey = FamilyId | 's_replace';

const PATTERN_OWNERS = [...LOGIC_EXERCISE_IDS, 'mock'] as const;

/** All 72 patterns: the lists of PATTERN_IDS one after another. */
export const ALL_PATTERN_IDS: readonly PatternId[] = PATTERN_OWNERS.flatMap((owner) => PATTERN_IDS[owner]);

const PATTERN_SET: ReadonlySet<string> = new Set<string>(ALL_PATTERN_IDS);

export function isPatternId(p: string): p is PatternId {
  return PATTERN_SET.has(p);
}

const OWNER_OF = Object.fromEntries(
  PATTERN_OWNERS.flatMap((owner) => PATTERN_IDS[owner].map((p) => [p, owner] as const)),
) as Readonly<Record<PatternId, LogicExerciseId | 'mock'>>;

/** The exercise of a pattern; 'mock' — the pattern appears only in «Как на тесте». */
export function patternOwner(p: PatternId): LogicExerciseId | 'mock' {
  return OWNER_OF[p];
}

export const LESSON_IDS = ['reverse_percent', 'percent_change', 'fraction_division', 'proportion', 'joint_work', 'motion', 'mixtures',
                           'average', 'parts', 'long_division', 'long_multiplication', 'chain'] as const;
export type LessonId = (typeof LESSON_IDS)[number];

/** A task the user marked «Задание с ошибкой?» (spec §3.9): kept in the settings for the error report. */
export interface FlaggedItem {
  pattern: PatternId;
  seed: number;
  targetD: number;
  given: string | null;
  at: string;
  appVersion: string;
}
