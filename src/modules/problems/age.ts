/**
 * «Задачи», age (spec §2.10): t_age. Stage 0: two siblings, their sum or the elder from the sum and the gap; stage 1:
 * when a parent is (or was) k times as old as the child; stage 2: the child's age from two ratios, now and in y years.
 * Ages are said «сейчас» and «через 5 лет», never with a calendar year. A parent is 20 to 40 years older than the child
 * (the table of stage 1; stage 2 keeps the same gap — L-R43). Every kind has three wordings (Р21): wrap 0 is the spec's
 * own pair, wraps 1 and 2 are other pairs of the same kind. The answer has no unit label (Р5: «2 лет»).
 */
import type { Rng } from '../../engine/rng';
import { plural } from '../../engine/text';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { rat } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { PatternDef, TaskDraft } from '../tasks/types';
import { UNITS, count, type Noun } from '../tasks/words';

const SECOND = 1000;

type AgeKind = 'sum' | 'elder' | 'ahead' | 'ago' | 'parts';

interface Row {
  stage: number;
  d: number;
  t: number;
  kind: AgeKind;
}

const ROWS: readonly Row[] = [
  { stage: 0, d: 1000, t: 45, kind: 'sum' },
  { stage: 0, d: 1100, t: 45, kind: 'elder' },
  { stage: 1, d: 1300, t: 75, kind: 'ahead' },
  { stage: 1, d: 1300, t: 75, kind: 'ago' },
  { stage: 2, d: 1400, t: 90, kind: 'parts' },
];

const TIMES: Noun = { one: 'раз', few: 'раза', many: 'раз' };
const AGE: Noun = { one: 'возраст', few: 'возраста', many: 'возрастов' };
const years = (n: number): string => count(n, UNITS.year);
/** «в 3 раза», «в 5 раз». */
const times = (k: number): string => count(k, TIMES);
const parts = (n: number): string => count(n, UNITS.part);

/** The gap of a parent and a child (L-R43, the table of stage 1). */
const GAP_MIN = 20;
const GAP_MAX = 40;

