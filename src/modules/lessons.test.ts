import { describe, expect, it } from 'vitest';
import { LESSON_IDS, type LessonId, type PatternId } from '../engine/types';
import { longDivision, longMultiplication } from './arith/column';
import { LESSONS } from './lessons';

interface Row { title: string; patterns: readonly PatternId[]; lines: readonly string[]; example: string; short: string }

/** The table of spec §4.8, re-listed row by row: title, the «Виды» column, the lines, the example, «Коротко». */
const TABLE: Readonly<Record<LessonId, Row>> = {
  reverse_percent: {
    title: 'Обратный процент',
    patterns: ['p_whole', 'p_reverse', 't_profitpct'],
    lines: [
      'Процент скидки или наценки считают от старой цены — от того, что было до изменения.',
      'После скидки 30 % осталось 70 % старой цены.',
      'Раздели новую цену на эти 70 и умножь на 100 — получишь старую.',
    ],
    example: 'После скидки 30 % рюкзак стоит 1400 руб. 70 % — это 1400, 1 % — 20, вся цена — 2000 руб.',
    short: 'найди 1 % старой цены и умножь на 100.',
  },
  percent_change: {
    title: 'Изменение в процентах',
    patterns: ['p_what', 'p_change', 'p_twice'],
    lines: [
      'Сколько процентов одно число от другого — раздели часть на целое и умножь на 100.',
      'На сколько процентов изменилось — найди разницу между „стало“ и „было“.',
      'Дели разницу на то, что было, а не на то, что стало.',
      '„На сколько процентов А больше, чем В“ — дели на число после слова „чем“.',
      'Два изменения подряд не складываются: +50 % и −50 % дают −25 %.',
    ],
    example: 'Было 600, стало 750. Разница 150; 150 : 600 = 25 %.',
    short: 'разницу дели на то, с чем сравнивают.',
  },
  fraction_division: {
    title: 'Деление дробей',
    patterns: ['w_mixed', 'p_fracmul', 't_peritem'],
    lines: [
      'Смешанное число сначала преврати в неправильную дробь: 1 4/5 = 9/5.',
      'Делить на дробь — значит умножать на перевёрнутую.',
      'Сначала сокращай, потом умножай.',
    ],
    example: '36 : 1 4/5 = 36 × 5/9 = 20.',
    short: 'делить на дробь — умножать на перевёрнутую.',
  },
  proportion: {
    title: 'Пропорция: прямая и обратная',
    patterns: ['p_direct', 'p_inverse', 'p_rate'],
    lines: [
      'Спроси себя: если одно растёт, другое растёт или падает?',
      'Растёт — прямая: найди, сколько приходится на одну штуку, и умножь.',
      'Падает — обратная: найди всю работу (комбайны × дни) и раздели на новое число комбайнов.',
    ],
    example: '8 комбайнов — 15 дней: вся работа 120. Двенадцати комбайнам нужно 120 : 12 = 10 дней.',
    short: 'сначала реши, прямая зависимость или обратная.',
  },
  joint_work: {
    title: 'Совместная работа',
    patterns: ['t_work'],
    lines: [
      'Запиши, какую часть работы каждый делает за час: 1/10 и 1/15.',
      'Сложи части: вместе за час — 1/10 + 1/15 = 1/6.',
      'Переверни дробь: вся работа — за 6 часов.',
      'Проверка: вместе всегда быстрее, чем самый быстрый в одиночку.',
    ],
    example: 'Насосы наполняют бак за 10 и за 15 часов. Вместе — за 6 часов.',
    short: 'складывай доли работы за час, а не часы.',
  },
  motion: {
    title: 'Движение: навстречу и вдогонку',
    patterns: ['t_towards', 't_chase', 't_river'],
    lines: [
      'Навстречу — скорости складываются.',
      'Вдогонку — из большей скорости вычитают меньшую.',
      'По течению — плюс скорость течения, против — минус.',
      'Время = расстояние : скорость сближения.',
    ],
    example: 'Машины едут навстречу друг другу со скоростями 50 и 80 км/ч, между ними 195 км: сближаются на 130 км в час, встретятся через 1,5 часа.',
    short: 'навстречу — складывай скорости, вдогонку — вычитай.',
  },
  mixtures: {
    title: 'Смеси и растворы',
    patterns: ['t_mixture'],
    lines: [
      'Следи за чистым веществом: сколько в растворе граммов соли.',
      'Долили воду — соли столько же, раствора больше.',
      'Процент — это соль, делённая на весь раствор.',
    ],
    example: 'В 200 г 20-процентного раствора 40 г соли. Долили 300 г воды: 40 : 500 = 8 %.',
    short: 'считай граммы вещества, потом дели на весь раствор.',
  },
  average: {
    title: 'Среднее',
    patterns: ['t_average'],
    lines: [
      'Среднее × количество = сумма. Это главный приём.',
      'Не хватает одного числа — найди всю сумму и вычти известные.',
      'Средняя скорость „туда и обратно“ — не среднее двух скоростей: считай весь путь и всё время.',
    ],
    example: 'Среднее за 4 дня — 45, всего 180. За три дня 130, в четвёртый — 50.',
    short: 'среднее × количество = сумма.',
  },
  parts: {
    title: 'Части и доли',
    patterns: ['t_parts', 't_split'],
    lines: [
      '„Втрое больше“ — это 1 часть и 3 части, всего 4.',
      'Раздели общее число на число частей — узнаешь одну часть.',
      'Делить пропорционально — значит дать каждому столько частей, сколько он внёс.',
    ],
    example: 'За два дня прочитано 63 страницы, во второй день вдвое больше, чем в первый: 1 + 2 = 3 части, одна часть — 21 страница.',
    short: 'посчитай все части и найди одну.',
  },
  long_division: {
    title: 'Деление в столбик',
    patterns: ['w_div', 'w_divdec'],
    lines: [
      'Бери слева столько цифр, чтобы число было не меньше делителя.',
      'Подбери цифру частного, умножь, вычти, снеси следующую цифру.',
      'Если после сноса число меньше делителя — пиши в частное 0 и сноси ещё.',
      'Делитель с запятой: перенеси запятую в обоих числах вправо на столько знаков, сколько их у делителя после запятой.',
    ],
    example: '2484 : 23 = 108',
    short: 'меньше делителя — в частное 0.',
  },
  long_multiplication: {
    title: 'Умножение в столбик',
    patterns: ['w_mul', 'w_muldec'],
    lines: [
      'Умножай на каждую цифру второго числа справа налево.',
      'Каждую новую строку сдвигай влево — под ту цифру, на которую умножаешь.',
      'Десятичные умножай как целые; в ответе отдели столько знаков, сколько их в обоих множителях вместе.',
    ],
    example: '406 × 37 = 15 022',
    short: 'умножай на каждую цифру второго числа, подписывай строку под этой цифрой и сложи все строки.',
  },
  chain: {
    title: 'Счёт цепочкой',
    patterns: ['m_chain'],
    lines: [
      'Считай строго по порядку записи, слева направо.',
      'Держи в голове одно число — последний результат.',
      'Правило „сначала умножение“ здесь не действует.',
    ],
    example: '7 × 6 − 12 : 5 + 19 → 42 → 30 → 6 → 25.',
    short: 'слева направо, без правила «сначала умножение».',
  },
};

/** The number of lines of each lesson in the table. */
const LINE_COUNTS: Readonly<Record<LessonId, number>> = {
  reverse_percent: 3,
  percent_change: 5,
  fraction_division: 3,
  proportion: 3,
  joint_work: 4,
  motion: 4,
  mixtures: 3,
  average: 3,
  parts: 3,
  long_division: 4,
  long_multiplication: 3,
  chain: 3,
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

  it.each(LESSON_IDS)('%s: title, kinds, lines, example and «Коротко» match the table', (id) => {
    const row = TABLE[id];
    const lesson = LESSONS[id];
    expect(lesson.title).toBe(row.title);
    expect(lesson.patterns).toEqual(row.patterns);
    expect(lesson.lines).toEqual(row.lines);
    expect(lesson.lines).toHaveLength(LINE_COUNTS[id]);
    expect(lesson.lines.length).toBeGreaterThanOrEqual(3);
    expect(lesson.lines.length).toBeLessThanOrEqual(5);
    expect(lesson.example.text).toBe(row.example);
    expect(lesson.short).toBe(row.short);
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
