/**
 * «Задачи», mixtures (spec §2.10): t_mixture. Stage 0: the grams of a substance by its percent; stage 1: its percent
 * after water is added; stage 2: the percent of a mix of two. Three wordings (Р21) with everyday shares (L-R43): salt in
 * water (the spec's) only up to 25 % — salt does not dissolve much beyond 26 %; sugar in a syrup only from 20 %; juice
 * in a drink at any share of the tables, and a jug holds at most 2000 g after the water is added (L-R54). A wording is
 * drawn first, then its shares from the part of the table it can have (each equally likely), the rest of the numbers as
 * the table says.
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';

const SECOND = 1000;

type MixtureKind = 'grams' | 'dilute' | 'mix';

interface Row {
  stage: number;
  d: number;
  t: number;
  kind: MixtureKind;
}

const ROWS: readonly Row[] = [
  { stage: 0, d: 1050, t: 40, kind: 'grams' },
  { stage: 1, d: 1300, t: 75, kind: 'dilute' },
  { stage: 2, d: 1400, t: 90, kind: 'mix' },
];

const P0: readonly number[] = [5, 10, 15, 20, 25, 30, 40];
const P1: readonly number[] = [4, 5, 8, 10, 12, 15, 16, 20, 25, 30, 40];
const P2: readonly number[] = [5, 10, 15, 20, 25, 30, 40, 50, 60];

const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);

/** One wording: the shares it can have, its three tasks and the words of its solution. */
interface Substance {
  fits: (p: number) => boolean;
  /** The most grams the vessel of stage 1 holds once the water is added. */
  holds: number;
  grams: (M: number, p: number) => string;
  dilute: (M: number, p: number, W: number) => string;
  mix: (M1: number, p1: number, M2: number, p2: number) => string;
  /** «Соли», «Сахара»: the substance at the start of a line; «Она вся осталась.»; «Раствора стало». */
  of: string;
  stays: string;
  whole: string;
}

const SUBSTANCES: readonly Substance[] = [
  {
    fits: (p) => p <= 25,
    holds: Infinity,
    grams: (M, p) => `В ${show(M)} г раствора ${show(p)} % соли. Сколько граммов соли в растворе?`,
    dilute: (M, p, W) => `К ${show(M)} г ${show(p)}-процентного раствора соли добавили ${show(W)} г воды. Сколько процентов соли в новом растворе?`,
    mix: (M1, p1, M2, p2) => `Смешали ${show(M1)} г ${show(p1)}-процентного и ${show(M2)} г ${show(p2)}-процентного раствора соли. Сколько процентов соли в смеси?`,
    of: 'Соли',
    stays: 'Она вся осталась.',
    whole: 'Раствора',
  },
  {
    fits: (p) => p >= 20,
    holds: Infinity,
    grams: (M, p) => `В ${show(M)} г сахарного сиропа ${show(p)} % сахара. Сколько граммов сахара в сиропе?`,
    dilute: (M, p, W) => `В ${show(M)} г сиропа ${show(p)} % сахара. Сироп разбавили, добавив ${show(W)} г воды. Сколько процентов сахара в разбавленном сиропе?`,
    mix: (M1, p1, M2, p2) => `Смешали ${show(M1)} г сиропа, в котором ${show(p1)} % сахара, и ${show(M2)} г сиропа, в котором ${show(p2)} % сахара. Сколько процентов сахара в смеси?`,
    of: 'Сахара',
    stays: 'Он весь остался.',
    whole: 'Сиропа',
  },
  {
    fits: () => true,
    // A jug: no more than two kilograms.
    holds: 2000,
    grams: (M, p) => `В кувшине ${show(M)} г напитка, сока в нём ${show(p)} %. Сколько граммов сока в кувшине?`,
    dilute: (M, p, W) => `В кувшине ${show(M)} г напитка, в котором ${show(p)} % сока. В кувшин долили ${show(W)} г воды. Сколько процентов сока теперь в напитке?`,
    mix: (M1, p1, M2, p2) => `В кувшин налили ${show(M1)} г напитка, где ${show(p1)} % сока, и ${show(M2)} г напитка, где ${show(p2)} % сока. Сколько процентов сока получилось в кувшине?`,
    of: 'Сока',
    stays: 'Он весь остался.',
    whole: 'Напитка',
  },
];