function draftOf(row: Row, wrap: number, text: string, x: number, steps: readonly string[], params: Readonly<Record<string, number>>): TaskDraft {
  const answer = numberAnswer(rat(x));
  return {
    difficulty: row.d,
    prompt: textPrompt(text),
    answer,
    solution: [...steps, answerLine(answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...params, kind: row.kind, stage: row.stage, wrap },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Stage 0: two siblings b and b − d years old

interface Siblings {
  sum: (b: number, d: number) => string;
  elder: (S: number, d: number) => string;
  /** The younger and the elder in the dative, as a solution line starts: «Сестре 12 − 3 = 9 лет.», «Брату: 9 + 3 = 12.» */
  younger: string;
  older: string;
}

const SIBLINGS: readonly Siblings[] = [
  {
    sum: (b, d) => `Брату ${years(b)}, сестра на ${years(d)} младше. Сколько лет им вместе?`,
    elder: (S, d) => `Вместе брату и сестре ${years(S)}, брат на ${years(d)} старше. Сколько лет брату?`,
    younger: 'Сестре',
    older: 'Брату',
  },
  {
    sum: (b, d) => `Старшей сестре ${years(b)}, младшая на ${years(d)} моложе. Сколько лет обеим сёстрам вместе?`,
    elder: (S, d) => `Двум сёстрам вместе ${years(S)}, старшая на ${years(d)} старше младшей. Сколько лет старшей сестре?`,
    younger: 'Младшей',
    older: 'Старшей',
  },
  {
    sum: (b, d) => `Сыну ${years(b)}, а дочь на ${years(d)} младше. Сколько лет детям вместе?`,
    elder: (S, d) => `Сыну и дочери вместе ${years(S)}. Сын старше дочери на ${years(d)}. Сколько лет сыну?`,
    younger: 'Дочери',
    older: 'Сыну',
  },
];

function siblingsBuild(row: Row, rng: Rng): TaskDraft {
  const [b, d, wrap] = [rng.int(8, 30), rng.int(2, 7), rng.int(0, 2)];
  const say = SIBLINGS[wrap] as Siblings;
  const s = b - d;
  if (row.kind === 'sum') {
    const steps = [`${say.younger} ${String(b)} − ${String(d)} = ${years(s)}.`, `Вместе: ${String(b)} + ${String(s)} = ${String(b + s)}.`];
    return draftOf(row, wrap, say.sum(b, d), b + s, steps, { b, d });
  }
  const S = b + s;
  const steps = [`Без разницы в ${years(d)} было бы поровну: (${String(S)} − ${String(d)}) : 2 = ${String(s)}.`, `${say.older}: ${String(s)} + ${String(d)} = ${String(b)}.`];
  return draftOf(row, wrap, say.elder(S, d), b, steps, { S, d });
}

// ---------------------------------------------------------------------------------------------------------------
// Stages 1 and 2: a parent (or an uncle) and a child

interface Pair {
  /** In the dative: «Отцу», «сыну»; the child capitalised too, for the start of a line. */
  elderTo: string;
  childTo: string;
  ChildTo: string;
  /** The elder in the nominative, with «был» or «была»; the child in the genitive. */
  elder: string;
  was: string;
  childOf: string;
  ahead: (F: number, S: number, k: number) => string;
  ago: (F: number, S: number, k: number) => string;
  parts: (k: number, y: number, m: number) => string;
}

const PAIRS: readonly Pair[] = [
  {
    elderTo: 'отцу',
    childTo: 'сыну',
    ChildTo: 'Сыну',
    elder: 'отец',
    was: 'был',
    childOf: 'сына',
    ahead: (F, S, k) => `Отцу ${years(F)}, сыну ${years(S)}. Через сколько лет отец будет в ${times(k)} старше сына?`,
    ago: (F, S, k) => `Отцу ${years(F)}, сыну ${years(S)}. Сколько лет назад отец был в ${times(k)} старше сына?`,
    parts: (k, y, m) => `Отец сейчас в ${times(k)} старше сына. Через ${years(y)} он будет старше сына в ${times(m)}. Сколько лет сыну сейчас?`,
  },
  {
    elderTo: 'матери',
    childTo: 'дочери',
    ChildTo: 'Дочери',
    elder: 'мать',
    was: 'была',
    childOf: 'дочери',
    ahead: (F, S, k) => `Матери ${years(F)}, а дочери ${years(S)}. Через сколько лет мать будет старше дочери в ${times(k)}?`,
    ago: (F, S, k) => `Матери ${years(F)}, а дочери ${years(S)}. Сколько лет назад мать была старше дочери в ${times(k)}?`,
    parts: (k, y, m) => `Мать в ${times(k)} старше дочери, а через ${years(y)} будет старше в ${times(m)}. Сколько лет дочери сейчас?`,
  },
  {
    elderTo: 'дяде',
    childTo: 'племяннику',
    ChildTo: 'Племяннику',
    elder: 'дядя',
    was: 'был',
    childOf: 'племянника',
    ahead: (F, S, k) => `Сейчас дяде ${years(F)}, а его племяннику ${years(S)}. Через сколько лет дядя будет в ${times(k)} старше племянника?`,
    ago: (F, S, k) => `Сейчас дяде ${years(F)}, а его племяннику ${years(S)}. Сколько лет назад дядя был в ${times(k)} старше племянника?`,
    parts: (k, y, m) => `Сейчас дядя в ${times(k)} старше племянника, а через ${years(y)} будет старше его в ${times(m)}. Сколько лет племяннику сейчас?`,
  },
];

/** Wrap 0 is the spec's own pair: the father and the son at stage 1 (PAIRS), the mother and the daughter at stage 2. */
const STAGE2_PAIRS: readonly Pair[] = [PAIRS[1] as Pair, PAIRS[0] as Pair, PAIRS[2] as Pair];

/**
 * Stage 1, ahead: in x years the elder is k times as old, F = k·(S + x) − x; ago: x years ago, F = k·(S − x) + x. The
 * gap F − S is 20…40 in both (the table).
 */
function whenBuild(row: Row, rng: Rng): TaskDraft | null {
  const ahead = row.kind === 'ahead';
  const k = ahead ? rng.pick([2, 3]) : rng.pick([3, 4, 5]);
  const x = ahead ? rng.int(2, 15) : rng.int(2, 10);
  const S = ahead ? rng.int(4, 16) : rng.int(x + 2, 20);
  const F = ahead ? k * (S + x) - x : k * (S - x) + x;
  const gap = F - S;
  if (gap < GAP_MIN || gap > GAP_MAX) return null;
  const wrap = rng.int(0, 2);
  const pair = PAIRS[wrap] as Pair;
  const child = ahead ? S + x : S - x;
  let moment: string;
  if (ahead && k === 2) moment = `Когда ${pair.elder} в 2 раза старше, разница равна возрасту ${pair.childOf}: ${years(gap)}.`;
  else if (ahead) moment = `Когда ${pair.elder} в 3 раза старше, разница — 2 возраста ${pair.childOf}: ${String(gap)} : 2 = ${years(child)}.`;
  else moment = `Когда ${pair.elder} ${pair.was} в ${times(k)} старше, разница — ${count(k - 1, AGE)} ${pair.childOf}: ${String(gap)} : ${String(k - 1)} = ${years(child)}.`;
  const now = ahead
    ? `${pair.ChildTo} тогда будет ${String(child)}, а сейчас ${String(S)}: это через ${String(child)} − ${String(S)} = ${years(x)}.`
    : `${pair.ChildTo} тогда было ${String(child)}, а сейчас ${String(S)}: это было ${String(S)} − ${String(child)} = ${years(x)} назад.`;
  const steps = [`Разница в возрасте всегда ${years(gap)}.`, moment, now];
  return draftOf(row, wrap, ahead ? pair.ahead(F, S, k) : pair.ago(F, S, k), x, steps, { F, S, k });
}

/**
 * Stage 2: now the elder is k·d, in y years m·(d + y); so (k − 1)·d = (m − 1)·(d + y) and d = y·(m − 1)/(k − m), whole,
 * in 4…20, with the elder 24…60 and the gap 20…40.
 */
function partsBuild(row: Row, rng: Rng): TaskDraft | null {
  const [m, k, y] = [rng.pick([2, 3]), rng.pick([3, 4, 5, 7]), rng.int(2, 40)];
  if (k <= m || (y * (m - 1)) % (k - m) !== 0) return null;
  const d = (y * (m - 1)) / (k - m);
  if (d < 4 || d > 20 || k * d < 24 || k * d > 60 || (k - 1) * d < GAP_MIN || (k - 1) * d > GAP_MAX) return null;
  const wrap = rng.int(0, 2);
  const pair = STAGE2_PAIRS[wrap] as Pair;
  const now = `Сейчас ${pair.childTo} 1 часть, ${pair.elderTo} ${String(k)} таких ${plural(k, 'часть', 'части', 'частей')}, разница — ${parts(k - 1)}.`;
  const later =
    m === 2
      ? `Через ${years(y)} разница — это возраст ${pair.childOf}: ${parts(k - 1)} = 1 часть + ${String(y)}.`
      : `Через ${years(y)} разница — 2 возраста ${pair.childOf}: ${parts(k - 1)} = 2 части + 2 × ${String(y)}.`;
  // (k − m) parts make (m − 1)·y years.
  const left = k - m;
  const sum = m === 2 ? years(y) : `2 × ${String(y)} = ${years(2 * y)}`;
  const share = left === 1 ? `Значит, 1 часть — ${sum}.` : `Значит, ${parts(left)} — ${sum}, 1 часть — ${String((m - 1) * y)} : ${String(left)} = ${String(d)}.`;
  return draftOf(row, wrap, pair.parts(k, y, m), d, [now, later, share], { k, y, m });
}

function build(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(ROWS, targetD, rng);
  switch (row.kind) {
    case 'sum':
    case 'elder':
      return siblingsBuild(row, rng);
    case 'ahead':
    case 'ago':
      return whenBuild(row, rng);
    case 'parts':
      return partsBuild(row, rng);
  }
}

export const DEFS = {
  t_age: {
    id: 't_age',
    exercise: 'problems',
    title: 'задачи на возраст',
    tipName: 'на возраст',
    advice: 'Разница в возрасте не меняется — начни с неё.',
    lesson: null,
    dMin: 1000,
    dMax: 1400,
    source: 'generator',
    build,
  },
} satisfies Record<'t_age', PatternDef>;
