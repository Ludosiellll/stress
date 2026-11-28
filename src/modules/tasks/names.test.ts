import { describe, expect, it } from 'vitest';
import { ALL_PATTERN_IDS, type PatternId } from '../../engine/types';
import { HELD_OUT_FAMILIES, TRAINING_FAMILIES } from '../numseries/families';
import { FAMILY_NAMES, patternNames, type PatternNames } from './names';
import { PATTERNS, type TaskPatternId } from './registry';

/** The table «Семейства рядов» of spec §2.13, row by row. */
const FAMILY_TABLE: ReadonlyArray<readonly [string, string, string, string]> = [
  ['arith', 'постоянный шаг', 'на ряды с постоянным шагом', 'Найди разность соседних чисел: она одна и та же.'],
  ['geom', 'умножение на одно число', 'на ряды с умножением', 'Раздели каждое число на предыдущее: множитель один и тот же.'],
  ['second', 'растущий шаг', 'на ряды с растущим шагом', 'Выпиши разности соседних чисел и найди правило уже для них.'],
  ['alt', 'два ряда через один', 'на два ряда через один', 'Посмотри на числа через одно: это два отдельных ряда.'],
  ['fib', 'сумма двух предыдущих', 'на ряды из сумм', 'Проверь, не равно ли число сумме двух предыдущих.'],
  ['linrec', 'умножь и прибавь', 'на ряды «умножь и прибавь»', 'Попробуй умножить предыдущее число и прибавить одно и то же.'],
  ['powers', 'квадраты и кубы', 'на квадраты и кубы', 'Сравни числа с квадратами и кубами: 1, 4, 9, 16 и 1, 8, 27, 64.'],
  ['opcycle', 'чередование действий', 'на ряды с чередованием действий', 'Проверь, не чередуются ли два действия: например, прибавить и умножить.'],
  ['letters', 'буквенный ряд', 'на буквенные ряды', 'Замени буквы их номерами в алфавите и ищи правило для чисел.'],
  ['addsub', 'повторяющиеся шаги', 'на ряды с повторяющимися шагами', 'Выпиши шаги между числами: они повторяются по кругу.'],
  ['primes', 'простые числа', 'на простые числа', 'Вспомни простые числа: 2, 3, 5, 7, 11, 13, 17, 19, 23.'],
];

const isFamily = (p: PatternId): boolean => (TRAINING_FAMILIES as readonly string[]).includes(p) || (HELD_OUT_FAMILIES as readonly string[]).includes(p);

describe('FAMILY_NAMES', () => {
  it('names the 11 training families with the rows of §2.13 verbatim', () => {
    expect(Object.keys(FAMILY_NAMES)).toEqual([...TRAINING_FAMILIES]);
    expect(FAMILY_TABLE.map(([family]) => family)).toEqual([...TRAINING_FAMILIES]);
    for (const [family, title, tipName, advice] of FAMILY_TABLE) {
      expect(FAMILY_NAMES[family as keyof typeof FAMILY_NAMES]).toEqual({ title, tipName, advice });
    }
    expect(TRAINING_FAMILIES.map((f) => FAMILY_NAMES[f]?.title)).toEqual([
      'постоянный шаг',
      'умножение на одно число',
      'растущий шаг',
      'два ряда через один',
      'сумма двух предыдущих',
      'умножь и прибавь',
      'квадраты и кубы',
      'чередование действий',
      'буквенный ряд',
      'повторяющиеся шаги',
      'простые числа',
    ]);
  });

  it('gives the held-out families no names: training never shows them', () => {
    for (const f of HELD_OUT_FAMILIES) expect(FAMILY_NAMES[f]).toBeUndefined();
  });

  it('fits the advice of §7.4 (G10): advice up to 100 characters with a full stop, the tip up to 180', () => {
    for (const names of Object.values<PatternNames>(FAMILY_NAMES)) {
      expect(names.title).not.toBe('');
      expect(names.tipName).not.toBe('');
      expect(names.advice.length).toBeLessThanOrEqual(100);
      expect(names.advice.endsWith('.')).toBe(true);
      expect(`Чаще всего ошибался в заданиях ${names.tipName}. ${names.advice}`.length).toBeLessThanOrEqual(180);
    }
  });
});

describe('patternNames', () => {
  it('names a training family by FAMILY_NAMES', () => {
    expect(patternNames('arith').title).toBe('постоянный шаг');
    for (const [family, title, tipName, advice] of FAMILY_TABLE) {
      expect(patternNames(family as PatternId)).toEqual({ title, tipName, advice });
    }
  });

  it('names every other pattern by its registry definition, s_replace and the banks included', () => {
    for (const p of ALL_PATTERN_IDS.filter((id) => !isFamily(id))) {
      const def = PATTERNS[p as TaskPatternId];
      expect(patternNames(p)).toEqual({ title: def.title, tipName: def.tipName, advice: def.advice });
    }
    expect(patternNames('s_replace')).toEqual({
      title: 'ошибка в ряду',
      tipName: 'на ошибку в ряду',
      advice: 'Найди правило по большинству чисел: ошибочное число выпадает из него одно.',
    });
  });

  it('throws RangeError for a held-out family: it has no names', () => {
    for (const f of HELD_OUT_FAMILIES) expect(() => patternNames(f)).toThrow(RangeError);
    expect(() => patternNames('powstep')).toThrow(/powstep/);
  });
});
