import { describe, expect, it } from 'vitest';
import { L_NORM } from '../engine/planner';
import { isReactionModule, LOGIC_EXERCISE_IDS, MODULE_IDS, REACTION_MODULE_IDS } from '../engine/types';
import { createRng } from '../engine/rng';
import { EXERCISE_ORDER, EXERCISES, lNorm, moduleTitles, reactionModules } from './registry';
import { szmr } from './reaction/szmr';

/** The catalogue table of spec §8.3, row by row: id, title, what it trains, cardLine, what the selection calls it. */
const CATALOGUE: ReadonlyArray<readonly [string, string, string, string, string]> = [
  ['mental', 'Устный счёт', 'Быстрый счёт в уме: сложение, умножение, деление, цепочки.', 'быстрый счёт в уме', 'устный счёт, арифметический счёт'],
  ['written', 'Счёт на бумаге', 'Умножение и деление в столбик, десятичные и смешанные числа.', 'умножение и деление в столбик', 'вычисления на бумаге, деление в столбик'],
  ['percent', 'Проценты и дроби', 'Проценты, дроби и пропорции — основа половины задач теста.', 'скидки, доли, пропорции', 'задачи на проценты и дроби (КОТ)'],
  ['problems', 'Задачи', 'Текстовые задачи: цена, скорость, работа, части, возраст, смеси.', 'скорость, работа, цена', 'арифметические задачи (КОТ)'],
  ['numseries', 'Числовые ряды', 'Найти закономерность и продолжить ряд.', 'найти правило и продолжить ряд', 'числовые ряды, закономерности'],
  ['words', 'Слова', 'Противоположные и близкие слова, лишнее слово, аналогии.', 'близкие и противоположные по смыслу', 'антонимы, аналогии, исключение лишнего (КОТ)'],
  ['proverbs', 'Пословицы', 'Сравнить смысл двух фраз, найти две с одним смыслом.', 'общий смысл двух фраз', 'пословицы: сравнение смысла (КОТ)'],
  ['inference', 'Логические выводы', 'Верен ли вывод из двух утверждений; можно ли собрать предложение.', 'следует ли вывод из условий', 'силлогизмы, логичность умозаключений (КОТ)'],
  ['details', 'Внимание к деталям', 'Найти одинаковые пары чисел и фамилий.', 'найти одинаковые пары', 'сверка, внимание к деталям (КОТ)'],
  ['mock', 'Как на тесте', '50 разных заданий за 15 минут.', '50 заданий за 15 минут', 'КОТ — краткий ориентировочный тест'],
  ['pzmr', 'Простая реакция', 'Нажать как можно быстрее, когда появится сигнал.', 'нажать, как только появится сигнал', 'простая зрительно-моторная реакция (ПЗМР)'],
  ['szmr', 'Реакция с выбором', 'Разным сигналам — разные клавиши.', 'на каждый сигнал своя клавиша', 'сложная зрительно-моторная реакция, реакция выбора (СЗМР)'],
  ['gonogo', 'Нажать или удержаться', 'На один сигнал нажимать, на другой — нет.', 'нажимать не на каждый сигнал', 'реакция различения, Go/No-Go'],
  ['rdo', 'Поймай момент', 'Нажать точно в тот момент, когда точка дойдёт до отметки.', 'нажать точно в срок', 'реакция на движущийся объект (РДО)'],
  ['pomeh', 'Реакция при помехах', 'Отвечать на свой сигнал, когда вокруг отвлекают.', 'отвечать, когда отвлекают', 'помехоустойчивость'],
  ['stroop', 'Цвет и слово', 'Отвечать по цвету букв, а не по слову.', 'отвечать по цвету, а не по слову', 'тест Струпа'],
  ['taskswitch', 'Смена правил', 'Правило ответа меняется — успевай переключаться.', 'успевать за сменой правила', 'переключение внимания'],
  ['gorbov', 'Красно-чёрная таблица', 'Искать числа двух цветов по порядку и чередуя.', 'числа двух цветов по порядку', 'красно-чёрные таблицы Шульте — Горбова'],
  ['schulte', 'Поиск чисел', 'Найти все числа таблицы по порядку.', 'найти числа по порядку', 'таблицы Шульте'],
  ['memory', 'Память', 'Запомнить ряд цифр, букв или клеток и повторить.', 'запомнить ряд и повторить', 'оперативная память, запоминание чисел'],
];

describe('EXERCISES (spec §8.3)', () => {
  it('EXERCISE_ORDER is the order of the table; EXERCISES holds every exercise and «Как на тесте», nothing else', () => {
    expect(EXERCISE_ORDER).toEqual(CATALOGUE.map(([id]) => id));
    expect(Object.keys(EXERCISES).sort()).toEqual([...EXERCISE_ORDER].sort());
    expect(new Set(EXERCISE_ORDER).size).toBe(20);
    const ids: readonly string[] = EXERCISE_ORDER;
    for (const id of [...MODULE_IDS, ...LOGIC_EXERCISE_IDS, 'mock']) expect(ids).toContain(id);
  });

  it.each(CATALOGUE)('%s: the title, the line of what it trains, cardLine and the alias of the table', (id, title, about, cardLine, alias) => {
    expect(EXERCISES[id as keyof typeof EXERCISES]).toMatchObject({ id, title, about, cardLine, alias });
  });

  it('cardLine is lower-case without a final full stop; the line of what it trains is a sentence', () => {
    for (const id of EXERCISE_ORDER) {
      const { cardLine, about } = EXERCISES[id];
      expect(cardLine.charAt(0)).toBe(cardLine.charAt(0).toLowerCase());
      expect(cardLine.endsWith('.')).toBe(false);
      expect(about.endsWith('.')).toBe(true);
    }
  });

  it('«Счёт и логика» and «Как на тесте» are paper, the others device; groups logic, reaction and memory', () => {
    const logic: readonly string[] = [...LOGIC_EXERCISE_IDS, 'mock'];
    for (const id of EXERCISE_ORDER) {
      const { world, group } = EXERCISES[id];
      expect(world).toBe(logic.includes(id) ? 'paper' : 'device');
      expect(group).toBe(logic.includes(id) ? 'logic' : id === 'memory' ? 'memory' : 'reaction');
    }
  });
});

