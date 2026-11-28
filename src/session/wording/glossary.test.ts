import { describe, expect, it } from 'vitest';
import type { DetailId, DetailRef, ExerciseOutcome, FlagId, KeyUnit, TipId } from '../resultModel';
import { swapColours } from '../../modules/reaction/gonogo';
import { DIAGNOSTIC_PARAMS } from '../../modules/reaction/diagnosticParams';
import { bandModules } from '../../modules/registry';
import { FORBIDDEN, findForbidden } from './glossary';
import {
  BOOSTED_BADGE,
  SOUND_BADGE,
  WARMUP_BADGE,
  colourMeaning,
  dayKeysBadge,
  featureMeaning,
  keycapLabel,
  longSeriesBadge,
  partLabel,
  partsLine,
} from './instruction';
import { resultCard, shownBandLabel, timeText, verdictWord, warmupLine, type ResultCardView } from './result';
import { restLine } from './rest';
import { LOGIC_EXERCISE_IDS, PATTERN_IDS, type PatternId } from '../../engine/types';
import { patternNames } from '../../modules/tasks/names';
import { TRAINING_SERIES_PATTERNS } from '../../modules/numseries/tasks';
import { LOGIC_KEYS, LOGIC_RULES } from '../instructionView';
import { tasksLine } from './instruction';

