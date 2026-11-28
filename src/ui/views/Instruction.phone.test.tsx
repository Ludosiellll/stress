import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { LogicExerciseId } from '../../engine/types';
import { instructionView, type InstructionView } from '../../session/instructionView';
import { ProfileContext } from '../profile';
import Instruction from './Instruction';

/**
 * The rule of a set on the phone (phone spec §4.6, §4.12; mockup a-rule): the rule line by line, then — instead of the
 * keys of a keyboard and «Esc — пауза» — the keys of the keypad the rule speaks of, «„Пропустить“ засчитывается как
 * ошибка.», the name on the selection, «Начать».
 */

const setRule = (exercise: LogicExerciseId, size = 10): InstructionView =>
  instructionView({ kind: 'taskset', exercise, size }, 'keyboard', { dayLayout: null, part: null, parts: 1, minutes: null });

function showPhone(view: InstructionView, onStart = vi.fn()) {
  render(
    <ProfileContext.Provider value="mobile">
      <Instruction view={view} onStart={onStart} />
    </ProfileContext.Provider>,
  );
  return onStart;
}

describe('the rule of a set on the phone (phone spec §4.6)', () => {
  it('«Проценты и дроби»: the title with the number of tasks, the lines of the rule, the comma, the slash and the space, the skip, «Начать»', () => {
    showPhone(setRule('percent'));
    const root = document.querySelector('[data-screen="instruction"]');
    expect(root?.getAttribute('data-exercise')).toBe('percent');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Проценты и дроби · 10 заданий');
    expect([...document.querySelectorAll('.rule-lines li')].map((li) => li.textContent)).toEqual([
      'Реши задание и введи число.',
      'Дробь пиши через косую черту: 2/5. Смешанное число — через пробел: 1 3/4.',
      'Если ответ не делится нацело, пиши дробью: 33 1/3.',
    ]);
    expect(document.querySelector('.rule-lines')?.getAttribute('data-lint')).toBe('off');
    expect([...document.querySelectorAll('.rule-keys li')].map((li) => li.textContent.replaceAll('\u00a0', ' '))).toEqual([',запятая: 2,5', '/дробь: 2/5', 'пробелсмешанное число: 1 3/4']);
    expect(screen.getByText('„Пропустить“ засчитывается как ошибка.')).toBeTruthy();
    expect(document.querySelector('.dev-alias')?.textContent).toMatch(/^На отборе это называют: /u);
    expect(screen.getByRole('button', { name: 'Начать (Enter)' }).textContent).toBe('Начать');
  });

  it('no keycaps of a keyboard, no «Esc — пауза», no key badge', () => {
    showPhone(setRule('percent'));
    expect(document.querySelector('.keycaps')).toBeNull();
    expect(document.querySelector('.dev-esc')).toBeNull();
    expect(document.querySelectorAll('kbd')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/Enter|Пробел|Esc/u);
  });

  it('«Устный счёт»: only the comma; «Слова» and «Внимание к деталям»: no key at all; the skip line for every set', () => {
    showPhone(setRule('mental', 20));
    expect([...document.querySelectorAll('.rule-keys li')].map((li) => li.textContent)).toEqual([',запятая: 2,5']);
    document.body.innerHTML = '';
    for (const exercise of ['words', 'details'] as const) {
      showPhone(setRule(exercise));
      expect(document.querySelector('.rule-keys')).toBeNull();
      expect(screen.getByText('„Пропустить“ засчитывается как ошибка.')).toBeTruthy();
      document.body.innerHTML = '';
    }
  });

  it('«Счёт на бумаге»: its rule speaks of fractions and mixed numbers (U-R52), so it shows the slash and the space too', () => {
    showPhone(setRule('written', 6));
    expect([...document.querySelectorAll('.rule-lines li')].some((li) => /косую черту/u.test(li.textContent))).toBe(true);
    expect([...document.querySelectorAll('.rule-keys li')].map((li) => li.textContent.replaceAll('\u00a0', ' '))).toEqual([',запятая: 2,5', '/дробь: 2/5', 'пробелсмешанное число: 1 3/4']);
  });

  it('«Начать» and Enter start the set', () => {
    const onStart = showPhone(setRule('problems'));
    fireEvent.click(screen.getByRole('button', { name: 'Начать (Enter)' }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('without a provider: the laptop’s rule with its keycaps and «Esc — пауза»', () => {
    render(<Instruction view={setRule('percent')} onStart={vi.fn()} />);
    expect(document.querySelector('.keycaps')).not.toBeNull();
    expect(document.querySelector('.dev-esc')?.textContent).toContain('Esc');
    expect(document.querySelector('.rule-keys')).toBeNull();
    expect(screen.queryByText('„Пропустить“ засчитывается как ошибка.')).toBeNull();
  });
});