describe('registry', () => {
  it('module titles: the right column of the table «Упражнения» (§7.13), the titles of the catalogue (§8.3)', () => {
    expect(moduleTitles).toEqual({
      pzmr: 'Простая реакция',
      szmr: 'Реакция с выбором',
      gonogo: 'Нажать или удержаться',
      rdo: 'Поймай момент',
      gorbov: 'Красно-чёрная таблица',
      schulte: 'Поиск чисел',
      stroop: 'Цвет и слово',
      taskswitch: 'Смена правил',
      pomeh: 'Реакция при помехах',
      memory: 'Память',
      numseries: 'Числовые ряды',
    });
    for (const m of MODULE_IDS) expect(moduleTitles[m], m).toBe(EXERCISES[m].title);
  });

  it('lNorm re-exports L_NORM (R1)', () => {
    expect(lNorm).toBe(L_NORM);
    expect(lNorm).toEqual({ pzmr: 8, szmr: 8, gonogo: 8, rdo: 10, gorbov: 12, schulte: 6, stroop: 12, taskswitch: 8, pomeh: 8, memory: 21, numseries: 0 });
  });

  it('MODULE_IDS lists every module once and every module has a title and L_norm', () => {
    expect(new Set(MODULE_IDS).size).toBe(MODULE_IDS.length);
    expect(MODULE_IDS.at(-1)).toBe('numseries');
    const sorted = [...MODULE_IDS].sort();
    expect(Object.keys(moduleTitles).sort()).toEqual(sorted);
    expect(Object.keys(L_NORM).sort()).toEqual(sorted);
    for (const m of MODULE_IDS) expect(moduleTitles[m].length).toBeGreaterThan(0);
  });

  it('memory sits before numseries in the catalogue and is not a reaction module (W2-R7)', () => {
    expect(MODULE_IDS.slice(-2)).toEqual(['memory', 'numseries']);
    expect(isReactionModule('memory')).toBe(false);
  });

  it('REACTION_MODULE_IDS are the reaction modules of the catalogue, and isReactionModule tells them apart', () => {
    expect(Object.keys(reactionModules).sort()).toEqual([...REACTION_MODULE_IDS].sort());
    expect(new Set(REACTION_MODULE_IDS).size).toBe(REACTION_MODULE_IDS.length);
    for (const m of MODULE_IDS) {
      expect(isReactionModule(m)).toBe((REACTION_MODULE_IDS as readonly string[]).includes(m));
    }
    expect(MODULE_IDS.filter(isReactionModule)).toEqual(['pzmr', 'szmr', 'gonogo', 'rdo', 'stroop', 'taskswitch', 'pomeh']);
  });

  it.each(REACTION_MODULE_IDS)('%s: id, title, lNorm and block size are wired', (id) => {
    const m = reactionModules[id];
    expect(m.id).toBe(id);
    expect(m.title).toBe(moduleTitles[id]);
    expect(m.lNorm).toBe(L_NORM[id]);
    expect(m.blockSize).toBe({ pzmr: 15, szmr: 20, gonogo: 20, rdo: 20, stroop: 20, taskswitch: 20, pomeh: 20 }[id]);
  });

  it.each(REACTION_MODULE_IDS)('%s: works through the erased interface', (id) => {
    const m = reactionModules[id];
    const p = m.params(10);
    expect(m.generateBlock(p, createRng(1), 'keyboard')).toHaveLength(m.blockSize);
    expect(m.instruction('keyboard', p).length).toBeGreaterThan(0);
    expect(m.describeParams(p).length).toBeGreaterThan(0);
  });

  it('keyCount: СЗМР nKeys, Струп nColors, переключение two keys, помехоустойчивость 1 or 2, the other W1 modules one key', () => {
    for (const id of ['pzmr', 'gonogo', 'rdo'] as const) {
      const m = reactionModules[id];
      expect(m.keyCount(m.params(0))).toBe(1);
      expect(m.keyCount(m.params(40))).toBe(1);
    }
    expect(reactionModules.szmr.keyCount(szmr.params(8))).toBe(2);
    expect(reactionModules.szmr.keyCount(szmr.params(32))).toBe(6);
    expect(reactionModules.stroop.keyCount(reactionModules.stroop.params(16))).toBe(4);
    expect(reactionModules.taskswitch.keyCount(reactionModules.taskswitch.params(20))).toBe(2);
    expect(reactionModules.pomeh.keyCount(reactionModules.pomeh.params(0))).toBe(1);
    expect(reactionModules.pomeh.keyCount(reactionModules.pomeh.params(20))).toBe(2);
  });
});