describe('findForbidden (spec §12.4, the list of the glossary lint)', () => {
  it.each(FORBIDDEN.map((w) => [w]))('finds «%s»', (word) => {
    expect(findForbidden(`Здесь стоит ${word} в строке.`)).toContain(word);
  });

  it('the list of §12.4, in its order', () => {
    expect(FORBIDDEN).toEqual([
      'ПЗМР',
      'СЗМР',
      'РДО',
      'Go/No-Go',
      'no-go',
      'SD',
      'CV',
      'IQR',
      'медиан',
      'ступен',
      'рейтинг',
      'балл',
      'штраф',
      'уровень',
      'блок',
      'модул',
      'сесси',
      'калибров',
      'перегруз',
      'финишер',
      'интерференц',
      'полос',
      'окно ответа',
      'раскладк',
      'диагностик',
      'тайминг',
      'Гц',
      'прогон',
      'на приборе',
    ]);
  });

  it('stems match any form and any case at the start of a word', () => {
    expect(findForbidden('Медиана за день')).toEqual(['медиан']);
    expect(findForbidden('Прошлые блоки, второй модуль, эта сессия')).toEqual(['блок', 'модул', 'сесси']);
    expect(findForbidden('Ступени и рейтинги, штрафы')).toEqual(['ступен', 'рейтинг', 'штраф']);
    expect(findForbidden('Окно ответа: 412 мс')).toEqual(['окно ответа']);
    expect(findForbidden('Частота 60 Гц, раскладка: пульт')).toEqual(['раскладк', 'Гц']);
    expect(findForbidden('Проверка таймингов после диагностики')).toEqual(['диагностик', 'тайминг']);
    expect(findForbidden('Прогоны в формате теста, финишер с перегрузкой')).toEqual(['перегруз', 'финишер', 'прогон']);
    expect(findForbidden('Интерференция, калибровка, полоса нагрузки')).toEqual(['калибров', 'интерференц', 'полос']);
    expect(findForbidden('Данные для прибора; на приборе быстрее')).toEqual(['на приборе']);
  });

  it('«уровень» in every form', () => {
    expect(findForbidden('Уровень 13,0')).toEqual(['уровень']);
    expect(findForbidden('до уровня теста')).toEqual(['уровень']);
    expect(findForbidden('на этом уровне')).toEqual(['уровень']);
  });

  it('abbreviations only as whole words, in any case', () => {
    expect(findForbidden('SD 31 мс, CV 0,1, IQR 40')).toEqual(['SD', 'CV', 'IQR']);
    expect(findForbidden('ПЗМР и СЗМР, РДО')).toEqual(['ПЗМР', 'СЗМР', 'РДО']);
    expect(findForbidden('Go/No-Go')).toEqual(['Go/No-Go', 'no-go']);
    expect(findForbidden('no-go 20 %, интервал 0,5–2,5 с')).toEqual(['no-go']);
  });

  it('no match inside other words', () => {
    expect(findForbidden('Яблоко лежит твёрдо и гордо; заблокировано.')).toEqual([]);
    expect(findForbidden('Ровность: ровно. Сложность останется такой же. Как обычно.')).toEqual([]);
    expect(findForbidden('')).toEqual([]);
  });

  it('«баллы» only in the texts of «Как на тесте» (mock)', () => {
    const text = 'В заданиях с вариантами отвечай всегда: за неверный ответ баллы не снимают.';
    expect(findForbidden(text)).toEqual(['балл']);
    expect(findForbidden(text, { mock: true })).toEqual([]);
    expect(findForbidden('Средний балл за неделю', { mock: true })).toEqual([]);
    expect(findForbidden('Средний балл за неделю', { details: true })).toEqual(['балл']);
  });

  it('the words about the level only in the texts of «Как на тесте» (mock)', () => {
    expect(findForbidden('Последний раз: 27 из 50 — уровень выше среднего')).toEqual(['уровень']);
    expect(findForbidden('Последний раз: 27 из 50 — уровень выше среднего', { mock: true })).toEqual([]);
    expect(findForbidden('Шкала уровней', { mock: true })).toEqual([]);
  });

  it('«уровень настоящего теста» only in «Подробнее» (details); other level words stay forbidden there', () => {
    expect(findForbidden('Линия: уровень настоящего теста')).toEqual(['уровень']);
    expect(findForbidden('Линия: уровень настоящего теста', { details: true })).toEqual([]);
    expect(findForbidden('Уровень настоящего теста и уровень 13', { details: true })).toEqual(['уровень']);
    expect(findForbidden('баллы', { details: true })).toEqual(['балл']);
  });

  it('every form of «балл» passes in «Как на тесте» (ruling U-R22)', () => {
    for (const text of ['27 баллов', '24 балла', '21 балл', 'баллы не снимают', 'Баллом']) {
      expect(findForbidden(text)).toEqual(['балл']);
      expect(findForbidden(text, { mock: true })).toEqual([]);
    }
  });

  it('inflected forms (ruling U-R22): «калибруется», «на приборах», «диагностический»; «для прибора» is clean', () => {
    expect(findForbidden('Сложность калибруется')).toEqual(['калибров']);
    expect(findForbidden('Калибровка')).toEqual(['калибров']);
    expect(findForbidden('Данные на приборах')).toEqual(['на приборе']);
    expect(findForbidden('Диагностический отчёт')).toEqual(['диагностик']);
    expect(findForbidden('Опубликованные данные для прибора')).toEqual([]);
  });

  it('any white space counts as one space (ruling U-R22)', () => {
    expect(findForbidden('окно\n  ответа')).toEqual(['окно ответа']);
    expect(findForbidden('уровень\u2009настоящего\nтеста', { details: true })).toEqual([]);
    expect(findForbidden('на\tприборе')).toEqual(['на приборе']);
  });

  it('a no-break space is a space', () => {
    expect(findForbidden('Окно\u00a0ответа')).toEqual(['окно ответа']);
    expect(findForbidden('60\u00a0Гц')).toEqual(['Гц']);
  });
});

// ---------- every string the wording builds is clean ----------

