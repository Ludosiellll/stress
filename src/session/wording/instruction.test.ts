import { describe, expect, it } from 'vitest';
import {
  BOOSTED_BADGE,
  SOUND_BADGE,
  WARMUP_BADGE,
  aliasLine,
  colourMeaning,
  dayKeysBadge,
  featureMeaning,
  keycapLabel,
  longSeriesBadge,
  partLabel,
  partsLine,
  shownRule,
  tasksLine,
} from './instruction';

describe('shownRule (spec §8.4: one replacement when shown)', () => {
  it('«В блоке будут звуковые помехи…» becomes «Будут звуковые помехи — надень наушники.»', () => {
    expect(shownRule('На красный круг нажимай Пробел. В блоке будут звуковые помехи, надень наушники.')).toBe(
      'На красный круг нажимай Пробел. Будут звуковые помехи — надень наушники.',
    );
  });

  it('«В части блока будут звуковые помехи…» (Реакция при помехах) becomes «Иногда будут звуковые помехи — надень наушники.»', () => {
    expect(shownRule('Красный круг в центре — F, зелёный круг — J. В части блока будут звуковые помехи, надень наушники.')).toBe(
      'Красный круг в центре — F, зелёный круг — J. Иногда будут звуковые помехи — надень наушники.',
    );
  });

  it('a text without them stays as it is', () => {
    expect(shownRule('Метка бежит по кругу.')).toBe('Метка бежит по кругу.');
  });
});

describe('partsLine (spec §6.4)', () => {
  it('«{n} {частей}, около {M} {минут}» with a time budget', () => {
    expect(partsLine(7, 5)).toBe('7 частей, около 5 минут');
    expect(partsLine(1, 1)).toBe('1 часть, около 1 минуты');
    expect(partsLine(2, 2)).toBe('2 части, около 2 минут');
    expect(partsLine(12, 21)).toBe('12 частей, около 21 минуты');
  });

  it('M is rounded to a whole number and is at least 1', () => {
    expect(partsLine(1, 0.3)).toBe('1 часть, около 1 минуты');
    expect(partsLine(3, 2.6)).toBe('3 части, около 3 минут');
  });

  it('without a budget: «{runs} {части}», and no line for one part', () => {
    expect(partsLine(3, null)).toBe('3 части');
    expect(partsLine(5, null)).toBe('5 частей');
    expect(partsLine(1, null)).toBeNull();
  });

  it('no number of parts: no line', () => {
    expect(partsLine(null, 5)).toBeNull();
    expect(partsLine(null, null)).toBeNull();
  });
});

describe('the other lines of the instruction screen', () => {
  it('partLabel: «Часть 3 из 5»', () => {
    expect(partLabel(3, 5)).toBe('Часть 3 из 5');
  });

  it('aliasLine: «На отборе это называют: …»', () => {
    expect(aliasLine('таблицы Шульте')).toBe('На отборе это называют: таблицы Шульте.');
  });

  it('badges: the texts of the table in §8.4', () => {
    expect(longSeriesBadge(40)).toBe('Длинная серия: 40 сигналов подряд, как на отборе. Первые 5 — пробные.');
    expect(longSeriesBadge(21)).toBe('Длинная серия: 21 сигнал подряд, как на отборе. Первые 5 — пробные.');
    expect(longSeriesBadge(3)).toBe('Длинная серия: 3 сигнала подряд, как на отборе. Первые 5 — пробные.');
    expect(BOOSTED_BADGE).toBe('Усиленное');
    expect(SOUND_BADGE).toBe('Со звуком — надень наушники');
    expect(dayKeysBadge('keyboard')).toBe('Сегодня кнопки: клавиатура');
    expect(dayKeysBadge('mouse')).toBe('Сегодня кнопки: мышь');
    expect(dayKeysBadge('pult')).toBe('Сегодня кнопки: стрелки и цифры');
    expect(WARMUP_BADGE).toBe('Разминка');
  });

  it('keycap labels: the mouse buttons in words, other keys as keyLabel', () => {
    expect(['MouseLeft', 'MouseRight', 'KeyF', 'Space', 'ArrowDown', 'Digit3'].map(keycapLabel)).toEqual(['левая кнопка', 'правая кнопка', 'F', 'Пробел', '↓', '3']);
  });

  it('key meanings: colours on circles, colours alone, features of the rules', () => {
    expect(colourMeaning(['красный'], true)).toBe('красный круг');
    expect(colourMeaning(['красный', 'жёлтый'], true)).toBe('красный и жёлтый круги');
    expect(colourMeaning(['красный'], false)).toBe('красный');
    expect(colourMeaning(['красный', 'жёлтый'], false)).toBe('красный и жёлтый');
    expect(featureMeaning(['красная', 'круг'])).toBe('красная · круг');
    expect(featureMeaning(['синяя', 'квадрат', 'маленькая'])).toBe('синяя · квадрат · маленькая');
  });
});

describe('tasksLine (spec §8.4: the number of tasks of a set)', () => {
  it('«{N} {заданий}»', () => {
    expect([1, 2, 5, 12, 21, 22].map(tasksLine)).toEqual(['1 задание', '2 задания', '5 заданий', '12 заданий', '21 задание', '22 задания']);
  });
});
