/**
 * The lints of the banks (spec §3.7, items 1–8) and the minimum sizes and distributions of §3.2 (Р15). A message reads
 * «{bank} №{id} (линт {n}): {what}»; an empty list means clean.
 */
import { plural } from '../../engine/text';
import type { AnalogyItem, AntonymItem, BankBase, CuratedSyllogism, KnowledgeItem, OddWordItem, ProverbPairItem, ProverbTwoItem, WordOrderItem, WordPairItem } from './bankTypes';
import { BANK_NAMES, type BankSet } from './source';

const MAX_WORD = 16;
const MAX_PHRASE = 80;
const MAX_WHY = 120;
/** A word: lower-case Cyrillic, a hyphen only between letters (§3.4 rule 2, §3.7 item 4). */
const WORD = /^[а-яё]+(?:-[а-яё]+)*$/;
/** Prefixes dropped before comparing an antonym with its word (§3.7 item 6), the longer first. */
const PREFIXES = ['анти', 'без', 'бес', 'не'];

/** Lower case, «ё» → «е», no outer spaces: the form repeats are compared in (§3.7 item 2). */
const norm = (s: string): string => s.trim().toLowerCase().replaceAll('ё', 'е');

/** The first four letters after dropping the prefixes «анти», «без», «бес», «не» as long as one is there. */
function root4(word: string): string {
  let s = norm(word);
  for (let p = PREFIXES.find((x) => s.startsWith(x)); p !== undefined; p = PREFIXES.find((x) => s.startsWith(x))) s = s.slice(p.length);
  return s.slice(0, 4);
}

/**
 * Whether a capital letter stands elsewhere than at the start of the text or of a sentence (after «.», «!», «?», «…»,
 * opening quotes and dashes may stand between). With `letters`, the standalone letters А, Б, В, Г are allowed: curated
 * syllogisms name their participants so (§3.4, L-R11); any other capital letter is an error there too.
 */
