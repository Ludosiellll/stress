import { describe, expect, it } from 'vitest';
import { LESSON_IDS, type LessonId, type PatternId } from '../engine/types';
import { longDivision, longMultiplication } from './arith/column';
import { LESSONS } from './lessons';

/** The table of spec §4.8, re-listed: title, the «Виды» column, the number of lines, «Коротко». */
const TABLE: Readonly<Record<LessonId, readonly [string, readonly PatternId[], number, string]>> = {
  reverse_percent: ['Обратный процент', ['p_whole', 'p_reverse', 't_profitpct'], 3, 'найди 1 % старой цены и умножь на 100.'],
  percent_change: ['Изменение в процентах', ['p_what', 'p_change', 'p_twice'], 4, 'разницу дели на то, с чем сравнивают.'],
  fraction_division: ['Деление дробей', ['w_mixed', 'p_fracmul', 't_peritem'], 3, 'делить на дробь — умножать на перевёрнутую.'],
  proportion: ['Пропорция: прямая и обратная', ['p_direct', 'p_inverse', 'p_rate'], 3, 'сначала реши, прямая зависимость или обратная.'],
  joint_work: ['Совместная работа', ['t_work'], 4, 'складывай доли работы за час, а не часы.'],
  motion: ['Движение: навстречу и вдогонку', ['t_towards', 't_chase', 't_river'], 4, 'навстречу — складывай скорости, вдогонку — вычитай.'],
  mixtures: ['Смеси и растворы', ['t_mixture'], 3, 'считай граммы вещества, потом дели на весь раствор.'],
  average: ['Среднее', ['t_average'], 3, 'среднее × количество = сумма.'],
  parts: ['Части и доли', ['t_parts', 't_split'], 3, 'посчитай все части и найди одну.'],
  long_division: ['Деление в столбик', ['w_div', 'w_divdec'], 4, 'меньше делителя — в частное 0.'],
  long_multiplication: ['Умножение в столбик', ['w_mul', 'w_muldec'], 3, 'каждую новую строку сдвигай влево — под ту цифру, на которую умножаешь.'],
  chain: ['Счёт цепочкой', ['m_chain'], 3, 'слева направо, без правила «сначала умножение».'],
};

/** Integer division that must be exact: the reference arithmetic of the examples, on BigInt. */
function exact(a: bigint, b: bigint): bigint {
  expect(a % b).toBe(0n);
  return a / b;
}

/** The answer of each example, computed here from the numbers of its condition, and how the example writes it. */
const KEYS: Readonly<Record<LessonId, string>> = {
  reverse_percent: `вся цена — ${String(exact(1400n * 100n, 70n))} руб.`,
  percent_change: `150 : 600 = ${String(exact((750n - 600n) * 100n, 600n))} %`,
  fraction_division: `= ${String(exact(36n * 5n, 9n))}.`,
  proportion: `120 : 12 = ${String(exact(8n * 15n, 12n))} дней`,
  // 1/10 + 1/15 = (15 + 10) / 150 of the tank an hour.
  joint_work: `за ${String(exact(10n * 15n, 10n + 15n))} часов`,
  // 195 : (50 + 80) hours, written with one decimal place.
  motion: `через ${String(exact(1950n, 50n + 80n)).replace(/(\d)$/, ',$1')} часа`,
  mixtures: `${String(exact(200n * 20n, 100n))} : ${String(200n + 300n)} = ${String(exact(exact(200n * 20n, 100n) * 100n, 200n + 300n))} %`,
  average: `в четвёртый — ${String(4n * 45n - 130n)}.`,
  parts: `одна часть — ${String(exact(63n, 1n + 2n))} страница`,
  long_division: `2484 : 23 = ${String(exact(2484n, 23n))}`,
  long_multiplication: `406 × 37 = ${String(406n * 37n).replace(/^(\d+)(\d{3})$/, '$1 $2')}`,
  chain: `→ ${String(exact(7n * 6n - 12n, 5n) + 19n)}.`,
};

describe('LESSONS (§4.8)', () => {
  it('has exactly the twelve lessons of LESSON_IDS, each under its own id', () => {
    expect(Object.keys(LESSONS)).toEqual([...LESSON_IDS]);
    for (const id of LESSON_IDS) expect(LESSONS[id].id).toBe(id);
  });

  it.each(LESSON_IDS)('%s: title, kinds, number of lines and «Коротко» match the table', (id) => {
    const [title, patterns, lines, short] = TABLE[id];
    const lesson = LESSONS[id];
    expect(lesson.title).toBe(title);
    expect(lesson.patterns).toEqual(patterns);
    expect(lesson.lines).toHaveLength(lines);
    expect(lesson.lines.length).toBeGreaterThanOrEqual(3);
    expect(lesson.lines.length).toBeLessThanOrEqual(5);
    expect(lesson.short).toBe(short);
    expect(lesson.short.endsWith('.')).toBe(true);
  });

  it('lays out the two column examples with the column functions; the others have none', () => {
    expect(LESSONS.long_division.example).toEqual({
      text: '2484 : 23 = 108',
      column: longDivision({ digits: 2484, scale: 0 }, { digits: 23, scale: 0 }, { places: null }),
    });
    expect(LESSONS.long_multiplication.example).toEqual({
      text: '406 × 37 = 15 022',
      column: longMultiplication({ digits: 406, scale: 0 }, { digits: 37, scale: 0 }),
    });
    for (const id of LESSON_IDS) {
      if (id !== 'long_division' && id !== 'long_multiplication') expect(LESSONS[id].example.column).toBeNull();
    }
  });

  it.each(LESSON_IDS)('%s: the example states the answer the reference arithmetic gives', (id) => {
    expect(LESSONS[id].example.text).toContain(KEYS[id]);
  });

  it('has no Latin letters, double spaces, hyphen-minus before a digit or loose spaces in any text', () => {
    for (const lesson of Object.values(LESSONS)) {
      for (const s of [lesson.title, ...lesson.lines, lesson.example.text, lesson.short]) {
        expect(s.trim()).not.toBe('');
        expect(s).not.toMatch(/[A-Za-z]/);
        expect(s).not.toContain('  ');
        expect(s).toBe(s.trim());
        expect(s).not.toMatch(/(^|\s)-\d/);
      }
    }
  });
});
