import { describe, expect, it } from 'vitest';
import { REACTION_MODULE_IDS } from '../engine/types';
import {
  DIAGNOSTIC_RESTART_NOTICE,
  discardText,
  ERROR_KINDS,
  MEMORY_SPAN_INSTRUCTION,
  OVERLOAD_SOUND_PREFIX,
  overloadBandPrefix,
  plural,
  rdoSpeedNote,
  RESTART_USED_HINT,
  SERIES_INSTRUCTION_TRAINING,
  SERIES_LETTER_HINT,
  seriesDiagnosticInstruction,
} from './steps';

describe('ERROR_KINDS (F1)', () => {
  it('error kinds in line order: wrong keys or no-go presses first, false starts last; every reaction module has false starts', () => {
    expect(ERROR_KINDS).toEqual({
      pzmr: ['false_start'],
      szmr: ['wrong', 'false_start'],
      gonogo: ['commission', 'false_start'],
      rdo: ['false_start'],
      stroop: ['wrong', 'false_start'],
      taskswitch: ['wrong', 'false_start'],
      pomeh: ['wrong', 'false_start'],
    });
    expect(Object.keys(ERROR_KINDS).sort()).toEqual([...REACTION_MODULE_IDS].sort());
  });
});

describe('the overload band (F3)', () => {
  it('overloadBandPrefix: the sound, the next band\'s load and a level that does not move (Р16)', () => {
    expect(overloadBandPrefix('4 цвета на 4 клавиши')).toBe(
      'Блок с перегрузкой, со звуковыми помехами. Надень наушники. Перегрузка: нагрузка следующей полосы — 4 цвета на 4 клавиши. Уровень не меняется. ',
    );
    // It never claims a level 3 above: that is РДО's prefix.
    expect(overloadBandPrefix('красный круг')).not.toContain('на 3 выше');
    expect(OVERLOAD_SOUND_PREFIX).toContain('на 3 выше');
  });
});

describe('rdoSpeedNote (T-R61)', () => {
  it('the speed a training or free РДО block plays, for its instruction', () => {
    expect([1500, 2000, 3000, 4000].map(rdoSpeedNote)).toEqual([
      'Скорость: оборот за 1,5 с.',
      'Скорость: оборот за 2 с.',
      'Скорость: оборот за 3 с.',
      'Скорость: оборот за 4 с.',
    ]);
  });
});

describe('the span instruction', () => {
  it('the span instruction', () => {
    expect(MEMORY_SPAN_INSTRUCTION).toBe(
      'Запомни цифры по порядку. Потом набери их и нажми Enter. Сначала ряд из 3 цифр, после каждых двух проб он удлиняется ' +
        'на одну цифру. Проверка закончится, когда оба ряда одной длины будут набраны с ошибкой.',
    );
  });
});

describe('Russian plurals and the series diagnostic instruction', () => {
  it('plural forms', () => {
    const f = (n: number): string => plural(n, 'задача', 'задачи', 'задач');
    expect([1, 2, 4, 5, 11, 12, 14, 20, 21, 22, 25, 101, 111, 112, 122].map(f)).toEqual([
      'задача',
      'задачи',
      'задачи',
      'задач',
      'задач',
      'задач',
      'задач',
      'задач',
      'задача',
      'задачи',
      'задач',
      'задача',
      'задач',
      'задач',
      'задачи',
    ]);
  });

  const SKIP = ' Пробел — пропустить задачу (засчитается как неверная).';

  it('both instructions name the skip key; a letter item has its hint (Справочник F12)', () => {
    expect(SERIES_INSTRUCTION_TRAINING).toBe(
      'Найди закономерность и введи следующее число. На задачу до 30 секунд, на трудных уровнях меньше: остаток времени показывает полоса.' +
        SKIP,
    );
    expect(seriesDiagnosticInstruction(20, 600_000).endsWith(SKIP)).toBe(true);
    expect(SERIES_LETTER_HINT).toBe('Ответ — буква. Алфавит без Ё. Раскладку переключать не нужно.');
  });

  it('built from the item count and the total limit', () => {
    expect(seriesDiagnosticInstruction(20, 600_000)).toBe('20 задач, общее время — 10 минут. Найди закономерность и введи следующее число.' + SKIP);
    expect(seriesDiagnosticInstruction(3, 12_000)).toBe('3 задачи, общее время — 12 секунд. Найди закономерность и введи следующее число.' + SKIP);
    expect(seriesDiagnosticInstruction(21, 60_000)).toBe('21 задача, общее время — 1 минута. Найди закономерность и введи следующее число.' + SKIP);
    expect(seriesDiagnosticInstruction(2, 122_000)).toBe('2 задачи, общее время — 122 секунды. Найди закономерность и введи следующее число.' + SKIP);
    expect(seriesDiagnosticInstruction(5, 180_000)).toBe('5 задач, общее время — 3 минуты. Найди закономерность и введи следующее число.' + SKIP);
    expect(seriesDiagnosticInstruction(1, 1000)).toBe('1 задача, общее время — 1 секунда. Найди закономерность и введи следующее число.' + SKIP);
    expect(seriesDiagnosticInstruction(4, null)).toBe('4 задачи. Найди закономерность и введи следующее число.' + SKIP);
  });
});

describe('discardText (F11)', () => {
  const counted = { kind: 'counted', progress: 0.45, lBefore: 12.5, lAfter: 10.5, levelMoves: true, series: false } as const;

  it('the pause line of an Esc block: counted with the level, without it, number series; restarted', () => {
    expect(discardText(counted)).toBe('Блок прерван на 45 % — засчитан как 0, уровень 12,5 → 10,5.');
    expect(discardText({ ...counted, levelMoves: false })).toBe('Блок прерван на 45 % — засчитан как 0, уровень не меняется.');
    expect(discardText({ ...counted, levelMoves: false, series: true })).toBe(
      'Блок прерван на 45 % — отвеченные задачи засчитаны, остальные — как пропущенные.',
    );
    expect(discardText({ kind: 'restarted' })).toBe('Блок прерван в начале — не засчитан.');
  });

  it('levels with one decimal; the share rounded up, so a counted block never reads 30 % or less', () => {
    expect(discardText({ ...counted, progress: 0.31, lBefore: 5, lAfter: 3 })).toBe('Блок прерван на 31 % — засчитан как 0, уровень 5,0 → 3,0.');
    expect(discardText({ ...counted, progress: 7 / 23, lBefore: 1, lAfter: 0 })).toBe('Блок прерван на 31 % — засчитан как 0, уровень 1,0 → 0,0.');
    expect(discardText({ ...counted, progress: 0.4, levelMoves: false })).toBe('Блок прерван на 40 % — засчитан как 0, уровень не меняется.');
    expect(discardText({ ...counted, progress: 1, levelMoves: false })).toBe('Блок прерван на 100 % — засчитан как 0, уровень не меняется.');
  });

  it('the diagnostic notice and the hint after its one restart', () => {
    expect(DIAGNOSTIC_RESTART_NOTICE).toBe('Блок перезапущен. В диагностике это можно сделать один раз за задание.');
    expect(RESTART_USED_HINT).toBe('Перезапуск уже использован — доведи задание до конца.');
  });
});
