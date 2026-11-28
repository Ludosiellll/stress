import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { onProfile, planFreeSet, type SessionPlan } from '../../engine/planner';
import type { TaskItem } from '../../modules/tasks/types';
import type { DiscardOutcome } from '../../session/controller';
import type { Step, StepOf } from '../../session/steps';
import { nextTask, settleUntil } from '../../testing/domFakes';
import { createFakePlatform, type FakePlatform } from '../../testing/fakePlatform';
import { pressEscape } from '../phone/escape';
import { usePhoneShell } from '../phone/usePhoneShell';
import { renderWithApp } from '../testUtils';
import Session, { type SessionDriver } from './Session';

/**
 * A set on the phone through the real Tauri host (phone spec §3.2; A1's finding): the window command of fullscreen is
 * desktop-only, so on the phone the host never sends it — and a set that starts and ends writes no warning row.
 */

const windowSetFullscreen = vi.fn(() => Promise.reject(new Error('command set_fullscreen not found')));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0.4.0'), onBackButtonPress: vi.fn(), exit: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: () => Promise.resolve(null) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setFullscreen: windowSetFullscreen }) }));
vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: vi.fn() } }));

const { createTauriPlatform } = await import('../../platform/tauri');

afterEach(() => {
  cleanup();
});

async function playToThePauseAndLeave(profile: 'mobile' | 'desktop'): Promise<MemoryRepository> {
  const repo = new MemoryRepository();
  const onExit = vi.fn();
  renderWithApp(<Session plan={onProfile(planFreeSet('mental', 1), profile)} onExit={onExit} onHome={vi.fn()} />, createTauriPlatform(profile), repo);
  await settleUntil(() => document.querySelector('.session [data-screen="instruction"]') !== null, 'the rule');
  await settleUntil(() => {
    if (document.querySelector('.session [data-screen="pause"]') === null) fireEvent.keyDown(window, { key: 'Escape' });
    return document.querySelector('.session [data-screen="pause"]') !== null;
  }, 'the pause');
  fireEvent.click(screen.getByRole('button', { name: 'Завершить сессию' }));
  await settleUntil(() => onExit.mock.calls.length > 0, 'left');
  return repo;
}

describe('fullscreen on the phone (A1 finding 6)', () => {
  it('a set started and left on the phone: the window command is never sent, no warning row in the log', async () => {
    const repo = await playToThePauseAndLeave('mobile');
    expect(windowSetFullscreen).not.toHaveBeenCalled();
    expect((await repo.listLog(50)).filter((r) => r.message.startsWith('Полноэкранный режим'))).toEqual([]);
  });

  it('the laptop app still asks the window for fullscreen (here it fails, as the command does on Android, and says so)', async () => {
    const repo = await playToThePauseAndLeave('desktop');
    expect(windowSetFullscreen).toHaveBeenCalledWith(true);
    await settleUntil(() => true, 'the log');
    expect((await repo.listLog(50)).some((r) => r.message.startsWith('Полноэкранный режим'))).toBe(true);
  });
});

// ---------- the app hidden in a set, through the real Session (phone spec §5, ruling M-R21) ----------

const TASK: TaskItem = {
  id: 't_towards:1',
  exercise: 'problems',
  pattern: 't_towards',
  seed: 1,
  targetD: 1100,
  difficulty: 1100,
  prompt: { kind: 'text', text: 'Между городами 480 км. Скорости поездов 64 и 56 км/ч. Через сколько часов они встретятся?', lines: [] },
  answer: { kind: 'number', value: { n: 4, d: 1 }, forms: ['integer', 'decimal', 'fraction', 'mixed'], reduced: false, display: 'integer', places: null, unitLabel: 'ч' },
  solution: ['Скорости складываем: 64 + 56 = 120 км/ч.', 'Делим расстояние на общую скорость: 480 : 120 = 4.', 'Ответ: 4 ч.'],
  column: null,
  baseLimitMs: 90_000,
  params: {},
};

/** A set of «Задачи» at its task 4 of 8, two tasks left in this block. */
const SET: StepOf<'task_set'> = {
  kind: 'task_set',
  exercise: 'problems',
  items: [
    { task: TASK, timeLimitMs: 90_000, review: null },
    { task: { ...TASK, id: 't_towards:2', seed: 2 }, timeLimitMs: 90_000, review: null },
  ],
  from: 4,
  of: 8,
};
const SET_PLAN: SessionPlan = onProfile(planFreeSet('problems', 3), 'mobile');

type FakeDriver = { step: Step; escAllowed: boolean } & { [K in Exclude<keyof SessionDriver, 'step' | 'escAllowed'>]: Mock<SessionDriver[K]> };

function fakeDriver(first: Step): FakeDriver {
  const saved: DiscardOutcome = { kind: 'set_saved', solved: 1, left: 1 };
  return {
    step: first,
    escAllowed: true,
    ackInstruction: vi.fn(),
    submitReaction: vi.fn(() => Promise.resolve()),
    submitTable: vi.fn(() => Promise.resolve()),
    submitNumSeries: vi.fn(() => Promise.resolve()),
    submitMemory: vi.fn(() => Promise.resolve()),
    submitTaskSet: vi.fn(() => Promise.resolve()),
    discardBlock: vi.fn(() => Promise.resolve(saved)),
    continueAfterResult: vi.fn(() => Promise.resolve()),
    continueAfterRest: vi.fn(() => Promise.resolve()),
    answerFatigue: vi.fn(() => Promise.resolve()),
    retrySave: vi.fn(() => Promise.resolve()),
    retryHistory: vi.fn(() => Promise.resolve()),
    abandonPending: vi.fn(() => Promise.resolve()),
    ackNotice: vi.fn(),
    ackLesson: vi.fn(),
    flagItem: vi.fn(() => Promise.resolve()),
    submitMock: vi.fn(() => Promise.resolve()),
    continueAfterMockResult: vi.fn(() => Promise.resolve()),
  };
}

