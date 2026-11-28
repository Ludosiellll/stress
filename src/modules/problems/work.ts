/**
 * «Задачи», joint work (spec §2.10): t_work. Every stage draws one triple (a; b; answer) of the spec's tables: two
 * workers together (stage 0), a filling and a draining pipe (stage 1), the second worker from the time together and the
 * first one's (stage 2). On stages 0 and 2 the order of the two workers in the text is random; on stage 1 a is always
 * the filling pipe and b the draining one. Each stage has three wordings (Р21): masters and an order, pumps and a pool,
 * tractors and a field (a pool fills in 2 to 45 hours, a tank hardly in 45 — L-R43), and for the pipes a tank, a pool
 * and a water tower. An answer with a fraction of an hour is said in hours and minutes too, in the last step (L-R54).
 */
import type { Rng } from '../../engine/rng';
import { answerLine, numberAnswer, textPrompt } from '../tasks/draft';
import { fmt, rat, ratAdd, ratDiv, ratMul, ratSub } from '../tasks/rational';
import { pickStage } from '../tasks/stage';
import type { AnswerSpec, PatternDef, Rational, TaskDraft } from '../tasks/types';

const SECOND = 1000;

type WorkKind = 'together' | 'fillDrain' | 'second';

interface Row {
  stage: number;
  d: number;
  t: number;
  kind: WorkKind;
}

const ROWS: readonly Row[] = [
  { stage: 0, d: 1280, t: 75, kind: 'together' },
  { stage: 1, d: 1380, t: 90, kind: 'fillDrain' },
  { stage: 2, d: 1400, t: 90, kind: 'second' },
];

/** (a; b) of stage 0, the spec's table: together they need 1 / (1/a + 1/b) hours. */
const TOGETHER: readonly (readonly [number, number])[] = [
  [3, 6], [4, 12], [6, 12], [10, 15], [12, 24], [20, 30], [15, 30], [4, 6], [2, 3], [10, 40], [30, 45], [6, 30], [5, 20], [9, 18], [8, 24],
];
/** (a; b) of stage 1, the spec's table, a < b: the tank fills in 1 / (1/a − 1/b) hours. */
const FILL_DRAIN: readonly (readonly [number, number])[] = [
  [3, 6], [4, 12], [6, 12], [4, 6], [2, 6], [6, 9], [3, 4], [8, 24], [10, 15], [6, 8], [9, 12], [2, 3],
];

const show = (x: number | Rational): string => fmt(typeof x === 'number' ? rat(x) : x);
const hours = (x: number): string => `${show(x)} ч`;
/** 1/x as a fraction, never as a decimal («1/2», not «0,5»). */
const share = (r: Rational): string => fmt(r, 'fraction');
const inverse = (r: Rational): Rational => ratDiv(rat(1), r);

/** Stage 2 takes the pairs of stage 0 whose time together is whole. */
const WHOLE = TOGETHER.filter(([a, b]) => ratAdd(rat(1, a), rat(1, b)).n === 1);

/** Two workers of one wording: the task together (stage 0) and the second one alone (stage 2). */
interface Crew {
  together: (a: number, b: number) => string;
  second: (t: number, a: number) => string;
}

const CREWS: readonly Crew[] = [
  {
    together: (a, b) => `Один мастер выполняет заказ за ${hours(a)}, другой — за ${hours(b)}. За сколько часов они выполнят его вместе?`,
    second: (t, a) => `Вместе два мастера выполняют заказ за ${hours(t)}. Первый один — за ${hours(a)}. За сколько часов выполнит заказ второй?`,
  },
  {
    together: (a, b) => `Один насос наполняет бассейн за ${hours(a)}, другой — за ${hours(b)}. За сколько часов они наполнят бассейн вместе?`,
    second: (t, a) => `Два насоса вместе наполняют бассейн за ${hours(t)}, а первый насос один — за ${hours(a)}. За сколько часов наполнит бассейн один второй насос?`,
  },
  {
    together: (a, b) => `Первый трактор вспахивает поле за ${hours(a)}, второй — за ${hours(b)}. За сколько часов они вспашут поле, если будут работать вместе?`,
    second: (t, a) => `Два трактора вместе вспахивают поле за ${hours(t)}. Первый трактор один вспахал бы его за ${hours(a)}. За сколько часов вспашет поле второй трактор один?`,
  },
];

/** A filling and a draining flow of one wording: the task, and the vessel in the genitive and the nominative for the solution. */
interface Vessel {
  say: (a: number, b: number) => string;
  /** «За час одна труба наливает 1/a бака, через другую вытекает 1/b.» */
  first: (a: number, b: number) => string;
  of: string;
  full: string;
}