function capitalInside(text: string, letters: boolean): boolean {
  for (const m of text.matchAll(/\p{Lu}/gu)) {
    const before = text.slice(0, m.index).replace(/[\s«„"(—–-]+$/u, '');
    const alone = 'АБВГ'.includes(m[0]) && !/\p{L}/u.test(text.charAt(m.index - 1)) && !/\p{L}/u.test(text.charAt(m.index + 1));
    if (before !== '' && !/[.!?…]$/.test(before) && !(letters && alone)) return true;
  }
  return false;
}

/** Collects the messages of one bank. */
class Linter {
  readonly out: string[] = [];
  private readonly ids = new Set<number>();
  private readonly seen = new Map<string, number>();

  constructor(private readonly bank: keyof BankSet) {}

  say(id: number, lint: number, what: string): void {
    this.out.push(`${BANK_NAMES[this.bank]} №${String(id)} (линт ${String(lint)}): ${what}`);
  }

  /** Items 1 and 4 for every record: the number, the explanation (one sentence, L-R13). */
  record(r: BankBase, letters = false): void {
    if (!Number.isInteger(r.id) || r.id <= 0) this.say(r.id, 1, 'номер записи — не положительное целое');
    else if (this.ids.has(r.id)) this.say(r.id, 1, 'номер записи повторяется');
    this.ids.add(r.id);
    if (r.why.trim() === '') this.say(r.id, 4, 'пустое пояснение');
    if (r.why.length > MAX_WHY) this.say(r.id, 4, `пояснение длиннее ${String(MAX_WHY)} знаков`);
    // A second sentence: «.», «!», «?» or «…», spaces, maybe an opening quote or a dash, then a capital letter (L-R13).
    if (/[.!?…]\s*[«„"—–-]?\s*\p{Lu}/u.test(r.why)) this.say(r.id, 4, 'пояснение — больше одного предложения');
    this.text(r.id, r.why, letters);
  }

  /** Item 2: `key` was not met in this bank yet. */
  once(id: number, key: string, what: string): void {
    const first = this.seen.get(key);
    if (first === undefined) this.seen.set(key, id);
    else this.say(id, 2, `повтор ${what}: см. запись №${String(first)}`);
  }

  /** Item 4: words. */
  words(id: number, words: readonly string[]): void {
    for (const w of words) {
      if (!WORD.test(w)) this.say(id, 4, `слово «${w}»: только строчная кириллица и дефис`);
      else if (w.length > MAX_WORD) this.say(id, 4, `слово «${w}» длиннее ${String(MAX_WORD)} знаков`);
    }
  }

  /** Items 4 and 5: phrases. */
  phrases(id: number, phrases: readonly string[], letters = false): void {
    for (const p of phrases) {
      if (p.trim() === '') this.say(id, 4, 'пустая фраза');
      if (p.length > MAX_PHRASE) this.say(id, 4, `фраза длиннее ${String(MAX_PHRASE)} знаков: «${p}»`);
      this.text(id, p, letters);
    }
  }

  private text(id: number, text: string, letters: boolean): void {
    if (/[a-z]/i.test(text)) this.say(id, 4, `латиница: «${text}»`);
    if (capitalInside(text, letters)) this.say(id, 5, `заглавная буква в середине фразы: «${text}»`);
  }

  /** Item 3: options differ and the key is one of them. */
  options(id: number, options: readonly string[], key: number): void {
    if (new Set(options.map(norm)).size !== options.length) this.say(id, 3, 'варианты повторяются');
    if (!Number.isInteger(key) || key < 0 || key >= options.length) this.say(id, 3, 'ключ вне диапазона');
  }

  /** Item 2 for a set of options in any order. */
  optionSet(id: number, options: readonly string[]): void {
    this.once(id, 'options:' + options.map(norm).sort().join('|'), 'набора вариантов');
  }
}

function lintAntonyms(records: readonly AntonymItem[]): string[] {
  const l = new Linter('antonyms');
  for (const r of records) {
    l.record(r);
    l.words(r.id, [r.word, ...r.options]);
    l.once(r.id, 'word:' + norm(r.word), `слова «${r.word}»`);
    l.optionSet(r.id, r.options);
    l.options(r.id, r.options, r.key);
    for (const o of r.options) if (norm(o) === norm(r.word)) l.say(r.id, 3, `вариант «${o}» равен слову-заданию`);
    const options: readonly string[] = r.options;
    const antonym = options[r.key];
    if (antonym !== undefined && root4(antonym) === root4(r.word)) {
      l.say(r.id, 6, `антоним «${antonym}» однокоренной или с приставкой не-, без-, бес-, анти-`);
    }
  }
  return l.out;
}

function lintWordPairs(records: readonly WordPairItem[]): string[] {
  const l = new Linter('wordPairs');
  for (const r of records) {
    l.record(r);
    l.words(r.id, [r.a, r.b]);
    l.once(r.id, [norm(r.a), norm(r.b)].sort().join('|'), `пары «${r.a} — ${r.b}»`);
    if (norm(r.a) === norm(r.b)) l.say(r.id, 3, 'слова пары совпадают');
    if (r.key !== 'neither' && norm(r.a).slice(0, 4) === norm(r.b).slice(0, 4) && root4(r.a) === root4(r.b)) l.say(r.id, 6, 'слова пары одного корня — совпадают первые четыре буквы и после приставок не-, без-, бес-, анти-');
  }
  return l.out;
}

function lintOddWords(records: readonly OddWordItem[]): string[] {
  const l = new Linter('oddWords');
  for (const r of records) {
    l.record(r);
    l.words(r.id, r.options);
    l.optionSet(r.id, r.options);
    l.options(r.id, r.options, r.key);
    // Item 6 for «лишнее слово» (L-R12): no two options share their first four letters — two words of one root give a
    // 2 + 3 cue. That no option is the general word for the others, or a part, source or stage of another, is checked by hand.
    r.options.forEach((x, i) => {
      for (const y of r.options.slice(i + 1)) {
        if (norm(x).slice(0, 4) === norm(y).slice(0, 4)) l.say(r.id, 6, `варианты «${x}» и «${y}» начинаются с одних и тех же четырёх букв`);
      }
    });
  }
  return l.out;
}

function lintAnalogies(records: readonly AnalogyItem[]): string[] {
  const l = new Linter('analogies');
  for (const r of records) {
    l.record(r);
    l.words(r.id, [r.a, r.b, r.c, ...r.options]);
    l.once(r.id, 'task:' + [r.a, r.b, r.c].map(norm).join('|'), `задания «${r.a} — ${r.b}, ${r.c}»`);
    l.optionSet(r.id, r.options);
    l.options(r.id, r.options, r.key);
    const task = new Set([r.a, r.b, r.c].map(norm));
    for (const o of r.options) if (task.has(norm(o))) l.say(r.id, 6, `среди вариантов слово-задание «${o}»`);
  }
  return l.out;
}

function lintProverbPairs(records: readonly ProverbPairItem[]): string[] {
  const l = new Linter('proverbPairs');
  for (const r of records) {
    l.record(r);
    l.phrases(r.id, [r.a, r.b]);
    for (const p of [r.a, r.b]) l.once(r.id, norm(p), `фразы «${p}»`);
    if (norm(r.a) === norm(r.b)) l.say(r.id, 3, 'фразы пары совпадают');
  }
  return l.out;
}

function lintProverbTwos(records: readonly ProverbTwoItem[]): string[] {
  const l = new Linter('proverbTwos');
  for (const r of records) {
    l.record(r);
    l.phrases(r.id, r.options);
    for (const p of r.options) l.once(r.id, norm(p), `фразы «${p}»`);
    l.options(r.id, r.options, 0);
    const [x, y] = r.key;
    if (!(Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < y && y < r.options.length)) {
      l.say(r.id, 3, 'ключ — не два разных номера по возрастанию');
    }
  }
  return l.out;
}

/** The words of a sentence: lower case, punctuation dropped, dashes and empty pieces left out. */
const sentenceWords = (sentence: string): string[] =>
  sentence
    .split(/\s+/)
    .map((w) => w.toLowerCase().replace(/[^\p{L}-]/gu, ''))
    .filter((w) => /\p{L}/u.test(w));

function lintWordOrder(records: readonly WordOrderItem[]): string[] {
  const l = new Linter('wordOrder');
  for (const r of records) {
    l.record(r);
    l.words(r.id, r.words);
    l.once(r.id, 'words:' + r.words.map(norm).sort().join('|'), 'набора слов');
    if (r.words.length < 4 || r.words.length > 8) l.say(r.id, 3, 'нужно от 4 до 8 слов');
    if (!r.key) {
      if (r.sentence !== null) l.say(r.id, 8, 'при ключе «нет» предложения быть не должно');
    } else if (r.sentence === null) {
      l.say(r.id, 8, 'при ключе «да» нужно предложение');
    } else {
      l.phrases(r.id, [r.sentence]);
      const said = sentenceWords(r.sentence);
      const words = r.words.map((w) => w.toLowerCase());
      if ([...said].sort().join(' ') !== [...words].sort().join(' ')) l.say(r.id, 8, 'слова предложения не совпадают со словами записи');
      else if (said.join(' ') === words.join(' ')) l.say(r.id, 8, 'слова записи стоят в том же порядке, что в предложении');
    }
  }
  return l.out;
}

function lintKnowledge(records: readonly KnowledgeItem[]): string[] {
  const l = new Linter('knowledge');
  for (const r of records) {
    l.record(r);
    l.phrases(r.id, [r.stem, ...r.options]);
    l.once(r.id, norm(r.stem), `вопроса «${r.stem}»`);
    const yesNo = r.options.length === 2 && r.options[0] === 'да' && r.options[1] === 'нет';
    if (r.options.length !== 4 && !yesNo) l.say(r.id, 3, 'нужно 4 варианта или «да» и «нет»');
    l.options(r.id, r.options, r.key);
  }
  return l.out;
}

function lintSyllogisms(records: readonly CuratedSyllogism[]): string[] {
  const l = new Linter('syllogisms');
  for (const r of records) {
    l.record(r, true);
    l.phrases(r.id, [...r.premises, r.conclusion], true);
    l.once(r.id, [...r.premises, r.conclusion].map(norm).join('|'), 'утверждений и вывода');
    if (r.premises.length < 2 || r.premises.length > 3) l.say(r.id, 3, 'нужно 2 или 3 утверждения');
  }
  return l.out;
}

/** Item 7: a pair of words and an antonym record with the same two words agree. */
function lintAgreement(set: BankSet): string[] {
  const l = new Linter('wordPairs');
  for (const p of set.wordPairs) {
    if (p.key === 'neither') continue;
    for (const [x, y] of [
      [p.a, p.b],
      [p.b, p.a],
    ] as const) {
      for (const r of set.antonyms) {
        const at = r.options.findIndex((o) => norm(o) === norm(y));
        if (norm(r.word) !== norm(x) || at < 0) continue;
        if (p.key === 'opposite' && at !== r.key) l.say(p.id, 7, `пара противоположна, а у антонимов №${String(r.id)} ключ — не «${y}»`);
        if (p.key === 'same' && at === r.key) l.say(p.id, 7, `пара близка по смыслу, а у антонимов №${String(r.id)} «${y}» — ключ`);
      }
    }
  }
  return l.out;
}

/** Lints 1–8 of §3.7 over the nine banks, without the minimums (minimumProblems). An empty list means clean. */
export function lintBanks(set: BankSet): string[] {
  return [
    ...lintAntonyms(set.antonyms),
    ...lintWordPairs(set.wordPairs),
    ...lintOddWords(set.oddWords),
    ...lintAnalogies(set.analogies),
    ...lintProverbPairs(set.proverbPairs),
    ...lintProverbTwos(set.proverbTwos),
    ...lintWordOrder(set.wordOrder),
    ...lintKnowledge(set.knowledge),
    ...lintSyllogisms(set.syllogisms),
    ...lintAgreement(set),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Minimums and distributions (§3.2)

const records = (n: number): string => `${String(n)} ${plural(n, 'запись', 'записи', 'записей')}`;

/** «{bank}: {what}{n} записей, нужно {min}» when n < min. */
function atLeast(out: string[], bank: keyof BankSet, what: string, n: number, min: number): void {
  if (n < min) out.push(`${BANK_NAMES[bank]}: ${what}${records(n)}, нужно ${String(min)}`);
}

function countBy<T>(xs: readonly T[], value: T): number {
  return xs.filter((x) => x === value).length;
}

const LABELS = [1, 2, 3] as const;
const SENSES = ['same', 'opposite', 'neither'] as const;
const RELS = ['part', 'tool', 'kind', 'cause', 'opposite', 'measure', 'place', 'doer'] as const;
const VERDICTS = ['true', 'false', 'unknown'] as const;
/** Shares of the proverb pairs in percent, and the tolerance in percentage points (Р15). */
const PROVERB_SHARES = { same: 40, opposite: 30, neither: 30 } as const;
const SHARE_TOLERANCE = 3;

const MINIMUMS: { readonly [K in keyof BankSet]: (out: string[], xs: BankSet[K]) => void } = {
  antonyms: (out, xs) => {
    atLeast(out, 'antonyms', '', xs.length, 120);
    for (const d of LABELS) atLeast(out, 'antonyms', `с меткой ${String(d)} — `, countBy(xs.map((r) => r.d), d), 30);
  },
  wordPairs: (out, xs) => {
    atLeast(out, 'wordPairs', '', xs.length, 240);
    for (const k of SENSES) atLeast(out, 'wordPairs', `с ключом ${k} — `, countBy(xs.map((r) => r.key), k), 80);
    atLeast(out, 'wordPairs', 'neither, похожих по звучанию — ', xs.filter((r) => r.key === 'neither' && soundAlike(r.a, r.b)).length, 40);
  },
  oddWords: (out, xs) => {
    atLeast(out, 'oddWords', '', xs.length, 100);
    for (const d of LABELS) atLeast(out, 'oddWords', `с меткой ${String(d)} — `, countBy(xs.map((r) => r.d), d), 25);
  },
  analogies: (out, xs) => {
    atLeast(out, 'analogies', '', xs.length, 100);
    for (const rel of RELS) atLeast(out, 'analogies', `с отношением ${rel} — `, countBy(xs.map((r) => r.rel), rel), 8);
  },
  proverbPairs: (out, xs) => {
    atLeast(out, 'proverbPairs', '', xs.length, 100);
    if (xs.length === 0) return;
    for (const k of SENSES) {
      const share = (100 * countBy(xs.map((r) => r.key), k)) / xs.length;
      if (Math.abs(share - PROVERB_SHARES[k]) > SHARE_TOLERANCE) {
        out.push(`${BANK_NAMES.proverbPairs}: доля ${k} — ${share.toFixed(1).replace('.', ',')} %, нужно ${String(PROVERB_SHARES[k])} ± ${String(SHARE_TOLERANCE)} %`);
      }
    }
  },
  proverbTwos: (out, xs) => {
    atLeast(out, 'proverbTwos', '', xs.length, 50);
  },
  wordOrder: (out, xs) => {
    atLeast(out, 'wordOrder', '', xs.length, 80);
    atLeast(out, 'wordOrder', 'с ключом «да» — ', countBy(xs.map((r) => r.key), true), 35);
    atLeast(out, 'wordOrder', 'с ключом «нет» — ', countBy(xs.map((r) => r.key), false), 35);
  },
  knowledge: (out, xs) => {
    atLeast(out, 'knowledge', '', xs.length, 60);
    atLeast(out, 'knowledge', '«да / нет» — ', xs.filter((r) => r.options.length === 2).length, 15);
  },
  syllogisms: (out, xs) => {
    atLeast(out, 'syllogisms', '', xs.length, 40);
    for (const v of VERDICTS) atLeast(out, 'syllogisms', `с ключом ${v} — `, countBy(xs.map((r) => r.key), v), 10);
  },
};

const ALL_BANKS = Object.keys(MINIMUMS) as (keyof BankSet)[];

/**
 * What the banks lack against the table of §3.2: the number of records and the required distribution. Only the banks
 * in `banks` (by default all nine); an empty list means enough. Each bank task checks its own bank; the closing task of
 * the track checks them all.
 */
export function minimumProblems(set: BankSet, banks: readonly (keyof BankSet)[] = ALL_BANKS): string[] {
  const out: string[] = [];
  const run = <K extends keyof BankSet>(bank: K, records: BankSet[K]): void => {
    MINIMUMS[bank](out, records);
  };
  for (const bank of banks) run(bank, set[bank]);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Sound-alike pairs (Р15)

function levenshtein(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      next.push(Math.min((row[j] as number) + 1, (next[j - 1] as number) + 1, (row[j - 1] as number) + cost));
    }
    row = next;
  }
  return row[b.length] as number;
}

/** Whether two words sound alike: after «ё» → «е», a common start of at least three letters or at most two edits apart. */
export function soundAlike(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  let common = 0;
  while (common < x.length && x[common] === y[common]) common++;
  return common >= 3 || levenshtein(x, y) <= 2;
}
