/**
 * The names of every pattern for the lines of «Подробнее» and the advice (§7.4, §7.6): a registry definition, or the
 * names of a number-series family (§2.13), which has no definition (it enters the framework through seriesTask).
 */
import type { FamilyId, PatternId } from '../../engine/types';
import { definitionOf } from './registry';

export interface PatternNames {
  /** «постоянный шаг: 3 из 3» in «Подробнее». */
  title: string;
  /** The end of «Чаще всего ошибался в заданиях …». */
  tipName: string;
  /** One sentence of advice, at most 100 characters. */
  advice: string;
}

/** The 11 training families, the table «Семейства рядов» of §2.13; the held-out ones are never shown and have none. */
export const FAMILY_NAMES: Readonly<Partial<Record<FamilyId, PatternNames>>> = {
  arith: { title: 'постоянный шаг', tipName: 'на ряды с постоянным шагом', advice: 'Найди разность соседних чисел: она одна и та же.' },
  geom: { title: 'умножение на одно число', tipName: 'на ряды с умножением', advice: 'Раздели каждое число на предыдущее: множитель один и тот же.' },
  second: { title: 'растущий шаг', tipName: 'на ряды с растущим шагом', advice: 'Выпиши разности соседних чисел и найди правило уже для них.' },
  alt: { title: 'два ряда через один', tipName: 'на два ряда через один', advice: 'Посмотри на числа через одно: это два отдельных ряда.' },
  fib: { title: 'сумма двух предыдущих', tipName: 'на ряды из сумм', advice: 'Проверь, не равно ли число сумме двух предыдущих.' },
  linrec: { title: 'умножь и прибавь', tipName: 'на ряды «умножь и прибавь»', advice: 'Попробуй умножить предыдущее число и прибавить одно и то же.' },
  powers: { title: 'квадраты и кубы', tipName: 'на квадраты и кубы', advice: 'Сравни числа с квадратами и кубами: 1, 4, 9, 16 и 1, 8, 27, 64.' },
  opcycle: {
    title: 'чередование действий',
    tipName: 'на ряды с чередованием действий',
    advice: 'Проверь, не чередуются ли два действия: например, прибавить и умножить.',
  },
  letters: { title: 'буквенный ряд', tipName: 'на буквенные ряды', advice: 'Замени буквы их номерами в алфавите и ищи правило для чисел.' },
  addsub: { title: 'повторяющиеся шаги', tipName: 'на ряды с повторяющимися шагами', advice: 'Выпиши шаги между числами: они повторяются по кругу.' },
  primes: { title: 'простые числа', tipName: 'на простые числа', advice: 'Вспомни простые числа: 2, 3, 5, 7, 11, 13, 17, 19, 23.' },
};

/**
 * The names of a pattern: those of its definition in PATTERNS, else of FAMILY_NAMES. RangeError for a held-out family
 * (powstep, twostep, digitsum): training never shows it, so no advice or line names it.
 */
export function patternNames(p: PatternId): PatternNames {
  const def = definitionOf(p);
  if (def !== undefined) return { title: def.title, tipName: def.tipName, advice: def.advice };
  const families: Readonly<Partial<Record<PatternId, PatternNames>>> = FAMILY_NAMES;
  const names = families[p];
  if (names === undefined) throw new RangeError(`${p}: a held-out number-series family has no names`);
  return names;
}