const VESSELS: readonly Vessel[] = [
  {
    say: (a, b) => `Через одну трубу бак наполняется за ${hours(a)}, через другую вся вода вытекает за ${hours(b)}. За сколько часов наполнится пустой бак, если открыть обе трубы?`,
    first: (a, b) => `За час одна труба наливает 1/${show(a)} бака, через другую вытекает 1/${show(b)}.`,
    of: 'бака',
    full: 'Бак',
  },
  {
    say: (a, b) => `Насос накачивает воду в пустой бассейн за ${hours(a)}, а через открытый слив вся вода уходит за ${hours(b)}. Слив забыли закрыть. За сколько часов наполнится бассейн?`,
    first: (a, b) => `За час насос накачивает 1/${show(a)} бассейна, через слив уходит 1/${show(b)}.`,
    of: 'бассейна',
    full: 'Бассейн',
  },
  {
    say: (a, b) => `Насос заполняет водонапорную башню за ${hours(a)}. Посёлок расходует всю воду башни за ${hours(b)}. За сколько часов наполнится пустая башня, если воду всё время расходуют?`,
    first: (a, b) => `За час насос заполняет 1/${show(a)} башни, посёлок расходует 1/${show(b)}.`,
    of: 'башни',
    full: 'Башня',
  },
];

/** The answer in hours (Р5): every notation accepted (§2.4.3). */
const inHours = (x: Rational): AnswerSpec => numberAnswer(x, { unitLabel: 'ч' });

function draftOf(row: Row, wrap: number, text: string, answer: AnswerSpec, steps: readonly string[], params: Readonly<Record<string, number>>): TaskDraft {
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

/** One of the two orders of a pair, equally likely. */
function ordered(rng: Rng, pair: readonly [number, number]): [number, number] {
  return rng.int(0, 1) === 0 ? [pair[0], pair[1]] : [pair[1], pair[0]];
}

function build(rng: Rng, targetD: number): TaskDraft {
  const row = pickStage(ROWS, targetD, rng);
  const wrap = rng.int(0, 2);
  switch (row.kind) {
    case 'together': {
      const [a, b] = ordered(rng, rng.pick(TOGETHER));
      const sum = ratAdd(rat(1, a), rat(1, b));
      const t = inverse(sum);
      // A fraction of an hour is also said in hours and minutes (L-R54): 2,4 ч is 2 ч 24 мин.
      const minutes = ratMul(t, rat(60));
      const clock = `${String(Math.floor(minutes.n / 60))} ч ${String(minutes.n % 60)} мин`;
      const last = t.d === 1 ? `Вся работа — за ${hours(t.n)}.` : `Вся работа — за ${share(t)} = ${show(t)} ч, то есть ${clock}.`;
      const steps = [`За час первый делает 1/${show(a)} работы, второй — 1/${show(b)}.`, `Вместе: 1/${show(a)} + 1/${show(b)} = ${share(sum)} работы в час.`, last];
      return draftOf(row, wrap, (CREWS[wrap] as Crew).together(a, b), inHours(t), steps, { a, b });
    }
    case 'fillDrain': {
      const [a, b] = rng.pick(FILL_DRAIN);
      const gain = ratSub(rat(1, a), rat(1, b));
      const t = inverse(gain);
      const vessel = VESSELS[wrap] as Vessel;
      const steps = [vessel.first(a, b), `За час прибавляется 1/${show(a)} − 1/${show(b)} = ${share(gain)} ${vessel.of}.`, `${vessel.full} наполнится за ${hours(t.n)}.`];
      return draftOf(row, wrap, vessel.say(a, b), inHours(t), steps, { a, b });
    }
    case 'second': {
      const [a, b] = ordered(rng, rng.pick(WHOLE));
      const t = inverse(ratAdd(rat(1, a), rat(1, b))).n;
      const steps = [`Вместе за час — 1/${show(t)} работы, первый один — 1/${show(a)}.`, `Второй за час: 1/${show(t)} − 1/${show(a)} = 1/${show(b)}.`, `Один он справится за ${hours(b)}.`];
      return draftOf(row, wrap, (CREWS[wrap] as Crew).second(t, a), inHours(rat(b)), steps, { t, a });
    }
  }
}

export const DEFS = {
  t_work: {
    id: 't_work',
    exercise: 'problems',
    title: 'совместная работа',
    tipName: 'на совместную работу',
    advice: 'Складывай не часы, а доли работы за один час.',
    lesson: 'joint_work',
    dMin: 1280,
    dMax: 1400,
    source: 'generator',
    build,
  },
} satisfies Record<'t_work', PatternDef>;
