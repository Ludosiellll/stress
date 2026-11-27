/**
 * The glossary lint (spec §12.4, §7.13): the words of the glossary's left column that no string for the user may
 * contain. Used by the tests of the wording catalogue and, from I6b, on the text of every screen.
 */

/** The list of §12.4, in its order; stems stand for every form of the word. */
export const FORBIDDEN = [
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
] as const;

export type ForbiddenWord = (typeof FORBIDDEN)[number];

/** Not after a letter: the start of a word. */
const START = '(?<!\\p{L})';
/** Not before a letter: the end of a word. */
const END = '(?!\\p{L})';

const word = (w: string): RegExp => new RegExp(`${START}${w}${END}`, 'iu');
const stem = (w: string): RegExp => new RegExp(`${START}${w}`, 'iu');

/** How each word is found: abbreviations as whole words, stems at the start of a word, any case. */
const PATTERNS: Readonly<Record<ForbiddenWord, RegExp>> = {
  ПЗМР: word('ПЗМР'),
  СЗМР: word('СЗМР'),
  РДО: word('РДО'),
  'Go/No-Go': word('go/no-go'),
  'no-go': word('no-go'),
  SD: word('SD'),
  CV: word('CV'),
  IQR: word('IQR'),
  медиан: stem('медиан'),
  ступен: stem('ступен'),
  рейтинг: stem('рейтинг'),
  балл: stem('балл'),
  штраф: stem('штраф'),
  // every form: уровень, уровня, уровне, уровни…
  уровень: stem('уров(?:ень|н)'),
  блок: stem('блок'),
  модул: stem('модул'),
  сесси: stem('сесси'),
  // калибровка, калибруется (ruling U-R22)
  калибров: stem('калибр(?:ов|у)'),
  перегруз: stem('перегруз'),
  финишер: stem('финишер'),
  интерференц: stem('интерференц'),
  полос: stem('полос'),
  'окно ответа': stem('окн\\p{L}* ответа'),
  раскладк: stem('раскладк'),
  // диагностика, диагностический (ruling U-R22)
  диагностик: stem('диагност'),
  тайминг: stem('тайминг'),
  Гц: word('Гц'),
  прогон: stem('прогон'),
  // на приборе, на приборах; «для прибора» stays clean (ruling U-R22)
  'на приборе': word('на прибор(?:е|ах)'),
};

/** «баллы», «27 баллов», «24 балла», «21 балл»: every form, in the texts of «Как на тесте» (§12.4, ruling U-R22). */
const MOCK_POINTS = new RegExp(`${START}балл\\p{L}*`, 'giu');
/** The line of the real test on the difficulty charts in «Подробнее» (§7.13). */
const REAL_TEST_LEVEL = new RegExp(`${START}уровень настоящего теста${END}`, 'giu');

/**
 * The forbidden words in `text`, in the order of FORBIDDEN. `mock`: a text of «Как на тесте» — every form of «балл»
 * and the words about the level (the names of the levels, «уровень {слово}») are allowed; `details`: a text of
 * «Подробнее» — «уровень настоящего теста» is allowed. Any run of white space (a no-break space, a line break) counts
 * as one space.
 */
export function findForbidden(text: string, o: { mock?: boolean; details?: boolean } = {}): ForbiddenWord[] {
  let t = text.replace(/\s+/gu, ' ');
  if (o.details === true) t = t.replace(REAL_TEST_LEVEL, ' ');
  if (o.mock === true) t = t.replace(MOCK_POINTS, ' ');
  return FORBIDDEN.filter((w) => !(o.mock === true && w === 'уровень') && PATTERNS[w].test(t));
}