/** The phone's shell beside the session, as App mounts it: Back in a training is the laptop's Escape. */
function Shell() {
  usePhoneShell({ enabled: true, onBack: pressEscape });
  return null;
}

function setVisibility(state: 'hidden' | 'visible'): void {
  act(() => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    Object.defineProperty(document, 'hidden', { value: state === 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

let escapes = 0;
const countEscape = (e: KeyboardEvent): void => {
  if (e.key === 'Escape') escapes += 1;
};

/** The set on screen with the shell, its first task listening; every set-screen heading ever shown is recorded. */
async function renderSet(): Promise<{ c: FakeDriver; platform: FakePlatform; headings: Set<string>; stop: () => void }> {
  const c = fakeDriver(SET);
  const platform = createFakePlatform({ profile: 'mobile' });
  const repo = new MemoryRepository();
  renderWithApp(
    <>
      <Session plan={SET_PLAN} onExit={vi.fn()} onHome={vi.fn()} startSession={(): Promise<SessionDriver> => Promise.resolve(c)} />
      <Shell />
    </>,
    platform,
    repo,
  );
  await settleUntil(() => document.querySelector('.session [data-screen="taskset"][data-phase="task"]') !== null, 'the first task');
  const headings = new Set<string>();
  const observer = new MutationObserver(() => {
    const h = document.querySelector('.session [data-screen="taskset"][data-phase="task"] h2');
    if (h !== null) headings.add(h.textContent);
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  escapes = 0;
  window.addEventListener('keydown', countEscape);
  return {
    c,
    platform,
    headings,
    stop: () => {
      observer.disconnect();
      window.removeEventListener('keydown', countEscape);
    },
  };
}

/** Types `value` and sends it with Enter, as the answer field takes it. */
async function answer(value: string): Promise<void> {
  await act(async () => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Ответ' }), { target: { value } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Ответ' }), { key: 'Enter', code: 'Enter' });
    await Promise.resolve();
  });
}

/** Lets `ms` of real time pass (the 600 ms after «Верно» run on real timers here). */
async function wait(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe('the app hidden in a set on the phone (spec §5, M-R21)', () => {
  afterEach(() => {
    setVisibility('visible');
  });

  it('hidden in the 600 ms after «Верно»: one Escape, the answer given reaches the session, the next task never starts, the pause', async () => {
    const { c, headings, stop } = await renderSet();
    await answer('4');
    const root = document.querySelector('.session [data-screen="taskset"]');
    expect(root?.getAttribute('data-phase')).toBe('feedback');
    expect(root?.hasAttribute('data-auto')).toBe(true);
    setVisibility('hidden');
    await settleUntil(() => document.querySelector('.session [data-screen="pause"]') !== null, 'the pause');
    await wait(700);
    stop();
    expect(escapes).toBe(1);
    expect(c.discardBlock).toHaveBeenCalledTimes(1);
    const [reason, share, answered] = c.discardBlock.mock.calls[0] ?? [];
    expect([reason, share]).toEqual(['user', 0.5]);
    expect((answered ?? []).map((a) => [a.itemId, a.given])).toEqual([['t_towards:1', '4']]);
    expect(c.submitTaskSet).not.toHaveBeenCalled();
    expect([...headings].some((h) => h.includes('задание 5 из 8'))).toBe(false);
    expect(screen.getByText('Решённые задания сохранены. Дальше — новые.')).toBeTruthy();
  });

  it('hidden on the feedback of a wrong answer: nothing — the solution stays on screen, waiting for «Дальше»', async () => {
    const { c, stop } = await renderSet();
    await answer('5');
    const root = document.querySelector('.session [data-screen="taskset"]');
    expect(root?.getAttribute('data-phase')).toBe('feedback');
    expect(root?.hasAttribute('data-auto')).toBe(false);
    setVisibility('hidden');
    await wait(700);
    setVisibility('visible');
    await nextTask();
    stop();
    expect(escapes).toBe(0);
    expect(c.discardBlock).not.toHaveBeenCalled();
    expect(document.querySelector('.session [data-screen="taskset"]')?.getAttribute('data-phase')).toBe('feedback');
  });

  it('hidden with a task on screen: one Escape, the task dropped without an answer, the pause (as before)', async () => {
    const { c, stop } = await renderSet();
    setVisibility('hidden');
    await settleUntil(() => document.querySelector('.session [data-screen="pause"]') !== null, 'the pause');
    stop();
    expect(escapes).toBe(1);
    expect(c.discardBlock.mock.calls[0]?.slice(0, 3)).toEqual(['user', 0, []]);
  });

  it('Back and hiding at the same moment: one Escape, one discard, one pause', async () => {
    const { c, platform, stop } = await renderSet();
    act(() => {
      platform.back();
    });
    setVisibility('hidden');
    await settleUntil(() => document.querySelector('.session [data-screen="pause"]') !== null, 'the pause');
    stop();
    expect(escapes).toBe(1);
    expect(c.discardBlock).toHaveBeenCalledTimes(1);
  });
});
