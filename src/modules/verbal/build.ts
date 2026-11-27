/** A task from a bank record (spec §3.3). */
import { createRng, deriveSeed } from '../../engine/rng';
import type { PatternId } from '../../engine/types';
import type { AnswerSpec, Prompt, TaskItem } from '../tasks/types';
import type { BankBase, Sense, Verdict3 } from './bankTypes';
import { DEFS } from './patterns';
import { activeBanks, bankPatternOf, type BankPatternId, type BankSet } from './source';

/** The prompts a bank gives: options to choose one of, or two of five. */
export type BankPrompt = Extract<Prompt, { kind: 'choice' | 'pick2' }>;
export type BankTask = TaskItem & { prompt: BankPrompt };

/** The time for a task of each bank pattern, ms (§3.1, column t). */
const LIMIT_MS: Readonly<Record<BankPatternId, number>> = {
  v_antonym: 20_000,
  v_pair: 15_000,
  v_odd: 20_000,
  v_analogy: 25_000,
  pr_pair: 25_000,
  pr_two: 40_000,
  l_curated: 30_000,
  l_wordorder: 30_000,
  k_fact: 15_000,
};

/** D of a record: the base D of the pattern + 150 per label above 1 (§3.3). */
export function bankDifficulty(pattern: BankPatternId, d: 1 | 2 | 3): number {
  return DEFS[pattern].dMin + 150 * (d - 1);
}

/** The options of fixed meaning: never shuffled, always in this order (§3.1). */
const SENSES = ['близки по смыслу', 'противоположны', 'ни то ни другое'];
const SENSE_KEY: Readonly<Record<Sense, number>> = { same: 0, opposite: 1, neither: 2 };
const VERDICTS = ['верно', 'неверно', 'неопределённо'];
const VERDICT_KEY: Readonly<Record<Verdict3, number>> = { true: 0, false: 1, unknown: 2 };
const YES_NO = ['да', 'нет'];

/** The question of a curated syllogism by the number of premises, as for the generated ones (§3.6). */
const CURATED_STEMS: Readonly<Partial<Record<number, string>>> = {
  2: 'Первые два утверждения верны. Верно ли третье?',
  3: 'Первые три утверждения верны. Верно ли четвёртое?',
};

interface Draft {
  record: BankBase;
  prompt: BankPrompt;
  answer: AnswerSpec;
}

function recordOf<T extends BankBase>(records: readonly T[], id: number, pattern: BankPatternId): T {
  const record = records.find((r) => r.id === id);
  if (record === undefined) throw new RangeError(`${pattern}: no record ${String(id)}`);
  return record;
}

/** The order of n shuffled options: createRng(deriveSeed(shuffleSeed, 'options')).shuffle([0 … n − 1]). */
function shuffledOrder(shuffleSeed: number, n: number): number[] {
  return createRng(deriveSeed(shuffleSeed, 'options')).shuffle(Array.from({ length: n }, (_, i) => i));
}

function choice(record: BankBase, stem: string, context: readonly string[], options: readonly string[], key: number, order: readonly number[]): Draft {
  return {
    record,
    prompt: { kind: 'choice', stem, context: [...context], options: order.map((i) => options[i] as string), order: [...order] },
    answer: { kind: 'choice', key, options: options.length },
  };
}

const shuffled = (record: BankBase, stem: string, options: readonly string[], key: number, shuffleSeed: number): Draft =>
  choice(record, stem, [], options, key, shuffledOrder(shuffleSeed, options.length));

const fixed = (record: BankBase, stem: string, context: readonly string[], options: readonly string[], key: number): Draft =>
  choice(record, stem, context, options, key, options.map((_, i) => i));

/** A word of l_wordorder as shown: lower case, without punctuation (§3.3). */
const bareWord = (word: string): string => word.toLowerCase().replace(/[^\p{L}-]/gu, '');