/** One entry per id: a new id fails the typecheck here until its strings are swept too. */
const TIP_IDS = Object.keys({
  r_nogo: 1,
  r_wrong_key: 1,
  r_early: 1,
  r_missed: 1,
  r_slower: 1,
  r_uneven: 1,
  r_stroop_cost: 1,
  r_switch_cost: 1,
  r_noise_cost: 1,
  r_faster: 1,
  r_one_error: 1,
  r_clean: 1,
  r_few_errors: 1,
  d_early: 1,
  d_bias_early: 1,
  d_bias_late: 1,
  d_worse: 1,
  d_better: 1,
  d_even: 1,
  t_unfinished: 1,
  t_extra: 1,
  t_slower: 1,
  t_faster: 1,
  t_no_extra: 1,
  t_few_extra: 1,
  m_hard: 1,
  m_positions: 1,
  m_worse: 1,
  m_better: 1,
  m_good: 1,
  s_timeouts: 1,
  s_pattern: 1,
  s_scattered: 1,
  s_all_correct: 1,
} satisfies Record<TipId, 1>) as TipId[];

const FLAG_IDS = Object.keys({
  unreliable_all: 1,
  unreliable_some: 1,
  interrupted: 1,
  boosted: 1,
  mix: 1,
  long_run: 1,
  slow_warmup: 1,
  fatigue: 1,
  no_sound: 1,
  calibration: 1,
  new_variant: 1,
  new_keys: 1,
} satisfies Record<FlagId, 1>) as FlagId[];

/** A sample row per label; the text where the row needs one. */
const DETAIL_TEXT: Readonly<Record<DetailId, string | null>> = {
  signals: null,
  correct_presses: null,
  early: null,
  wrong_key: null,
  nogo_presses: null,
  missed: null,
  mean_time: null,
  evenness: null,
  window: null,
  conditions: 'no-go 15 %, интервал 0,3–1 с',
  stroop_same: null,
  stroop_diff: null,
  stroop_cost: null,
  switch_same: null,
  switch_changed: null,
  switch_cost: null,
  noise_off: null,
  noise_on: null,
  noise_cost: null,
  norm: null,
  rdo_hits: null,
  rdo_early: null,
  rdo_late: null,
  rdo_bias: null,
  rdo_tolerance: null,
  gorbov_black: null,
  gorbov_red: null,
  gorbov_alternate: null,
  extra_clicks: null,
  table_limit: null,
  tables: null,
  unfinished_tables: null,
  memory_exact_rows: null,
  memory_mode: 'digits',
  memory_length: null,
  set_correct: null,
  set_timeouts: null,
  set_skipped: null,
  set_mean_time: null,
  set_limit: null,
  set_kind: 'm_chain',
  set_lesson: 'chain',
  run_signals: null,
  run_errors: null,
  run_early: null,
  run_thirds: null,
  best: null,
  warmup_today: null,
  warmup_spread: null,
  parts_played: null,
};

const UNITS: readonly KeyUnit[] = ['ms', 'miss_ms', 's', 'percent', 'count'];

function cardStrings(c: ResultCardView): string[] {
  return [c.title, c.verdictText, c.keyLine, c.tip, c.difficulty, c.flag, ...c.details.flatMap((p) => [p.label, p.value])].filter((s): s is string => s !== null);
}

const TODAY = new Date('2026-11-20T12:00:00.000Z');
const card = (o: ExerciseOutcome): ResultCardView => resultCard(o, TODAY);

