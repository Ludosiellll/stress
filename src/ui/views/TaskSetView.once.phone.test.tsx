import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Profile } from '../../engine/types';
import type { AnswerSpec, TaskItem } from '../../modules/tasks/types';
import type { StepOf, TaskAnswer } from '../../session/steps';
import { ProfileContext } from '../profile';
import TaskSetView from './TaskSetView';

/**
 * One answer per task, on the laptop and on the phone (review A3 m9): the time running out and a skip (Space on the
 * laptop, «Пропустить» on the phone) in the same moment, before the screen shows the feedback, store one answer — a
 * second one for the same task would make the set unsavable at its end (scoreSet checks the answers one to one).
 */

const SPEC: AnswerSpec = { kind: 'number', value: { n: 4, d: 1 }, forms: ['integer'], reduced: false, display: 'integer', places: null, unitLabel: null };

const task = (seed: number): TaskItem => ({
  id: `t_towards:${String(seed)}`,
  exercise: 'problems',
  pattern: 't_towards',
  seed,
  targetD: 1100,
  difficulty: 1100,
  prompt: { kind: 'text', text: 'Сколько часов?', lines: [] },
  answer: SPEC,
  solution: ['Шаг.', 'Ответ: 4.'],
  column: null,
  baseLimitMs: 10_000,
  params: {},
});

const STEP: StepOf<'task_set'> = {
  kind: 'task_set',
  exercise: 'problems',
  items: [task(1), task(2)].map((t) => ({ task: t, timeLimitMs: 10_000, review: null })),
  from: 1,
  of: 2,
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function show(profile: Profile | null): ReturnType<typeof vi.fn> {
  const onProgress = vi.fn();
  const set = <TaskSetView step={STEP} exposeAnswer={false} busy={false} onProgress={onProgress} onSubmit={vi.fn()} />;
  render(profile === null ? set : <ProfileContext.Provider value={profile}>{set}</ProfileContext.Provider>);
  // The window listens to keys a moment after the screen came up (useKeyDown).
  act(() => {
    vi.advanceTimersByTime(1);
  });
  return onProgress;
}

const last = (fn: ReturnType<typeof vi.fn>): TaskAnswer[] => (fn.mock.calls.at(-1)?.[1] ?? []) as TaskAnswer[];

describe('one answer per task (review A3 m9)', () => {
  it('the laptop: the time out and Space in the same moment store one answer, the timeout', () => {
    const onProgress = show(null);
    act(() => {
      vi.advanceTimersByTime(9_999);
      // The timer fires and Space comes before the screen shows the feedback.
      vi.advanceTimersByTime(1);
      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(last(onProgress)).toEqual([expect.objectContaining({ itemId: 't_towards:1', reason: 'timeout' })]);
  });

  it('the phone: the time out and a tap on «Пропустить» in the same moment store one answer, the timeout', () => {
    const onProgress = show('mobile');
    const skip = document.querySelector('[data-action="skip"]') as HTMLButtonElement;
    act(() => {
      vi.advanceTimersByTime(10_000);
      fireEvent.click(skip);
    });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(last(onProgress)).toEqual([expect.objectContaining({ itemId: 't_towards:1', reason: 'timeout' })]);
  });

  it('the next task takes its own answer as before', () => {
    const onProgress = show('mobile');
    act(() => {
      fireEvent.click(document.querySelector('[data-action="skip"]') as HTMLButtonElement);
    });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    act(() => {
      fireEvent.click(document.querySelector('[data-action="primary"]') as HTMLButtonElement);
    });
    act(() => {
      fireEvent.click(document.querySelector('[data-action="skip"]') as HTMLButtonElement);
    });
    expect(last(onProgress).map((a) => a.itemId)).toEqual(['t_towards:1', 't_towards:2']);
  });
});
