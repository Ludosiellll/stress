import { describe, expect, it } from 'vitest';
import { keyLabel, layoutKeys } from '../engine/layouts';
import { DIAGNOSTIC_VOLUME } from '../engine/diagnostic';
import type { Segment } from '../engine/planner';
import { createRng } from '../engine/rng';
import { LOGIC_EXERCISE_IDS, type LayoutId, type LogicExerciseId, type ReactionModuleId } from '../engine/types';
import { memoryKeysHint, memoryParams, type MemoryMode } from '../modules/memory/params';
import { COLOR_NAMES } from '../modules/reaction/common';
import type { SzmrParams } from '../modules/reaction/szmr';
import { EXERCISES, reactionModules } from '../modules/registry';
import { blockInstruction, buildBlock, plainInstruction, planBlock, type BlockPlan, type PlanContext } from './blocks';
import { LOGIC_KEYS, LOGIC_RULES, instructionView, keyMeanings } from './instructionView';
import { SERIES_KEYS_HINT, TABLE_KEYS_HINT } from './steps';

type ReactionPlan = Extract<BlockPlan, { kind: 'reaction' }>;

const LAYOUTS: readonly LayoutId[] = ['keyboard', 'mouse', 'pult'];
const CTX: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, planSeed: 1, segmentIndex: 0, floors: null, feedback: 'none', rdoCount: null };
const NO_PARTS = { dayLayout: null, part: null, parts: null, minutes: null } as const;

/** A reaction plan of `module` at these parameters on `layout`: the keys as planBlock picks them, the rest plain. */
function reactionPlan(module: ReactionModuleId, params: unknown, layout: LayoutId = 'keyboard', over: Partial<ReactionPlan> = {}): ReactionPlan {
  const { keys, effectiveLayout } = layoutKeys(layout, reactionModules[module].keyCount(params));
  return {
    kind: 'reaction',
    module,
    L: 0,
    params,
    keys,
    layout: effectiveLayout,
    size: 20,
    practice: 0,
    overload: false,
    load: null,
    testFormat: false,
    frozen: false,
    feedback: 'none',
    jitter: 'none',
    ...over,
  };
}

/** The canonical parameters of `module` at level L (no segment mapping). */
const at = (module: ReactionModuleId, L: number): unknown => reactionModules[module].params(L);
/** The parameters with an explicit key mapping. */
const mapped = (module: ReactionModuleId, L: number, mapping: unknown): unknown => ({ ...(at(module, L) as object), mapping });

function planned(segment: Segment, L: number, blockIndex = 0): BlockPlan {
  return planBlock(segment, L, blockIndex, CTX);
}

const free = (module: ReactionModuleId): Segment => ({ module, budgetMs: 300_000, purpose: 'free' });

function memoryPlan(mode: MemoryMode, L: number): Extract<BlockPlan, { kind: 'memory' }> {
  return { kind: 'memory', protocol: 'fixed', L, mode, params: memoryParams(L, mode), count: 5, overload: false };
}