/** Cards that between them show every tip, flag, row, verdict, difficulty, identity and key line. */
function sweepCards(): ResultCardView[] {
  const base: ExerciseOutcome = {
    exercise: 'stroop',
    identity: 'main',
    variant: 'band1',
    world: 'device',
    key: { value: 286, unit: 'ms', of: null },
    unfinished: false,
    usual: 301,
    verdict: 'better',
    tip: null,
    difficulty: null,
    flags: [],
    details: [],
    mistakes: [],
    parts: 5,
  };
  const rows: DetailRef[] = (Object.keys(DETAIL_TEXT) as DetailId[]).flatMap((id) => [
    { id, nums: [3, 7, 9], text: DETAIL_TEXT[id], at: '2026-11-12T12:00:00.000Z' },
    { id, nums: [0], text: DETAIL_TEXT[id], at: '2026-11-12T12:00:00.000Z' },
  ]);
  const cards: ResultCardView[] = [];
  for (const id of TIP_IDS) cards.push(card({ ...base, tip: { id, n: 2, ms: 130, pattern: 'arith' } }));
  for (const id of FLAG_IDS) {
    for (const n of [1, 2]) cards.push(card({ ...base, flags: [{ id, n }, { id, n }] }));
    cards.push(card({ ...base, flags: [{ id }, { id }] }));
  }
  for (const exercise of ['stroop', 'rdo', 'gorbov', 'schulte', 'memory', 'numseries'] as const) {
    for (const identity of ['main', 'warmup', 'long_run', 'boosted', 'set'] as const) {
      for (const unit of UNITS) {
        for (const verdict of ['better', 'usual', 'worse', 'first', null] as const) {
          const usual = verdict === 'first' || verdict === null ? null : 7;
          cards.push(card({ ...base, exercise, identity, verdict, usual, key: { value: 8, unit, of: 10 }, details: rows }));
          cards.push(card({ ...base, exercise, identity, verdict, usual, key: null, unfinished: true }));
        }
      }
    }
  }
  for (const change of ['harder', 'same', 'easier'] as const) {
    for (const reason of ['errors', 'interrupted', 'accurate', 'uneven', null] as const) {
      for (const identity of ['main', 'set'] as const) cards.push(card({ ...base, identity, difficulty: { change, reason } }));
    }
  }
  return cards;
}

const restParts = [
  { penaltyErrors: 2, missed: 0, tableUnfinished: false, extraClicks: null, memoryPercent: null, clean: false },
  { penaltyErrors: 0, missed: 3, tableUnfinished: false, extraClicks: null, memoryPercent: null, clean: false },
  { penaltyErrors: 0, missed: 0, tableUnfinished: true, extraClicks: 0, memoryPercent: null, clean: false },
  { penaltyErrors: 0, missed: 0, tableUnfinished: false, extraClicks: 3, memoryPercent: null, clean: false },
  { penaltyErrors: 0, missed: 0, tableUnfinished: false, extraClicks: null, memoryPercent: 40, clean: false },
  { penaltyErrors: 0, missed: 0, tableUnfinished: false, extraClicks: null, memoryPercent: null, clean: true },
];

/** The lines of the instruction screen with the inputs of instruction.test.ts; the module rule and the alias line are left out (§12.4). */
const instructionStrings = (): string[] =>
  [
    ...[
      [7, 5],
      [1, 1],
      [2, 2],
      [12, 21],
      [1, 0.3],
      [3, 2.6],
      [3, null],
      [5, null],
    ].map(([n, m]) => partsLine(n ?? null, m ?? null)),
    partLabel(3, 5),
    longSeriesBadge(40),
    longSeriesBadge(21),
    longSeriesBadge(3),
    BOOSTED_BADGE,
    SOUND_BADGE,
    WARMUP_BADGE,
    dayKeysBadge('keyboard'),
    dayKeysBadge('mouse'),
    dayKeysBadge('pult'),
    ...(['MouseLeft', 'MouseRight', 'KeyF', 'Space', 'ArrowDown', 'Digit3'] as const).map(keycapLabel),
    colourMeaning(['красный'], true),
    colourMeaning(['красный', 'жёлтый'], true),
    colourMeaning(['красный', 'жёлтый'], false),
    featureMeaning(['синяя', 'квадрат', 'маленькая']),
  ].filter((s): s is string => s !== null);

/** Every band label a stored block can carry: the ladders, every level's parameters, the swapped colours, the diagnostics. */
function storedBandLabels(): string[] {
  const labels = new Set<string>();
  for (const m of Object.values(bandModules)) {
    for (const band of m.bands ?? []) labels.add(band.label);
    for (let level = 0; level <= 120; level++) labels.add(m.params(level).bandLabel);
  }
  for (let level = 0; level <= 120; level++) labels.add(swapColours(bandModules.gonogo.params(level) as Parameters<typeof swapColours>[0]).bandLabel);
  for (const p of Object.values(DIAGNOSTIC_PARAMS)) if ('bandLabel' in p) labels.add(p.bandLabel);
  return [...labels];
}