/** p % of M grams: M is a multiple of 20 (stage 0) or 100, so the grams are whole. */
const gramsOf = (p: number, M: number): number => (p * M) / 100;

interface Built {
  text: string;
  answer: AnswerSpec;
  steps: readonly string[];
  params: Readonly<Record<string, number>>;
}

/** A share of the table that the wording can have, equally likely. */
const shareFor = (rng: Rng, table: readonly number[], say: Substance): number => rng.pick(table.filter(say.fits));

function grams(rng: Rng, say: Substance): Built {
  const [M, p] = [20 * rng.int(2, 50), shareFor(rng, P0, say)];
  const s = gramsOf(p, M);
  return { text: say.grams(M, p), answer: numberAnswer(rat(s), { unitLabel: 'г' }), steps: [`${show(p)} % от ${show(M)} = ${show(s)} г.`], params: { M, p } };
}

/** Stage 1: M + W = M·p/p', whole and a multiple of 10, p' < p of the table; it fits the vessel. */
function dilute(rng: Rng, say: Substance): Built | null {
  const [M, p, q] = [100 * rng.int(1, 8), shareFor(rng, P1, say), rng.pick(P1)];
  if (q >= p || (M * p) % (10 * q) !== 0) return null;
  const total = (M * p) / q;
  if (total > say.holds) return null;
  const W = total - M;
  const s = gramsOf(p, M);
  const steps = [`${say.of}: ${show(p)} % от ${show(M)} = ${show(s)} г. ${say.stays}`, `${say.whole} стало ${show(total)} г: ${show(s)} : ${show(total)} = ${show(q)} %.`];
  return { text: say.dilute(M, p, W), answer: numberAnswer(rat(q), { unitLabel: '%' }), steps, params: { M, p, W } };
}

/** Stage 2: (s₁ + s₂) : (M₁ + M₂) in percent, at most one decimal place. */
function mix(rng: Rng, say: Substance): Built | null {
  const [M1, M2, p1, p2] = [100 * rng.int(1, 6), 100 * rng.int(1, 6), shareFor(rng, P2, say), shareFor(rng, P2, say)];
  if (p1 === p2) return null;
  const [s1, s2] = [gramsOf(p1, M1), gramsOf(p2, M2)];
  const [s, M] = [s1 + s2, M1 + M2];
  // At most one decimal place: a thousand times the share is whole.
  if ((1000 * s) % M !== 0) return null;
  const share = rat(100 * s, M);
  const steps = [`${say.of}: ${show(p1)} % от ${show(M1)} = ${show(s1)} г, ${show(p2)} % от ${show(M2)} = ${show(s2)} г, вместе ${show(s)} г.`, `Смеси ${show(M)} г: ${show(s)} : ${show(M)} = ${show(share)} %.`];
  return { text: say.mix(M1, p1, M2, p2), answer: numberAnswer(share, { unitLabel: '%' }), steps, params: { M1, p1, M2, p2 } };
}

const BUILDERS: Readonly<Record<MixtureKind, (rng: Rng, say: Substance) => Built | null>> = { grams, dilute, mix };

function build(rng: Rng, targetD: number): TaskDraft | null {
  const row = pickStage(ROWS, targetD, rng);
  const wrap = rng.int(0, SUBSTANCES.length - 1);
  const built = BUILDERS[row.kind](rng, SUBSTANCES[wrap] as Substance);
  if (built === null) return null;
  return {
    difficulty: row.d,
    prompt: textPrompt(built.text),
    answer: built.answer,
    solution: [...built.steps, answerLine(built.answer)],
    column: null,
    baseLimitMs: row.t * SECOND,
    params: { ...built.params, kind: row.kind, stage: row.stage, wrap },
  };
}

export const DEFS = {
  t_mixture: {
    id: 't_mixture',
    exercise: 'problems',
    title: 'смеси и растворы',
    tipName: 'на смеси и растворы',
    advice: 'Следи за количеством вещества: от добавленной воды оно не меняется.',
    lesson: 'mixtures',
    dMin: 1050,
    dMax: 1400,
    source: 'generator',
    build,
  },
} satisfies Record<'t_mixture', PatternDef>;
