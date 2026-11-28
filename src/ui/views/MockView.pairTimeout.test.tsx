import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAnswer } from '../../modules/tasks/answer';
import type { TaskItem } from '../../modules/tasks/types';
import type { MockAnswer, StepOf } from '../../session/steps';
import { ProfileContext } from '../profile';
import type { Profile } from '../../engine/types';
import MockView from './MockView';
import { NEXT_GUARD_MS } from './TaskSetView';

/**
 * The end of the test with a «выбери две» answer half changed (review of the test screens, the one shared fix of task A4):
 * a pair stored by «Ответить» (Enter) and then changed to a single mark when the time runs out, or «Закончить» is pressed,
 * stays the stored pair — an incomplete pair never replaces a complete answer. A complete new pair not yet recorded is
 * still taken, as any answer typed and not entered. The same on both devices.
 */

const CHOICE: TaskItem = {
  id: 'v_odd:2',
  exercise: 'words',
  pattern: 'v_odd',
  seed: 2,
  targetD: 1100,
  difficulty: 1100,
  prompt: { kind: 'choice', stem: 'Какое слово лишнее?', context: [], options: ['груша', 'огурец', 'абрикос', 'слива', 'персик'], order: [2, 0, 1, 4, 3] },
  answer: { kind: 'choice', key: 0, options: 5 },
  solution: ['Огурец — овощ.'],
  column: null,
  baseLimitMs: 20_000,
  params: {},
};
/** The places 2 and 5 of the shown order are the originals 1 and 3: the right pair. */
const PICK2: TaskItem = {
  ...CHOICE,
  id: 'pr_two:3',
  exercise: 'proverbs',
  pattern: 'pr_two',
  seed: 3,
  prompt: { kind: 'pick2', stem: 'Найди две фразы, которые говорят об одном и том же.', options: ['а', 'б', 'в', 'г', 'д'], order: [0, 1, 2, 4, 3] },
  answer: { kind: 'pick2', key: [1, 3] },
};

const LIMIT = 60_000;

function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function show(profile: Profile) {
  const onSubmit = vi.fn<(answers: MockAnswer[], usedMs: number) => void>();
  const step: StepOf<'mock_block'> = { kind: 'mock_block', items: [PICK2, CHOICE], limitMs: LIMIT };
  render(
    <ProfileContext.Provider value={profile}>
      <MockView step={step} exposeAnswer={false} busy={false} onSubmit={onSubmit} onAbort={vi.fn()} />
    </ProfileContext.Provider>,
  );
  pass(0);
  return onSubmit;
}

/** A tap on option `place` (1…5) of the task on screen. */
function tapOption(place: number): void {
  const li = document.querySelectorAll<HTMLElement>('.choices li')[place - 1];
  if (li === undefined) throw new Error(`no option ${String(place)}`);
  act(() => {
    fireEvent.click(li);
  });
}

/** «Ответить»: the button of the device (both carry data-action="primary"). */
function answer(): void {
  const b = document.querySelector<HTMLButtonElement>('[data-screen="mock"] [data-action="primary"]');
  if (b === null) throw new Error('no «Ответить»');
  act(() => {
    fireEvent.click(b);
  });
}

/** Back to task 1 without recording: ↑ of an outer keyboard (both devices have it). */
function backToFirst(): void {
  pass(0);
  act(() => {
    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' });
  });
}

const item = (): string => document.querySelector('[data-screen="mock"]')?.getAttribute('data-item') ?? '';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-28T10:00:00'));
});
afterEach(() => {
  vi.useRealTimers();
});

for (const profile of ['desktop', 'mobile'] satisfies Profile[]) {
  describe(`«выбери две» half changed at the end (${profile})`, () => {
    it('the time runs out with one of a stored pair unmarked: the stored pair is given', () => {
      const onSubmit = show(profile);
      tapOption(2);
      tapOption(5);
      answer();
      expect(item()).toBe('2');
      backToFirst();
      expect(item()).toBe('1');
      expect(document.querySelectorAll('.choices li[aria-checked="true"]')).toHaveLength(2);
      tapOption(5);
      expect(document.querySelectorAll('.choices li[aria-checked="true"]')).toHaveLength(1);
      pass(LIMIT);
      expect(onSubmit).toHaveBeenCalledTimes(1);
      const given = onSubmit.mock.calls[0]?.[0][0]?.given ?? null;
      expect(checkAnswer(PICK2.answer, given, 'mock').result).toBe('correct');
    });

    it('a new complete pair, not yet recorded, is taken at the end, as anything entered and not sent', () => {
      const onSubmit = show(profile);
      tapOption(2);
      tapOption(5);
      answer();
      backToFirst();
      tapOption(5);
      tapOption(1);
      pass(LIMIT);
      const given = onSubmit.mock.calls[0]?.[0][0]?.given ?? null;
      expect(given).not.toBeNull();
      expect(checkAnswer(PICK2.answer, given, 'mock').result).toBe('wrong');
    });

    it('a half pair with nothing recorded is still given at the end (it counts wrong), as before', () => {
      const onSubmit = show(profile);
      tapOption(2);
      pass(LIMIT);
      const given = onSubmit.mock.calls[0]?.[0][0]?.given ?? null;
      expect(given).not.toBeNull();
      expect(checkAnswer(PICK2.answer, given, 'mock').result).toBe('wrong');
    });

    it('«Ответить» on a pair emptied on purpose erases the recorded answer', () => {
      const onSubmit = show(profile);
      tapOption(2);
      tapOption(5);
      answer();
      backToFirst();
      tapOption(2);
      tapOption(5);
      expect(document.querySelectorAll('.choices li[aria-checked="true"]')).toHaveLength(0);
      // A tap, not the second tap of a double tap (the phone's guard after a task change).
      pass(NEXT_GUARD_MS);
      answer();
      pass(LIMIT);
      expect(onSubmit.mock.calls[0]?.[0][0]?.given).toBeNull();
    });
  });
}
