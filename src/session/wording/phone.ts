import { MOCK_GOAL_LINE } from './mock';
import { chartDay, difficultyWord } from './results';

/**
 * The strings only the phone shows (phone spec §4.3–§4.5): its sections say the same as the laptop's in fewer words, and
 * name no key.
 */

/** «Упражнения», after the line of «Счёт на бумаге» (§4.3): the exercise is there for when paper is at hand (M-R3). */
export const PAPER_NOTE = 'Нужны бумага и ручка.';

/** «Настройки», under the buttons of the copy (§4.5). */
export const COPY_NOTE = 'Копия — один файл. С ним результаты переходят между телефоном и ноутбуком.';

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