describe('band labels as «Условия» shows them (ruling U-R17)', () => {
  const labels = storedBandLabels();

  it('every stored band label of every module is clean once shown', () => {
    expect(labels.length).toBeGreaterThan(40);
    expect(labels.filter((l) => findForbidden(`Условия: ${shownBandLabel(l)}`, { details: true }).length > 0)).toEqual([]);
  });

  it('the labels of «Нажать или удержаться» are the ones that change; every other label stays as stored', () => {
    const changed = labels.filter((l) => shownBandLabel(l) !== l);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every((l) => l.startsWith('no-go'))).toBe(true);
    expect(labels.filter((l) => l.includes('no-go') && shownBandLabel(l).includes('no-go'))).toEqual([]);
  });
});

describe('the glossary lint on the strings of src/session/wording (spec §12.4)', () => {
  it('every string of the result card is clean, with «Подробнее» as it is (no exceptions)', () => {
    const strings = sweepCards().flatMap(cardStrings);
    expect(strings.length).toBeGreaterThan(1000);
    expect(strings.filter((s) => findForbidden(s).length > 0)).toEqual([]);
  });

  it('the verdict words, time texts and the warm-up line are clean', () => {
    const strings = [
      ...(['better', 'usual', 'worse', 'first', null] as const).map(verdictWord),
      timeText(38.4),
      timeText(92),
      warmupLine({ ms: 286, usualMs: 301, days: 5 }),
      warmupLine({ ms: 286, usualMs: null, days: 2 }),
      warmupLine({ ms: 286, usualMs: null, days: 0 }),
    ];
    expect(strings.filter((s) => findForbidden(s).length > 0)).toEqual([]);
  });

  it('every line of the rest screen is clean', () => {
    const lines = restParts.map(restLine);
    expect(lines.every((l) => l !== null)).toBe(true);
    expect(lines.filter((l) => l !== null && findForbidden(l).length > 0)).toEqual([]);
  });

  it('the lines of the instruction screen are clean', () => {
    const strings = instructionStrings();
    expect(strings).toHaveLength(28);
    expect(strings.filter((s) => findForbidden(s).length > 0)).toEqual([]);
  });
});

describe('the glossary lint on the words of the sets (spec §12.4, §8.4, §7.4)', () => {
  /** Every kind a set can show: the kinds of the nine exercises with names (not a stub yet), the trained series families. */
  const kinds = (): PatternId[] =>
    LOGIC_EXERCISE_IDS.flatMap((e): readonly PatternId[] => (e === 'numseries' ? TRAINING_SERIES_PATTERNS : PATTERN_IDS[e])).filter((p) => patternNames(p).title !== '');

  it('the rule and the keys of every set, the number of its tasks', () => {
    const strings = [...LOGIC_EXERCISE_IDS.flatMap((e) => [...LOGIC_RULES[e], ...LOGIC_KEYS[e].flatMap((k) => [k.key, k.meaning ?? ''])]), ...[1, 3, 12].map(tasksLine)];
    expect(strings.filter((x) => findForbidden(x).length > 0)).toEqual([]);
  });

  it('rule 2 and the kind rows of «Подробнее» for every kind of every set', () => {
    const list = kinds();
    expect(list.length).toBeGreaterThan(20);
    const strings = list.flatMap((pattern) => {
      const c = card({
        exercise: 'mental',
        identity: 'set',
        variant: 'all',
        world: 'paper',
        key: { value: 2, unit: 'count', of: 4 },
        unfinished: false,
        usual: null,
        verdict: 'first',
        tip: { id: 's_pattern', pattern },
        difficulty: null,
        flags: [],
        details: [{ id: 'set_kind', nums: [2, 4], text: pattern, at: null }],
        mistakes: [],
        parts: 1,
      });
      return cardStrings(c);
    });
    expect(strings.filter((x) => findForbidden(x).length > 0)).toEqual([]);
  });
});
