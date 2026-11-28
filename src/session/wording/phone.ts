import type { LogicExerciseId } from '../../engine/types';
import { MOCK_GOAL_LINE } from './mock';
import { chartDay, difficultyWord } from './results';
import { timeLeftLine } from './task';

/**
 * The strings only the phone shows (phone spec §4.3–§4.5): its sections say the same as the laptop's in fewer words, and
 * name no key.
 */

/** «Упражнения», after the line of «Счёт на бумаге» (§4.3): the exercise is there for when paper is at hand (M-R3). */
export const PAPER_NOTE = 'Нужны бумага и ручка.';

/** «Настройки», under the buttons of the copy (§4.5). */
export const COPY_NOTE = 'Копия — один файл. С ним результаты переходят между телефоном и ноутбуком.';

/** The copy saved through the system dialog (§7): where to open it on the laptop. */
export const COPY_SAVED = 'Копия сохранена. На ноутбуке открой её: „Настройки → Дополнительно → Восстановить из копии“.';

/** «Восстановить из копии» on the phone (§7), instead of the laptop's line about «этом компьютере». */
export const RESTORE_NOTE_PHONE =
  'Загрузит тренировки из копии. Записи на этом телефоне не меняются и не удаляются: те, что уже есть, из копии пропускаются.';

/** «Результаты», under the name of an exercise (§4.4): «сложность {слово}»; «мало данных» stands alone. */
export function difficultyLine(word: string): string {
  return word === difficultyWord('few') ? word : `сложность ${word}`;
}

/** «Результаты», the test (§4.4): «Цель — 25 и больше. Последний раз — {когда}.» */
export function mockLastLine(when: string): string {
  return `${MOCK_GOAL_LINE}. Последний раз — ${when}.`;
}

const localDay = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;

/** When `iso` was, against the local day of `today`: «сегодня», «вчера», «{число} {месяца}» (with the year of another one). */
export function dayWord(iso: string, today: Date): string {
  const days = localDay(today) - localDay(new Date(iso));
  if (days === 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return chartDay(iso, today);
}

// ---------- a set by touch (phone spec §4.6–§4.12) ----------

/** The rule of a set, under the keys (§4.6, §4.12): on the phone «Пропустить» is a button, not the space bar. */
export const SKIP_NOTE = '„Пропустить“ засчитывается как ошибка.';

/** Under a task answered by a letter (§4.12), instead of the laptop's line about the keyboard's language. */
export const LETTER_HINT_PHONE = 'Ответ — русская буква. Алфавит без Ё.';

/** A key of the keypad that a rule names, and what it writes (§4.6). */
export interface RuleKey {
  key: ',' | '/' | ' ';
  meaning: string;
}

const COMMA_KEY: RuleKey = { key: ',', meaning: 'запятая: 2,5' };
const FRACTION_KEYS: readonly RuleKey[] = [COMMA_KEY, { key: '/', meaning: 'дробь: 2/5' }, { key: ' ', meaning: 'смешанное число: 1 3/4' }];

/**
 * The keys of the keypad each rule names instead of the laptop's keys (§4.6): the comma for every number answer but the
 * row «0…N» of «Внимание к деталям»; the slash and the space where the rule speaks of fractions and mixed numbers (since
 * U-R52 the rule of «Счёт на бумаге» does too); none for the options.
 */
export const RULE_KEYS: Readonly<Record<LogicExerciseId, readonly RuleKey[]>> = {
  mental: [COMMA_KEY],
  written: FRACTION_KEYS,
  percent: FRACTION_KEYS,
  problems: FRACTION_KEYS,
  numseries: FRACTION_KEYS,
  words: [],
  proverbs: [],
  inference: [],
  details: [],
};

/** The pause of a set (§4.10): its heading and its two buttons (the laptop's still say «Завершить сессию», U-R38). */
export const PAUSE_LABELS = { title: 'Пауза', resume: 'Продолжить', exit: 'Закончить на сегодня' } as const;

/** The buttons of a set (§4.7, §4.9): «Пауза» at the top, the others at the bottom. */
export const SET_BUTTONS = { pause: 'Пауза', skip: 'Пропустить', answer: 'Ответить', next: 'Дальше' } as const;

/** The keys of the keypad (src/ui/keypad.ts names the same ones): the signs, «Стереть» and its long press. */
type PhoneKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | ',' | '-' | '/' | ' ' | 'erase' | 'clear';

/** What a key of the keypad shows (§4.8): the space and «Стереть» in words, the minus as «−». */
export const KEY_CAPS: Readonly<Record<PhoneKey, string>> = {
  '0': '0',
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  ',': ',',
  '-': '−',
  '/': '/',
  ' ': 'пробел',
  erase: 'Стереть',
  clear: 'Стереть всё',
};

/** The names a screen reader says for the keys that are signs. */
export const KEY_NAMES: Readonly<Partial<Record<PhoneKey, string>>> = { ',': 'запятая', '-': 'минус', '/': 'дробь' };

/** «3 из 8»: the place of the task in its set, in the row of the time (M-R17). */
export function taskCount(i: number, n: number): string {
  return `${String(i)} из ${String(n)}`;
}

/** «Осталось: 48 с» in two parts: a low screen shows only «48 с» next to the bar (mockup a-task-long-640). */
export function timeLeftParts(leftMs: number): { word: string; value: string } {
  const line = timeLeftLine(leftMs);
  const at = line.indexOf(' ');
  return { word: line.slice(0, at), value: line.slice(at + 1) };
}

// ---------- «Как на тесте» by touch (phone spec §4.12, §4.13) ----------

/** «Ответить» with nothing entered (§4.12), instead of the laptop's line about the space bar. */
export const MOCK_EMPTY_PHONE = 'Введи ответ или нажми „Пропустить“.';

/** The button at the top of a task of the test and the title of its screen of the cells (§4.13). */
export const ALL_TASKS = 'Все задания';

/** The main button of «Все задания»: back to the task on screen. */
export function toTask(i: number): string {
  return `К заданию ${String(i)}`;
}

/** On the sheet of a task of the test: «Задание 18 из 50». */
export function taskOf(i: number, n: number): string {
  return `Задание ${String(i)} из ${String(n)}`;
}

/** The legend of the cells (§4.13; mockup a-mock-strip): answered and skipped with their counts, not opened, the task on screen. */
export function legendLines(answered: number, skipped: number): readonly [string, string, string, string] {
  return [`есть ответ · ${String(answered)}`, `пропущено · ${String(skipped)}`, 'не открывал', 'сейчас'];
}

/** The parts of the scale of the result on the phone, by their ranges alone (§4.13; mockup a-mock-result). */
export const LEVEL_RANGES_PHONE: readonly string[] = ['до 13', '14–18', '19–24', '25–29', '30+'];