function draft(set: BankSet, pattern: BankPatternId, id: number, shuffleSeed: number): Draft {
  switch (pattern) {
    case 'v_antonym': {
      const r = recordOf(set.antonyms, id, pattern);
      return shuffled(r, `Какое слово противоположно по смыслу слову „${r.word}“?`, r.options, r.key, shuffleSeed);
    }
    case 'v_pair': {
      const r = recordOf(set.wordPairs, id, pattern);
      return fixed(r, `Как связаны по смыслу слова „${r.a}“ и „${r.b}“?`, [], SENSES, SENSE_KEY[r.key]);
    }
    case 'v_odd': {
      const r = recordOf(set.oddWords, id, pattern);
      return shuffled(r, 'Какое слово лишнее?', r.options, r.key, shuffleSeed);
    }
    case 'v_analogy': {
      const r = recordOf(set.analogies, id, pattern);
      // The question starts with a capital letter; the bank words stay lower case (L-R10).
      const stem = `${r.a} — ${r.b}. Так же ${r.c} — …?`;
      return shuffled(r, stem.charAt(0).toUpperCase() + stem.slice(1), r.options, r.key, shuffleSeed);
    }
    case 'pr_pair': {
      const r = recordOf(set.proverbPairs, id, pattern);
      return fixed(r, 'Как связаны по смыслу эти две фразы?', [r.a, r.b], SENSES, SENSE_KEY[r.key]);
    }
    case 'pr_two': {
      const r = recordOf(set.proverbTwos, id, pattern);
      const order = shuffledOrder(shuffleSeed, r.options.length);
      const [x, y] = r.key;
      return {
        record: r,
        prompt: { kind: 'pick2', stem: 'Найди две фразы, которые говорят об одном и том же.', options: order.map((i) => r.options[i] as string), order },
        answer: { kind: 'pick2', key: x < y ? [x, y] : [y, x] },
      };
    }
    case 'l_curated': {
      const r = recordOf(set.syllogisms, id, pattern);
      const stem = CURATED_STEMS[r.premises.length];
      if (stem === undefined) throw new RangeError(`l_curated: record ${String(id)} has ${String(r.premises.length)} premises, not 2 or 3`);
      const lines = [...r.premises, r.conclusion].map((line, i) => `${String(i + 1)}. ${line}`);
      return fixed(r, stem, lines, VERDICTS, VERDICT_KEY[r.key]);
    }
    case 'l_wordorder': {
      const r = recordOf(set.wordOrder, id, pattern);
      const line = r.words.map(bareWord).join(' · ');
      return fixed(r, 'Можно ли из всех этих слов, не меняя их, составить осмысленное предложение?', [line], YES_NO, r.key ? 0 : 1);
    }
    case 'k_fact': {
      const r = recordOf(set.knowledge, id, pattern);
      // «да / нет» keeps its order (§3.1); four options are shuffled.
      return r.options.length === 2 ? fixed(r, r.stem, [], r.options, r.key) : shuffled(r, r.stem, r.options, r.key, shuffleSeed);
    }
  }
}

/**
 * The task of record `itemId` of the bank of `pattern` in `set`: seed = the record number, D by its label, options
 * shuffled by `shuffleSeed` where the pattern shuffles them, the explanation as the one line of solution. targetD is the
 * task's own D: a bank task is not built for a target. params keep the label and the shuffle seed, which with the
 * pattern and the record number reproduce the task. RangeError for a pattern without a bank or an unknown record.
 */
export function bankTaskFrom(set: BankSet, pattern: PatternId, itemId: number, shuffleSeed: number): BankTask {
  const p = bankPatternOf(pattern);
  const { record, prompt, answer } = draft(set, p, itemId, shuffleSeed);
  const difficulty = bankDifficulty(p, record.d);
  return {
    id: `${p}:${String(record.id)}`,
    exercise: DEFS[p].exercise,
    pattern: p,
    seed: record.id,
    targetD: difficulty,
    difficulty,
    prompt,
    answer,
    solution: [record.why],
    column: null,
    baseLimitMs: LIMIT_MS[p],
    params: { d: record.d, shuffleSeed },
  };
}

/** The task of record `itemId` from the active banks (spec §3.3). */
export function bankTask(pattern: PatternId, itemId: number, shuffleSeed: number): TaskItem {
  return bankTaskFrom(activeBanks(), pattern, itemId, shuffleSeed);
}