describe('keyMeanings (controller ruling on keys)', () => {
  it('Реакция с выбором: a colour on circles per key; several colours on a key are named together', () => {
    expect(keyMeanings(reactionPlan('szmr', at('szmr', 0)))).toEqual(['красный круг', 'зелёный круг']);
    // Band 2: 3 colours on 2 keys, canonically red and yellow share key 0.
    expect(keyMeanings(reactionPlan('szmr', at('szmr', 8)))).toEqual(['красный и жёлтый круги', 'зелёный круг']);
    expect(keyMeanings(reactionPlan('szmr', mapped('szmr', 8, [1, 1, 0])))).toEqual(['жёлтый круг', 'красный и зелёный круги']);
    expect(keyMeanings(reactionPlan('szmr', mapped('szmr', 0, [1, 0])))).toEqual(['зелёный круг', 'красный круг']);
  });

  it('Реакция с выбором with inversion: the keycaps carry the unframed mapping, the rule says what the white frame does (U-R7)', () => {
    const params = mapped('szmr', 28, [3, 0, 5, 1, 4, 2]);
    expect(params).toMatchObject({ inversion: true });
    const plan = reactionPlan('szmr', params);
    expect(keyMeanings(plan)).toEqual(['зелёный', 'синий', 'фиолетовый', 'красный', 'белый', 'жёлтый']);
    expect(instructionView(plan, 'keyboard', NO_PARTS).rule).toContain('Белая рамка — правило перевёрнуто.');
  });

  it('Реакция с выбором with a distracting shape: the colours only', () => {
    expect(keyMeanings(reactionPlan('szmr', at('szmr', 16)))).toEqual(['красный', 'зелёный', 'жёлтый', 'синий']);
  });

  it('Цвет и слово: the name of the colour, by the mapping', () => {
    expect(keyMeanings(reactionPlan('stroop', at('stroop', 0)))).toEqual(['красный', 'зелёный']);
    expect(keyMeanings(reactionPlan('stroop', at('stroop', 8)))).toEqual(['красный', 'зелёный', 'синий', 'жёлтый']);
    expect(keyMeanings(reactionPlan('stroop', mapped('stroop', 4, [2, 0, 1])))).toEqual(['зелёный', 'синий', 'красный']);
  });

  it('Смена правил: the features of the active rules joined by « · »', () => {
    expect(keyMeanings(reactionPlan('taskswitch', at('taskswitch', 0)))).toEqual(['красная · круг', 'синяя · квадрат']);
    expect(keyMeanings(reactionPlan('taskswitch', at('taskswitch', 8)))).toEqual(['красная · круг · большая', 'синяя · квадрат · маленькая']);
  });

  it('Реакция при помехах: circles in choice mode by the mapping, none in simple mode', () => {
    expect(keyMeanings(reactionPlan('pomeh', at('pomeh', 12)))).toEqual(['красный круг', 'зелёный круг']);
    expect(keyMeanings(reactionPlan('pomeh', mapped('pomeh', 12, [1, 0])))).toEqual(['зелёный круг', 'красный круг']);
    expect(keyMeanings(reactionPlan('pomeh', at('pomeh', 0)))).toEqual([null]);
  });

  it.each(['pzmr', 'gonogo', 'rdo'] as const)('%s: the key has no meaning of its own (the rule says it)', (module) => {
    for (const L of [0, 20, 40]) expect(keyMeanings(reactionPlan(module, at(module, L)))).toEqual([null]);
  });

  it('names what every unframed trial of a built block shows on the key it expects', () => {
    /** The words a trial's stimulus is named by on its key: its colour (and circle), or the feature of its rule. */
    const SWITCH_WORDS = { color: { red: 'красная', blue: 'синяя' }, shape: { circle: 'круг', square: 'квадрат' }, size: { large: 'большая', small: 'маленькая' } } as const;
    let checked = 0;
    for (const module of ['szmr', 'stroop', 'taskswitch', 'pomeh'] as const) {
      for (const L of [0, 8, 16, 28, 36]) {
        for (const layout of LAYOUTS) {
          for (let planSeed = 1; planSeed <= 4; planSeed++) {
            const plan = planBlock(free(module), L, 0, { ...CTX, layout, planSeed });
            if (plan.kind !== 'reaction') throw new Error('expected a reaction plan');
            const meanings = keyMeanings(plan);
            if (meanings.every((m) => m === null)) {
              // Only Реакция при помехах without the choice leaves its key to the rule.
              expect(plan).toMatchObject({ module: 'pomeh', params: { mode: 'simple' } });
              continue;
            }
            const { step } = buildBlock(plan, planSeed * 7919, layout, new Map());
            if (step.kind !== 'reaction_block') throw new Error('expected a reaction block');
            for (const { stimulus, expected } of step.specs) {
              if (expected.kind !== 'press' || 'frame' in stimulus) continue;
              const meaning = meanings[plan.keys.indexOf(expected.key)];
              if (meaning === null || meaning === undefined) throw new Error(`${module}: no meaning on ${expected.key}`);
              const words = meaning.split(/[\s·]+/u);
              if (stimulus.kind === 'shape') {
                expect(words).toContain(COLOR_NAMES[stimulus.color]);
                if (module === 'pomeh' || (stimulus.shape === 'circle' && !(plan.params as SzmrParams).shapeDistractor)) expect(meaning).toMatch(/круги?$/u);
              } else if (stimulus.kind === 'word') {
                expect(words).toContain(COLOR_NAMES[stimulus.ink]);
              } else if (stimulus.kind === 'switch') {
                const value = { color: stimulus.color, shape: stimulus.shape, size: stimulus.size }[stimulus.rule];
                expect(words).toContain((SWITCH_WORDS[stimulus.rule] as Record<string, string>)[value]);
              } else {
                throw new Error(`${module}: unexpected stimulus ${stimulus.kind}`);
              }
              checked++;
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  describe('agrees with the module text (the module is the reference)', () => {
    /** Words the meanings are made of: the colour names and the features of Смена правил. */
    const FEATURES = new Set<string>([...Object.values(COLOR_NAMES), 'красная', 'синяя', 'круг', 'круги', 'квадрат', 'большая', 'маленькая']);
    const SHAPE_WORDS = new Set(['круг', 'круги']);
    const words = (s: string): string[] =>
      s
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter((w) => FEATURES.has(w))
        .sort();
    const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    /** Every «… — {key}» of the text: the words since the previous «:», «,» or «.». */
    const clauses = (text: string, label: string): string[] =>
      [...text.matchAll(new RegExp(`([^:,.]*) — ${escape(label)}(?=[,.]|$)`, 'gu'))].map((m) => m[1] as string);

    it.each(['szmr', 'stroop', 'taskswitch', 'pomeh'] as const)('%s: every level 0…40 by 4, every layout, 20 mappings', (module) => {
      const mod = reactionModules[module];
      let named = 0;
      for (let L = 0; L <= 40; L += 4) {
        for (const layout of LAYOUTS) {
          // Seed 0: the canonical parameters (mapping null); seeds 1…20: a segment's mapping.
          for (let seed = 0; seed <= 20; seed++) {
            const params = seed === 0 ? mod.params(L) : (mod.withMapping?.(mod.params(L), seed) ?? mod.params(L));
            const plan = reactionPlan(module, params, layout);
            const text = mod.instruction(layout, params);
            const meanings = keyMeanings(plan);
            expect(meanings).toHaveLength(plan.keys.length);
            meanings.forEach((meaning, k) => {
              if (meaning === null) return;
              named++;
              const label = keyLabel(plan.keys[k] as string);
              const said = clauses(text, label).flatMap(words).sort();
              // Реакция с выбором never names the shape: its signals are all circles exactly when the meaning says so.
              const shown = module === 'szmr' ? words(meaning).filter((w) => !SHAPE_WORDS.has(w)) : words(meaning);
              expect(shown.length).toBeGreaterThan(0);
              expect(said).toEqual(shown);
              if (module === 'szmr') {
                const allCircles = mod.generateBlock(params, createRng(seed), layout, 60).every((t) => t.stimulus.kind === 'shape' && t.stimulus.shape === 'circle');
                expect(allCircles).toBe(/круги?$/u.test(meaning));
              }
            });
          }
        }
      }
      expect(named).toBeGreaterThan(0);
    });
  });
});

describe('instructionView (spec §8.4)', () => {
  it('a reaction exercise: title, world, the rule of plainInstruction, a key line per key, the alias', () => {
    const plan = reactionPlan('szmr', at('szmr', 0));
    expect(instructionView(plan, 'keyboard', NO_PARTS)).toEqual({
      exercise: 'szmr',
      title: 'Реакция с выбором',
      world: 'device',
      partLabel: null,
      partsLine: null,
      rule: plainInstruction(plan, 'keyboard').text,
      keys: [
        { key: 'F', meaning: 'красный круг' },
        { key: 'J', meaning: 'зелёный круг' },
      ],
      keysNote: null,
      badges: [],
      alias: 'На отборе это называют: сложная зрительно-моторная реакция, реакция выбора (СЗМР).',
    });
  });

  it('keys without a meaning keep their labels: Простая реакция on the mouse, pult arrows', () => {
    expect(instructionView(reactionPlan('pzmr', at('pzmr', 0), 'mouse'), 'mouse', NO_PARTS).keys).toEqual([{ key: 'левая кнопка', meaning: null }]);
    expect(instructionView(reactionPlan('rdo', at('rdo', 0), 'pult'), 'pult', NO_PARTS).keys).toEqual([{ key: '↓', meaning: null }]);
  });

  it('the sound line is replaced when shown', () => {
    const plan = planned(free('szmr'), 32);
    const { rule } = instructionView(plan, 'keyboard', NO_PARTS);
    expect(plainInstruction(plan, 'keyboard').text).toContain('В блоке будут звуковые помехи, надень наушники.');
    expect(rule).toContain('Будут звуковые помехи — надень наушники.');
    expect(rule).not.toContain('В блоке');
  });

  it('Реакция при помехах: «В части блока…» becomes «Иногда…»', () => {
    const plan = planned(free('pomeh'), 8);
    const { rule } = instructionView(plan, 'keyboard', NO_PARTS);
    expect(plainInstruction(plan, 'keyboard').text).toContain('В части блока будут звуковые помехи, надень наушники.');
    expect(rule).toContain('Иногда будут звуковые помехи — надень наушники.');
    expect(rule).not.toContain('В части блока');
  });

  it('no system lines in the rule: the load, the overload prefix, the opening of a long series', () => {
    const banded = planned(free('szmr'), 20);
    expect(blockInstruction(banded, 'keyboard').text).toContain('Нагрузка:');
    expect(instructionView(banded, 'keyboard', NO_PARTS).rule).not.toContain('Нагрузка:');

    const finisher = planned({ module: 'gorbov', budgetMs: 120_000, purpose: 'finisher', overload: 'finisher' }, 10);
    expect(blockInstruction(finisher, 'keyboard').text).toContain('Блок с перегрузкой');
    expect(instructionView(finisher, 'keyboard', NO_PARTS).rule).not.toContain('Блок с перегрузкой');

    const run: Segment = { module: 'pzmr', budgetMs: 0, purpose: 'test_format', trialCount: DIAGNOSTIC_VOLUME.pzmr.trialCount, practiceTrials: 5 };
    const long = planned(run, 0);
    expect(blockInstruction(long, 'keyboard').text).toContain('Прогон в формате теста');
    const view = instructionView(long, 'keyboard', NO_PARTS);
    expect(view.rule).toBe(plainInstruction(long, 'keyboard').text);
    expect(view.rule).not.toContain('Прогон');
  });

  it('tables and memory: no key lines, the old keysHint below', () => {
    const table = instructionView(planned({ module: 'schulte', budgetMs: 120_000, purpose: 'attention' }, 0), 'keyboard', NO_PARTS);
    expect(table).toMatchObject({ exercise: 'schulte', title: 'Поиск чисел', world: 'device', keys: [], keysNote: TABLE_KEYS_HINT });
    const plan = planned({ module: 'memory', budgetMs: 120_000, purpose: 'attention' }, 0);
    if (plan.kind !== 'memory') throw new Error('expected a memory plan');
    const memory = instructionView(plan, 'keyboard', NO_PARTS);
    expect(memory).toMatchObject({ exercise: 'memory', title: 'Память', keys: [], keysNote: memoryKeysHint(plan.mode) });
    expect(instructionView(memoryPlan('letters', 0), 'keyboard', NO_PARTS).keysNote).toBe('Буквы, Backspace, Enter');
    expect(memory.alias).toBe(`На отборе это называют: ${EXERCISES.memory.alias}.`);
  });

  it('number series blocks (Проверка, old-style sessions) are played on the device; the keysHint below', () => {
    const training = instructionView({ kind: 'numseries', diagnostic: false, count: 10, totalLimitMs: null }, 'keyboard', NO_PARTS);
    expect(training).toMatchObject({ exercise: 'numseries', title: 'Числовые ряды', world: 'device', keys: [], keysNote: SERIES_KEYS_HINT });
    const diagnostic = instructionView({ kind: 'numseries', diagnostic: true, count: 10, totalLimitMs: 300_000 }, 'keyboard', NO_PARTS);
    expect(diagnostic).toMatchObject({ exercise: 'numseries', world: 'device', keysNote: SERIES_KEYS_HINT });
  });

  it('mouse keycaps read «левая кнопка» and «правая кнопка»; the rule text keeps the module words', () => {
    const plan = reactionPlan('pomeh', at('pomeh', 12), 'mouse');
    const view = instructionView(plan, 'mouse', NO_PARTS);
    expect(view.keys).toEqual([
      { key: 'левая кнопка', meaning: 'красный круг' },
      { key: 'правая кнопка', meaning: 'зелёный круг' },
    ]);
    expect(view.rule).toContain('Красный круг в центре — ЛКМ, зелёный круг — ПКМ.');
    expect(keyLabel('MouseLeft')).toBe('ЛКМ');
  });

  it('partLabel and partsLine come from o', () => {
    const plan = reactionPlan('pzmr', at('pzmr', 0));
    expect(instructionView(plan, 'keyboard', { ...NO_PARTS, part: { k: 3, n: 5 }, parts: 5, minutes: 4 })).toMatchObject({
      partLabel: 'Часть 3 из 5',
      partsLine: '5 частей, около 4 минут',
    });
    expect(instructionView(plan, 'keyboard', { ...NO_PARTS, parts: 7, minutes: 5 }).partsLine).toBe('7 частей, около 5 минут');
    expect(instructionView(plan, 'keyboard', { ...NO_PARTS, parts: 1, minutes: 1 }).partsLine).toBe('1 часть, около 1 минуты');
    expect(instructionView(plan, 'keyboard', { ...NO_PARTS, parts: 3, minutes: null }).partsLine).toBe('3 части');
    expect(instructionView(plan, 'keyboard', { ...NO_PARTS, parts: 1, minutes: null }).partsLine).toBeNull();
  });

  describe('badges: the order of the table, at most two', () => {
    it('a long series names its signals', () => {
      const run: Segment = { module: 'szmr', budgetMs: 0, purpose: 'test_format', trialCount: DIAGNOSTIC_VOLUME.szmr.trialCount, practiceTrials: 5 };
      const plan = planned(run, 0);
      if (plan.kind !== 'reaction') throw new Error('expected a reaction plan');
      expect(instructionView(plan, 'keyboard', NO_PARTS).badges).toEqual([
        `Длинная серия: ${String(plan.size)} сигналов подряд, как на отборе. Первые 5 — пробные.`,
      ]);
    });

    it('a boosted reaction part: «Усиленное» and the sound its rule does not mention', () => {
      const plan = planned({ module: 'pzmr', budgetMs: 120_000, purpose: 'finisher', overload: 'finisher' }, 0);
      expect(plan).toMatchObject({ kind: 'reaction', overload: true });
      const view = instructionView(plan, 'keyboard', NO_PARTS);
      expect(view.rule).not.toContain('наушник');
      expect(view.badges).toEqual(['Усиленное', 'Со звуком — надень наушники']);
    });

    it('a boosted table: «Усиленное» only (no sound)', () => {
      const plan = planned({ module: 'gorbov', budgetMs: 120_000, purpose: 'finisher', overload: 'finisher' }, 10);
      expect(instructionView(plan, 'keyboard', NO_PARTS).badges).toEqual(['Усиленное']);
    });

    it('sound the rule already mentions gets no badge', () => {
      expect(instructionView(planned(free('szmr'), 32), 'keyboard', NO_PARTS).badges).toEqual([]);
      const card = memoryPlan('card3x3', 30);
      expect(card.params.sound).toBe(true);
      expect(instructionView(card, 'keyboard', NO_PARTS).badges).toEqual([]);
    });

    it('memory with sound and a rule without headphones gets the sound badge; the span protocol plays none', () => {
      const digits = memoryPlan('digits', 30);
      expect(instructionView({ ...digits, params: { ...digits.params, sound: true } }, 'keyboard', NO_PARTS).badges).toEqual(['Со звуком — надень наушники']);
      const span: BlockPlan = { ...digits, protocol: 'span', params: { ...digits.params, sound: true } };
      expect(instructionView(span, 'keyboard', NO_PARTS).badges).toEqual([]);
    });

    it('the keys of the day on a reaction exercise; the warm-up', () => {
      const plan = reactionPlan('pzmr', at('pzmr', 0), 'mouse');
      expect(instructionView(plan, 'mouse', { ...NO_PARTS, dayLayout: 'mouse' }).badges).toEqual(['Сегодня кнопки: мышь']);
      expect(instructionView(plan, 'mouse', { ...NO_PARTS, warmup: true }).badges).toEqual(['Разминка']);
      expect(instructionView(plan, 'mouse', { ...NO_PARTS, dayLayout: 'mouse', warmup: true }).badges).toEqual(['Сегодня кнопки: мышь', 'Разминка']);
      expect(instructionView(plan, 'mouse', { ...NO_PARTS, warmup: false }).badges).toEqual([]);
    });

    it('the keys of the day only on reaction exercises', () => {
      const table = planned({ module: 'schulte', budgetMs: 120_000, purpose: 'attention' }, 0);
      expect(instructionView(table, 'keyboard', { ...NO_PARTS, dayLayout: 'pult' }).badges).toEqual([]);
    });

    it('never more than two: the first two by the order of the table', () => {
      const plan = reactionPlan('pzmr', at('pzmr', 0), 'pult', { overload: true, testFormat: true, size: 40 });
      expect(instructionView(plan, 'pult', { ...NO_PARTS, dayLayout: 'pult', warmup: true }).badges).toEqual([
        'Длинная серия: 40 сигналов подряд, как на отборе. Первые 5 — пробные.',
        'Усиленное',
      ]);
    });
  });
});

describe('the rule screen of a «Счёт и логика» set (spec §8.4, LOGIC_RULES, LOGIC_KEYS)', () => {
  const DIGITS = { key: '0–9', meaning: 'цифры' };
  const COMMA = { key: ',', meaning: 'запятая' };
  const SLASH = { key: '/', meaning: 'дробь' };
  const ENTER = { key: 'Enter', meaning: 'ответить' };
  const SPACE = { key: 'Пробел', meaning: 'пропустить (засчитается как ошибка)' };
  const PICK = { key: '1–5', meaning: 'выбрать' };
  const MENTAL_KEYS = [DIGITS, COMMA, ENTER, SPACE];
  const PERCENT_KEYS = [DIGITS, COMMA, SLASH, ENTER, SPACE];
  const WORD_KEYS = [PICK, ENTER, SPACE];

  /** The table of §8.4: the rule lines (« · » in the table) and the keys of each exercise. */
  const TABLE: ReadonlyArray<readonly [LogicExerciseId, readonly string[], readonly { key: string; meaning: string }[]]> = [
    ['mental', ['Реши пример в уме и введи ответ.'], MENTAL_KEYS],
    ['written', ['Вычисли на бумаге, в столбик, и введи ответ.', 'Приготовь бумагу и ручку.'], MENTAL_KEYS],
    [
      'percent',
      ['Реши задание и введи число.', 'Дробь пиши через косую черту: 2/5. Смешанное число — через пробел: 1 3/4.', 'Если ответ не делится нацело, пиши дробью: 33 1/3.'],
      PERCENT_KEYS,
    ],
    ['problems', ['Реши задачу и введи число.', 'Единица ответа уже стоит рядом с полем — её вводить не нужно.', 'Считать можно на бумаге.'], PERCENT_KEYS],
    ['numseries', ['Найди правило и введи следующее число.', 'Если в ряду ошибка — введи число, которое должно стоять на её месте.'], PERCENT_KEYS],
    ['words', ['Выбери ответ.'], WORD_KEYS],
    ['proverbs', ['Сравни смысл фраз и выбери ответ.', 'Если нужно найти две фразы — отметь обе.'], WORD_KEYS],
    [
      'inference',
      [
        'Считай утверждения верными, даже если в жизни бывает иначе.',
        'Верно — вывод точно следует; неверно — точно ошибочен; неопределённо — нельзя сказать наверняка. „Некоторые“ — хотя бы один, а может, и все.',
        'Если даны слова вразброс — реши, можно ли собрать из всех них предложение.',
      ],
      WORD_KEYS,
    ],
    ['details', ['Сравни строки в каждой паре знак за знаком.', 'Введи, в скольких парах они совпадают полностью.'], [DIGITS, ENTER, SPACE]],
  ];

  it('the nine exercises: the rule and the keys of the table word for word', () => {
    expect(TABLE.map(([e]) => e)).toEqual([...LOGIC_EXERCISE_IDS]);
    for (const [exercise, rule, keys] of TABLE) {
      expect(LOGIC_RULES[exercise]).toEqual(rule);
      expect(LOGIC_KEYS[exercise]).toEqual(keys);
    }
  });

  it('the view: title, paper, the rule a line per sentence group, the keys, the alias; «12 заданий» in partsLine', () => {
    const view = instructionView({ kind: 'taskset', exercise: 'inference', size: 12 }, 'keyboard', NO_PARTS);
    expect(view).toEqual({
      exercise: 'inference',
      title: 'Логические выводы',
      world: 'paper',
      partLabel: null,
      partsLine: '12 заданий',
      rule: LOGIC_RULES.inference.join('\n'),
      keys: WORD_KEYS,
      keysNote: null,
      badges: [],
      alias: `На отборе это называют: ${EXERCISES.inference.alias}.`,
    });
    expect(instructionView({ kind: 'taskset', exercise: 'mental', size: 21 }, 'pult', { ...NO_PARTS, parts: 3, minutes: 2 }).partsLine).toBe('21 задание');
    expect(instructionView({ kind: 'taskset', exercise: 'written', size: 3 }, 'keyboard', NO_PARTS).partsLine).toBe('3 задания');
    expect(instructionView({ kind: 'taskset', exercise: 'words', size: 16 }, 'keyboard', { ...NO_PARTS, part: { k: 2, n: 2 } }).partLabel).toBe('Часть 2 из 2');
  });

  it('a set has no module text and no block step: plainInstruction is empty, buildBlock refuses it', () => {
    const plan: BlockPlan = { kind: 'taskset', exercise: 'mental', size: 20 };
    expect(plainInstruction(plan, 'keyboard')).toEqual({ text: '', keysHint: '' });
    expect(blockInstruction(plan, 'keyboard')).toEqual({ text: '', keysHint: '' });
    expect(() => buildBlock(plan, 1, 'keyboard', new Map())).toThrow(RangeError);
  });
});
