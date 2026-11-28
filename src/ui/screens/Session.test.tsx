import { act, cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { EMPTY_RESULTS, type DiagnosticResults } from '../../engine/diagnostic';
import { planMock, type PartId } from '../../engine/dayPlan';
import { planFree, planFreeSet, type SessionPlan } from '../../engine/planner';
import { CARD_AUDIO, CARD_LESSON } from '../../modules/memory/params';
import type { TimedSeriesItem } from '../../modules/numseries/generate';
import { NO_STRESSORS } from '../../modules/reaction/common';
import type { BlockTimeline, TrialSpec } from '../../engine/reaction/types';
import type { DiscardOutcome, SessionStartOptions } from '../../session/controller';
import type { TaskItem } from '../../modules/tasks/types';
import { DIAGNOSTIC_RESTART_NOTICE, UNRELIABLE_REPLAY_NOTICE, type LegacyCheckDone, type Step, type StepOf } from '../../session/steps';
import type { CardDoneView } from '../../session/wording/cardDone';
import { mockResult } from '../../session/mockResult';
import { NOT_SAVED_LINE, mockResultView, type MockResultView } from '../../session/wording/mock';
import { flagKey } from '../../session/taskSet';
import { mistakeView, type ResultCardView } from '../../session/wording/result';
import { frameStamps, manualFrames, mockCanvas, nextTask, settleUntil, stamped, type ManualFrames } from '../../testing/domFakes';
import { createAudioOut, type AudioOut } from '../../runtime/audio/audioOut';
import { FakeAudioContext } from '../../testing/fakeAudio';
import { createFakePlatform, type FakePlatform } from '../../testing/fakePlatform';
import { AppContext } from '../AppContext';
import { renderWithApp } from '../testUtils';
import Session, { type SessionDriver } from './Session';

const PLAN: SessionPlan = planFree('pzmr', 7);

const TRIAL: TrialSpec = {
  isiMs: 100,
  windowMs: 500,
  stimulus: { kind: 'shape', shape: 'circle', color: 'red' },
  expected: { kind: 'press', key: 'Space' },
};

const REACTION: StepOf<'reaction_block'> = {
  kind: 'reaction_block',
  module: 'pzmr',
  L: 0,
  specs: [TRIAL],
  keys: ['Space'],
  layout: 'keyboard',
  legend: null,
  layers: { ...NO_STRESSORS, seed: 1 },
};

const INSTRUCTION: StepOf<'instruction'> = {
  kind: 'instruction',
  view: {
    exercise: 'pzmr',
    title: 'Простая реакция',
    world: 'device',
    partLabel: null,
    partsLine: '9 частей, около 5 минут',
    rule: 'Как только появится красный круг, жми пробел.',
    keys: [{ key: 'Пробел', meaning: null }],
    keysNote: null,
    badges: [],
    alias: 'На отборе это называют: ПЗМР.',
  },
};

const REST: StepOf<'rest'> = { kind: 'rest', module: 'pzmr', part: 2, of: 9, line: 'Без ошибок.' };

const RESULT_VIEW: ResultCardView = {
  title: 'Простая реакция',
  world: 'device',
  verdict: 'usual',
  verdictText: 'Как обычно',
  keyLine: '280 мс · обычно 284 мс',
  tip: 'Ошибок нет, темп ровный.',
  difficulty: 'Дальше будет чуть сложнее.',
  flag: null,
  details: [{ label: 'Скорость', value: '280 мс' }],
  mistakes: [],
};

const RESULT: StepOf<'result'> = { kind: 'result', exercise: 'pzmr', view: RESULT_VIEW, last: false };

const CARD_DONE_VIEW: CardDoneView = {
  who: 'Реакция и внимание · 27 ноября',
  title: 'Готово · 15 минут',
  world: 'device',
  rows: [
    { name: 'Разминка', verdict: 'Как обычно' },
    { name: 'Простая реакция', verdict: 'Как обычно' },
  ],
  tip: 'Хорошая тренировка.',
  otherCardLine: null,
};

/** The end of a card of the day; of a diagnostic (its 0.3.0 table); of a free session (nothing). */
const CARD_DONE: StepOf<'done'> = { kind: 'done', sessionId: 's', view: { kind: 'card', view: CARD_DONE_VIEW } };
const checkDone = (legacy: Partial<LegacyCheckDone> = {}): StepOf<'done'> => ({
  kind: 'done',
  sessionId: 's',
  view: { kind: 'check', legacy: { diagnostic: EMPTY_RESULTS, seriesTotal: null, indexDeferred: false, comparison: null, layout: 'keyboard', ...legacy } },
});
const NONE_DONE: StepOf<'done'> = { kind: 'done', sessionId: 's', view: { kind: 'none' } };

const TABLE: StepOf<'table_block'> = {
  kind: 'table_block',
  module: 'schulte',
  L: 0,
  task: 'schulte',
  cells: [1, 2, 3, 4].map((value) => ({ value, color: 'black' as const })),
  params: { timeLimitMs: 60_000, reshuffleEvery: null, size: 2 },
  seed: 1,
};

const MEMORY: StepOf<'memory_block'> = {
  kind: 'memory_block',
  L: 0,
  mode: 'digits',
  params: { length: 2, itemMs: 100, gapMs: 100, exposureMs: null, rows: null, sound: false },
  trials: [{ mode: 'digits', items: ['4', '7'], gridSide: 0, rows: 0, itemMs: 100, gapMs: 100, cardMs: 200, sound: false }],
  protocol: 'fixed',
  audio: null,
};

/** A 3×3 card with sound (F13). */
const CARD: StepOf<'memory_block'> = {
  ...MEMORY,
  L: 21,
  mode: 'card3x3',
  params: { length: 9, itemMs: 341, gapMs: 100, exposureMs: 5000, rows: 3, sound: true },
  trials: [{ mode: 'card3x3', items: ['4', '7', '2', '1', '9', '5', '3', '8', '6'], gridSide: 3, rows: 3, itemMs: 341, gapMs: 100, cardMs: 5000, sound: true }],
  audio: CARD_AUDIO,
};

const SERIES: StepOf<'numseries_block'> = {
  kind: 'numseries_block',
  items: [{ id: 'arith:1', family: 'arith', seed: 1, shown: [1, 3, 5, 7, 9], answer: 11, difficulty: 800, timeLimitMs: 40_000 }],
  totalLimitMs: null,
};

/** A task of a set: a number with its unit, 90 s. */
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

/** A test of one task (the controller plays 50 or 12; the screen plays what it is given). */
const MOCK_STEP: StepOf<'mock_block'> = { kind: 'mock_block', items: [TASK], limitMs: 900_000 };

/** The result of a test with two mistakes: a wrong answer and one without an answer. */
const MOCK_VIEW: MockResultView = {
  title: 'Как на тесте · 27 ноября',
  score: 27,
  total: 50,
  previous: 24,
  level: 4,
  levelText: 'Выше среднего',
  goalLine: null,
  typeRows: [{ label: 'Получается', text: 'слова' }],
  tips: ['Считай на бумаге: записывай промежуточные числа.'],
  countsLine: '1 неверный, 1 без ответа',
  figuresNote: 'В настоящем тесте есть 4 задания с фигурами. Здесь вместо них 2 задания на внимание и 2 ряда.',
  details: [{ label: 'Время', value: '12:34 из 15:00' }],
  mistakes: [mistakeView({ number: 3, task: TASK, given: '5', reason: 'wrong' }), mistakeView({ number: 7, task: { ...TASK, id: 't_towards:7', seed: 7 }, given: null, reason: 'skipped' })],
  notSaved: false,
};

/** A free set (planFreeSet): the notebook, no computer check before it (§8.9). */
const SET_PLAN: SessionPlan = planFreeSet('problems', 3);

/** A controller double: each test scripts what the calls do to `step`. */
type FakeDriver = { step: Step; escAllowed: boolean } & {
  [K in Exclude<keyof SessionDriver, 'step' | 'escAllowed'>]: Mock<SessionDriver[K]>;
};

const RESTARTED: DiscardOutcome = { kind: 'restarted' };

/** The data-screen of the screen on display (spec §8.14). */
const shownScreen = (): string | null => document.querySelector('.session [data-screen]')?.getAttribute('data-screen') ?? null;
/** A text matcher for a line drawn in parts (a key cap, the softer «· обычно …»): the element whose whole text it is. */
const wholeText =
  (text: string) =>
  (_: string, el: Element | null): boolean =>
    el?.textContent === text && ![...el.children].some((c) => c.textContent === text);
/** The data-action of the button `name`. */
const actionOf = (name: string): string | null => screen.getByRole('button', { name }).getAttribute('data-action');

function fakeDriver(first: Step): FakeDriver {
  return {
    step: first,
    escAllowed: true,
    ackInstruction: vi.fn(),
    submitReaction: vi.fn(() => Promise.resolve()),
    submitTable: vi.fn(() => Promise.resolve()),
    submitNumSeries: vi.fn(() => Promise.resolve()),
    submitMemory: vi.fn(() => Promise.resolve()),
    submitTaskSet: vi.fn(() => Promise.resolve()),
    discardBlock: vi.fn(() => Promise.resolve(RESTARTED)),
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

let frames: ManualFrames;

beforeEach(() => {
  frames = manualFrames();
  mockCanvas();
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Rendered {
  platform: FakePlatform;
  repo: MemoryRepository;
  onExit: Mock<() => void>;
  /** The way home of the three error exits (start failure, crash, history error), whatever `from` is (U-R31). */
  onHome: Mock<() => void>;
  startSession: Mock<(o: SessionStartOptions) => Promise<SessionDriver>>;
  unmount: () => void;
  /** Renders the session again with new props (a fresh `onExit`, `measureFrames` and app context), as a parent would. */
  rerender: () => void;
}

async function renderSession(
  driver: SessionDriver | (() => SessionDriver | Promise<SessionDriver>),
  o: { charging?: boolean | null; repo?: MemoryRepository; plan?: SessionPlan; audio?: AudioOut; otherCard?: PartId | null } = {},
): Promise<Rendered> {
  const repo = o.repo ?? new MemoryRepository();
  const platform = createFakePlatform({ repo, charging: o.charging ?? true });
  const onExit = vi.fn<() => void>();
  const onHome = vi.fn<() => void>();
  let started = false;
  const startSession = vi.fn<(o: SessionStartOptions) => Promise<SessionDriver>>(async () => {
    const d = await (typeof driver === 'function' ? driver() : driver);
    started = true;
    return d;
  });
  const session = (exit: () => void) => (
    <Session
      plan={o.plan ?? PLAN}
      {...(o.otherCard === undefined ? {} : { otherCard: o.otherCard })}
      onExit={exit}
      onHome={onHome}
      measureFrames={() => Promise.resolve(frameStamps(61, 1000 / 60))}
      startSession={startSession}
    />
  );
  const audio = o.audio ?? createAudioOut(null);
  const { unmount, rerender } = renderWithApp(session(onExit), platform, repo, audio);
  // Not waitFor/findBy: the first step must be on screen with its key listeners attached before a test presses a key.
  if (o.charging === false) {
    await settleUntil(() => screen.queryByRole('button', { name: 'Назад' }) !== null, 'the power warning');
  } else {
    // The controller has started and its first step (or the error screen of a broken one) replaced «Загрузка…».
    await settleUntil(() => started && screen.queryByText('Загрузка…') === null, 'the first step on screen');
  }
  return {
    platform,
    repo,
    onExit,
    onHome,
    startSession,
    unmount,
    rerender: () => {
      rerender(<AppContext.Provider value={{ platform, repo, audio }}>{session(() => { onExit(); })}</AppContext.Provider>);
    },
  };
}

async function press(key: string): Promise<void> {
  await act(async () => {
    fireEvent.keyDown(window, { key, code: key });
    await Promise.resolve();
  });
  await nextTask();
}

async function click(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
  await nextTask();
}

describe('Session start', () => {
  it('measures, goes fullscreen and starts the controller with the saved layout and the app version', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ layout: 'pult' });
    const { platform, startSession } = await renderSession(fakeDriver(INSTRUCTION), { repo });
    expect(platform.fullscreen).toEqual([true]);
    const options = startSession.mock.calls[0]?.[0] as SessionStartOptions;
    expect(options).toMatchObject({ repo, plan: PLAN, layout: 'pult', appVersion: '9.9.9', scale: 1 });
    expect(options.now()).toBeInstanceOf(Date);
    expect(screen.getByRole('region', { name: 'Сессия' })).toBeTruthy();
    expect(screen.getByText(INSTRUCTION.view.rule)).toBeTruthy();
  });

  it('passes the other card of the day to the controller, none when not given (spec §7.9, «Ещё не сделано»)', async () => {
    const { startSession } = await renderSession(fakeDriver(INSTRUCTION), { otherCard: 'logic' });
    expect(startSession.mock.calls[0]?.[0]).toMatchObject({ otherCard: 'logic' });
    cleanup();
    const plain = await renderSession(fakeDriver(INSTRUCTION));
    expect(plain.startSession.mock.calls[0]?.[0]).toMatchObject({ otherCard: null });
  });

  it('passes the lessons seen and the marked tasks of the settings to the controller (a set leaves those tasks out, §11.4)', async () => {
    const repo = new MemoryRepository();
    const flagged = { pattern: 'p_of', seed: 3, targetD: 900, given: '12', at: '2026-11-27T10:00:00.000Z', appVersion: '0.4.0' } as const;
    await repo.saveSettings({ lessonsSeen: ['chain'], flaggedItems: [flagged] });
    const { startSession } = await renderSession(fakeDriver(INSTRUCTION), { repo });
    expect(startSession.mock.calls[0]?.[0]).toMatchObject({ lessonsSeen: ['chain'], flaggedItems: [flagged] });
  });

  it('a slow controller start: «Загрузка…» until the first step is on screen', async () => {
    let loadingSeen = false;
    await renderSession(async () => {
      // Plain timers, not nextTask: this runs inside the act() of renderSession's own wait.
      for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
      loadingSeen = screen.queryByText('Загрузка…') !== null && shownScreen() === 'loading';
      return fakeDriver(INSTRUCTION);
    });
    expect(loadingSeen).toBe(true);
    // renderSession returns once the first step has replaced «Загрузка…».
    expect(screen.queryByText('Загрузка…')).toBeNull();
    expect(screen.getByText(INSTRUCTION.view.rule)).toBeTruthy();
  });

  it('the key that starts a block with sound applies the saved volume and unlocks the audio in that key press (M4)', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ stressVolume: 35 });
    const order: string[] = [];
    const audio = {
      unlock: vi.fn<AudioOut['unlock']>(() => {
        order.push('unlock');
        return Promise.resolve();
      }),
      setVolume: vi.fn<AudioOut['setVolume']>((v) => {
        order.push(`volume ${String(v)}`);
      }),
      prepare: vi.fn<AudioOut['prepare']>(() => null),
      hold: vi.fn<AudioOut['hold']>(() => () => undefined),
      available: true,
    };
    const c = fakeDriver(INSTRUCTION);
    c.ackInstruction.mockImplementation(() => {
      order.push('ack');
      c.step = { ...REACTION, layers: { noise: null, audio: { layers: ['hum'], gain: 0.5 }, gate: 'all', noiseGate: 'noisy', seed: 1 } };
    });
    await renderSession(c, { repo, audio });
    expect(audio.unlock).not.toHaveBeenCalled();
    let inKeyPress: string[] = [];
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
      // Read before any await: the unlock must happen inside the key press, the user gesture the browser needs.
      inKeyPress = [...order];
      await Promise.resolve();
    });
    await nextTask();
    expect(inKeyPress).toEqual(['volume 0.35', 'ack', 'unlock']);
  });

  it('the instruction of a 3×3 card with sound unlocks the audio in its key press too (F13)', async () => {
    const unlock = vi.fn<AudioOut['unlock']>(() => Promise.resolve());
    const audio: AudioOut = {
      available: true,
      unlock,
      setVolume: vi.fn<AudioOut['setVolume']>(),
      prepare: vi.fn<AudioOut['prepare']>(() => null),
      hold: vi.fn<AudioOut['hold']>(() => () => undefined),
    };
    const c = fakeDriver(INSTRUCTION);
    c.ackInstruction.mockImplementation(() => {
      c.step = CARD;
    });
    await renderSession(c, { audio });
    let inKeyPress = 0;
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
      inKeyPress = unlock.mock.calls.length;
      await Promise.resolve();
    });
    await nextTask();
    expect(inKeyPress).toBe(1);
    expect(document.querySelector('.memory canvas')).not.toBeNull();
  });

  it('a step without sound never unlocks: a session without sound never creates an audio context (M4)', async () => {
    const make = vi.fn(() => new FakeAudioContext());
    const audio = createAudioOut(make);
    for (const next of [REACTION, TABLE, MEMORY, RESULT]) {
      const c = fakeDriver(INSTRUCTION);
      c.ackInstruction.mockImplementation(() => {
        c.step = next;
      });
      const { unmount } = await renderSession(c, { audio });
      await press('Enter');
      expect(c.ackInstruction).toHaveBeenCalledTimes(1);
      unmount();
    }
    expect(make).not.toHaveBeenCalled();
  });

  it('holds the sound awake for the whole session screen and releases it on unmount (W2-R39)', async () => {
    const release = vi.fn<() => void>();
    const hold = vi.fn<AudioOut['hold']>(() => release);
    const audio: AudioOut = {
      available: true,
      unlock: vi.fn<AudioOut['unlock']>(() => Promise.resolve()),
      setVolume: vi.fn<AudioOut['setVolume']>(),
      prepare: vi.fn<AudioOut['prepare']>(() => null),
      hold,
    };
    const { unmount } = await renderSession(fakeDriver(INSTRUCTION), { audio });
    expect(hold).toHaveBeenCalledTimes(1);
    await press('Enter');
    expect(release).not.toHaveBeenCalled();
    unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('on battery asks first; «Назад» leaves without starting', async () => {
    const { onExit, startSession, platform } = await renderSession(fakeDriver(INSTRUCTION), { charging: false });
    expect(shownScreen()).toBe('warn');
    expect(actionOf('Продолжить всё равно')).toBe('primary');
    expect(actionOf('Назад')).toBe('secondary');
    await click('Назад');
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(startSession).not.toHaveBeenCalled();
    expect(platform.fullscreen).not.toContain(true);
  });

  it('on battery «Продолжить всё равно» starts the session', async () => {
    const { startSession } = await renderSession(fakeDriver(INSTRUCTION), { charging: false });
    await click('Продолжить всё равно');
    await waitFor(() => {
      expect(startSession).toHaveBeenCalledTimes(1);
    });
  });

  it('shows why the session could not start', async () => {
    const repo = new MemoryRepository();
    const platform = createFakePlatform({ repo, charging: true });
    const onExit = vi.fn();
    const onHome = vi.fn();
    renderWithApp(
      <Session
        plan={PLAN}
        onExit={onExit}
        onHome={onHome}
        measureFrames={() => Promise.resolve(frameStamps(61, 1000 / 60))}
        startSession={() => Promise.reject(new Error('диск недоступен'))}
      />,
      platform,
      repo,
    );
    expect(await screen.findByText('Не удалось начать сессию: диск недоступен')).toBeTruthy();
    expect(shownScreen()).toBe('start-failed');
    expect(actionOf('На главную')).toBe('primary');
    await click('На главную');
    // An error exit leads to «Сегодня», not back to where the session was started (U-R31).
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
    expect(platform.fullscreen[0]).toBe(true);
    expect(platform.fullscreen.at(-1)).toBe(false);
  });
});

describe('Session hooks (spec §8.14)', () => {
  it('the frame measurement is the checking screen', async () => {
    const repo = new MemoryRepository();
    renderWithApp(
      <Session plan={PLAN} onExit={vi.fn()} onHome={vi.fn()} measureFrames={() => new Promise<number[]>(() => undefined)} startSession={vi.fn()} />,
      createFakePlatform({ repo, charging: true }),
      repo,
    );
    expect(await screen.findByText('Проверка экрана и питания…')).toBeTruthy();
    expect(shownScreen()).toBe('checking');
  });

  it('every step has its data-screen root; the text screens mark their buttons', async () => {
    const cases: Array<[Step, string, Record<string, string>]> = [
      [INSTRUCTION, 'instruction', { 'Начать (Enter)': 'primary' }],
      [REST, 'rest', { 'Дальше (Enter)': 'primary' }],
      [REACTION, 'reaction', {}],
      [TABLE, 'table', {}],
      [SERIES, 'series', {}],
      [MEMORY, 'memory', {}],
      [{ kind: 'lesson', lines: CARD_LESSON }, 'lesson', { 'Понятно (Enter)': 'primary' }],
      [RESULT, 'result', { 'Дальше (Enter)': 'primary' }],
      [{ ...RESULT, last: true }, 'result', { 'Готово (Enter)': 'primary' }],
      [{ kind: 'fatigue_prompt', module: 'szmr' }, 'fatigue', { 'Закончить модуль': 'primary', Продолжить: 'secondary' }],
      [
        { kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: true, what: 'block' },
        'save-error',
        { Повторить: 'primary', 'Пропустить этот блок': 'secondary' },
      ],
      [
        { kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: false, what: 'session_start' },
        'save-error',
        { Повторить: 'primary', 'Завершить сессию': 'exit' },
      ],
      [{ kind: 'history_error' }, 'history-error', { Повторить: 'primary', 'На главную': 'exit' }],
      [CARD_DONE, 'done', { 'На главную (Enter)': 'primary' }],
      [checkDone(), 'done', { 'На главную': 'primary' }],
    ];
    for (const [step, id, actions] of cases) {
      await renderSession(fakeDriver(step));
      expect(shownScreen(), step.kind).toBe(id);
      for (const [name, action] of Object.entries(actions)) expect(actionOf(name), `${id}: ${name}`).toBe(action);
      cleanup();
    }
  });

  it('a diagnostic notice says why the block starts again: dropped frames or the first Esc', async () => {
    for (const [text, reason] of [
      [UNRELIABLE_REPLAY_NOTICE, 'timing'],
      [DIAGNOSTIC_RESTART_NOTICE, 'restart'],
    ] as const) {
      await renderSession(fakeDriver({ kind: 'notice', module: 'pzmr', text }));
      expect(shownScreen()).toBe('notice');
      expect(document.querySelector('[data-screen="notice"]')?.getAttribute('data-reason')).toBe(reason);
      expect(actionOf('Дальше (Enter)')).toBe('primary');
      cleanup();
    }
  });
});

describe('Session steps', () => {
  it('a set is the set screen (spec §8.6): its task on the sheet, numbered on from the segment; the answers go to submitTaskSet', async () => {
    const c = fakeDriver(SET);
    await renderSession(c, { plan: SET_PLAN });
    expect(shownScreen()).toBe('taskset');
    expect(document.querySelector('[data-screen="taskset"]')?.getAttribute('data-phase')).toBe('task');
    expect(screen.getByRole('heading', { name: 'Задачи · задание 4 из 8' })).toBeTruthy();
    expect(screen.getByText(TASK.prompt.kind === 'text' ? TASK.prompt.text : '')).toBeTruthy();
    // No answer exposed outside e2e mode (§8.6).
    expect(document.querySelector('[data-e2e-answer]')).toBeNull();
    const field = screen.getByRole('textbox', { name: 'Ответ' });
    for (const given of ['4', '5']) {
      await act(async () => {
        fireEvent.change(screen.getByRole('textbox', { name: 'Ответ' }), { target: { value: given } });
        fireEvent.keyDown(screen.getByRole('textbox', { name: 'Ответ' }), { key: 'Enter', code: 'Enter' });
        await Promise.resolve();
      });
      if (given === '4') {
        // «Верно»: the next task comes by itself.
        await waitFor(() => {
          expect(screen.getByRole('heading', { name: 'Задачи · задание 5 из 8' })).toBeTruthy();
        });
      }
    }
    expect(field).toBeTruthy();
    // The second is wrong: «Дальше» ends the block, and its answers go to the controller in order.
    await click('Дальше (Enter)');
    expect(c.submitTaskSet).toHaveBeenCalledTimes(1);
    const answers = c.submitTaskSet.mock.calls[0]?.[0] ?? [];
    expect(answers.map((a) => [a.itemId, a.given])).toEqual([
      ['t_towards:1', '4'],
      ['t_towards:2', '5'],
    ]);
  });

  it('Esc in a set sends the share and the answers so far to discardBlock and pauses with the line of the set (§8.7)', async () => {
    const c = fakeDriver(SET);
    c.discardBlock.mockImplementation(() => {
      // The solved task is stored, the rest of the set comes as a new block.
      c.step = { ...SET, items: SET.items.slice(1), from: 5 };
      return Promise.resolve({ kind: 'set_saved', solved: 1, left: 4 });
    });
    await renderSession(c, { plan: SET_PLAN });
    await act(async () => {
      fireEvent.change(screen.getByRole('textbox', { name: 'Ответ' }), { target: { value: '4' } });
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Ответ' }), { key: 'Enter', code: 'Enter' });
      await Promise.resolve();
    });
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledTimes(1);
    const [reason, share, answered] = c.discardBlock.mock.calls[0] ?? [];
    expect([reason, share]).toEqual(['user', 0.5]);
    expect((answered ?? []).map((a) => [a.itemId, a.given])).toEqual([['t_towards:1', '4']]);
    expect(shownScreen()).toBe('pause');
    expect(screen.getByText('Решённые задания сохранены. Дальше — новые.')).toBeTruthy();
    await click('Продолжить');
    // The rest of the set: a fresh screen at the next task of the segment.
    expect(shownScreen()).toBe('taskset');
    expect(screen.getByRole('heading', { name: 'Задачи · задание 5 из 8' })).toBeTruthy();

    // Before any answer: nothing solved, the set starts again with new tasks.
    cleanup();
    const fresh = fakeDriver(SET);
    fresh.discardBlock.mockImplementation(() => {
      fresh.step = { ...SET };
      return Promise.resolve({ kind: 'set_restarted' });
    });
    await renderSession(fresh, { plan: SET_PLAN });
    await press('Escape');
    expect(fresh.discardBlock.mock.calls[0]?.slice(0, 2)).toEqual(['user', 0]);
    expect(fresh.discardBlock.mock.calls[0]?.[2]).toEqual([]);
    expect(screen.getByText('Набор начнётся заново, с новыми заданиями.')).toBeTruthy();
  });

  it('the set\'s answers after its step has gone are dropped: an Esc that saved the set before the «Верно» timer never crashes (review I2b2, minor 2)', async () => {
    const one: StepOf<'task_set'> = { ...SET, items: SET.items.slice(0, 1) };
    const c = fakeDriver(one);
    // As the controller: a submit after the set has left the screen throws (take('task_set')).
    c.submitTaskSet.mockImplementation(() => (c.step.kind === 'task_set' ? Promise.resolve() : Promise.reject(new Error('expected step task_set, current step is result'))));
    await renderSession(c, { plan: SET_PLAN });
    await act(async () => {
      fireEvent.change(screen.getByRole('textbox', { name: 'Ответ' }), { target: { value: '4' } });
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Ответ' }), { key: 'Enter', code: 'Enter' });
      await Promise.resolve();
    });
    // The discard of the Esc stored the whole set and the controller moved on; the screen has not drawn it yet.
    c.step = RESULT;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    await nextTask();
    expect(c.submitTaskSet).not.toHaveBeenCalled();
    expect(shownScreen()).not.toBe('crash');
  });

  it('a session of sets has no computer check: the controller starts at once, in the notebook (§8.9)', async () => {
    const repo = new MemoryRepository();
    const startSession = vi.fn((): Promise<SessionDriver> => Promise.resolve(fakeDriver(SET)));
    for (const plan of [SET_PLAN, { ...SET_PLAN, kind: 'logic' } as const]) {
      const { unmount } = renderWithApp(
        <Session plan={plan} onExit={vi.fn()} onHome={vi.fn()} measureFrames={() => new Promise<number[]>(() => undefined)} startSession={startSession} />,
        createFakePlatform({ repo, charging: false }),
        repo,
      );
      await waitFor(() => {
        expect(shownScreen()).toBe('taskset');
      });
      unmount();
    }
    expect(startSession).toHaveBeenCalledTimes(2);
    // A reaction exercise keeps its check (the frames never come here: it waits on «checking»).
    renderWithApp(
      <Session plan={PLAN} onExit={vi.fn()} onHome={vi.fn()} measureFrames={() => new Promise<number[]>(() => undefined)} startSession={startSession} />,
      createFakePlatform({ repo, charging: true }),
      repo,
    );
    expect(await screen.findByText('Проверка экрана и питания…')).toBeTruthy();
    expect(startSession).toHaveBeenCalledTimes(2);
  });

  it('«Как на тесте» starts from its screen (§8.9): the four lines, no computer check; «Назад» leaves, «Начать» starts the session', async () => {
    const repo = new MemoryRepository();
    const startSession = vi.fn<(o: SessionStartOptions) => Promise<SessionDriver>>(() => Promise.resolve(fakeDriver(MOCK_STEP)));
    const onExit = vi.fn();
    // Battery power and frames that never come: a check would wait on them; the test has none.
    renderWithApp(
      <Session plan={planMock(0)} onExit={onExit} onHome={vi.fn()} measureFrames={() => new Promise<number[]>(() => undefined)} startSession={startSession} />,
      createFakePlatform({ repo, charging: false }),
      repo,
    );
    await settleUntil(() => shownScreen() === 'intro', 'the start screen');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Как на тесте');
    expect([...document.querySelectorAll('[data-screen="intro"] li')].map((li) => li.textContent)).toEqual([
      '50 заданий · 15 минут · без подсказок по ходу.',
      'Приготовь бумагу и ручку. Калькулятор не нужен.',
      'Отвечай в любом порядке: Пробел пропускает задание, к нему можно вернуться.',
      'Баллы дают только за верные ответы, за ошибки не снимают.',
    ]);
    expect(screen.queryByText(/Проверка экрана|зарядк/u)).toBeNull();
    expect(startSession).not.toHaveBeenCalled();
    await click('Начать (Enter)');
    await settleUntil(() => shownScreen() === 'mock', 'the test');
    expect(startSession).toHaveBeenCalledTimes(1);
    expect(startSession.mock.calls[0]?.[0]).toMatchObject({ plan: planMock(0) });
    cleanup();

    const back = vi.fn();
    renderWithApp(<Session plan={planMock(0)} onExit={back} onHome={vi.fn()} startSession={startSession} />, createFakePlatform({ repo }), repo);
    await settleUntil(() => shownScreen() === 'intro', 'the start screen');
    await click('Назад');
    expect(back).toHaveBeenCalledTimes(1);
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('the test is MockView: «Закончить» sends its answers and the time to submitMock; Esc asks «Прервать?», never the pause', async () => {
    const c = fakeDriver(MOCK_STEP);
    const r = await renderSession(c);
    expect(shownScreen()).toBe('mock');
    expect(document.querySelector('[data-screen="mock"]')?.getAttribute('data-item')).toBe('1');
    await press('Escape');
    expect(screen.getByRole('alertdialog').textContent).toContain('Прервать? Результат не сохранится. Время идёт.');
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
    await click('Продолжить (Enter)');
    await click('Закончить');
    await click('Закончить');
    expect(c.submitMock).toHaveBeenCalledTimes(1);
    const [answers, usedMs] = c.submitMock.mock.calls[0] ?? [[], -1];
    expect(answers.map((a) => [a.itemId, a.given])).toEqual([[TASK.id, null]]);
    expect(usedMs).toBeGreaterThanOrEqual(0);
    expect(r.onExit).not.toHaveBeenCalled();
  });

  it('«Прервать» leaves the session with nothing sent: no result is stored (§5.3)', async () => {
    const c = fakeDriver(MOCK_STEP);
    const r = await renderSession(c);
    await press('Escape');
    await click('Прервать');
    expect(r.onExit).toHaveBeenCalledTimes(1);
    expect(c.submitMock).not.toHaveBeenCalled();
    expect(c.continueAfterMockResult).not.toHaveBeenCalled();
  });

  it('the result is MockResult: «Разобрать ошибки» opens the mistakes, whose main button is «На главную»; Esc goes back to the result', async () => {
    const c = fakeDriver({ kind: 'mock_result', view: MOCK_VIEW });
    c.continueAfterMockResult.mockImplementation(() => {
      c.step = { kind: 'done', sessionId: 's', view: { kind: 'none' } };
      return Promise.resolve();
    });
    const r = await renderSession(c);
    expect(shownScreen()).toBe('mock-result');
    // Esc on the result has nothing to pause.
    await press('Escape');
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
    await press('Enter');
    expect(shownScreen()).toBe('mistakes');
    expect(document.querySelector('[data-screen="mistakes"] .who')?.textContent).toBe('Как на тесте · 27 ноября');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ошибки (2)');
    expect(screen.getByRole('button', { name: 'На главную (Enter)' }).dataset.action).toBe('primary');
    await press('Escape');
    expect(shownScreen()).toBe('mock-result');
    await click('Разобрать ошибки (Enter)');
    await press('Enter');
    expect(c.continueAfterMockResult).toHaveBeenCalledTimes(1);
    await settleUntil(() => r.onHome.mock.calls.length > 0, '«Сегодня»');
    // «На главную»: «Сегодня», wherever the test was started (§8.8).
    expect(r.onExit).not.toHaveBeenCalled();
  });

  it('the review after the test: the wrong answers by their place in the test, then those without an answer, each «Задание N» of the strip (§5.5, §8.8)', async () => {
    // Twelve tasks (the e2e test): wrong at the places 9 and 3, none at 12 and 2, the rest right.
    const items = Array.from({ length: 12 }, (_, i): TaskItem => ({ ...TASK, id: `t_towards:${String(i + 1)}`, seed: i + 1 }));
    const given = (i: number): string | null => (i === 8 || i === 2 ? '5' : i === 11 || i === 1 ? null : '4');
    const answers = items.map((t, i) => ({ itemId: t.id, given: given(i), timeMs: 1000, visits: 1 }));
    const view = mockResultView(mockResult({ items, answers, usedMs: 20_000, limitMs: 60_000, previous: null, at: '2026-11-27T10:00:00' }));
    await renderSession(fakeDriver({ kind: 'mock_result', view }));
    await click('Разобрать ошибки (Enter)');
    expect([...document.querySelectorAll('.err-n')].map((h) => h.textContent)).toEqual(['Задание 3', 'Задание 9', 'Задание 2', 'Задание 12']);
    expect([...document.querySelectorAll('.err .given')].map((g) => g.textContent)).toEqual(['5', '5', '—', '—']);
  });

  it('a result without mistakes: «На главную» (Enter) ends the session for «Сегодня»; one not saved says so', async () => {
    const c = fakeDriver({ kind: 'mock_result', view: { ...MOCK_VIEW, mistakes: [], countsLine: null } });
    c.continueAfterMockResult.mockImplementation(() => {
      c.step = { kind: 'done', sessionId: 's', view: { kind: 'none' } };
      return Promise.resolve();
    });
    const r = await renderSession(c);
    expect(screen.queryByRole('button', { name: /Разобрать ошибки/u })).toBeNull();
    expect(screen.queryByText(NOT_SAVED_LINE)).toBeNull();
    await click('На главную (Enter)');
    await settleUntil(() => r.onHome.mock.calls.length > 0, '«Сегодня»');
    expect(c.continueAfterMockResult).toHaveBeenCalledTimes(1);
    cleanup();
    await renderSession(fakeDriver({ kind: 'mock_result', view: { ...MOCK_VIEW, notSaved: true } }));
    expect(screen.getByText('Результат не сохранён: в «Результатах» его не будет.')).toBeTruthy();
  });

  it('renders the view of each step kind', async () => {
    const cases: Array<[Step, () => HTMLElement]> = [
      [INSTRUCTION, () => screen.getByText(wholeText('Esc — пауза'))],
      [REST, () => screen.getByRole('heading', { name: 'Часть 2 из 9' })],
      [REACTION, () => document.querySelector('canvas') as HTMLElement],
      [TABLE, () => screen.getByRole('group', { name: 'Таблица' })],
      [SERIES, () => screen.getByRole('textbox', { name: 'Ответ' })],
      [RESULT, () => screen.getByText(wholeText('280 мс · обычно 284 мс'))],
      [{ kind: 'fatigue_prompt', module: 'szmr' }, () => screen.getByText(/Похоже на усталость/)],
      [{ kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: true, what: 'block' }, () => screen.getByText('Не удалось сохранить результаты.')],
      [{ kind: 'history_error' }, () => screen.getByText('Не удалось прочитать историю тренировок. Данные не изменены.')],
      [CARD_DONE, () => screen.getByRole('heading', { name: 'Готово · 15 минут' })],
      [checkDone(), () => screen.getByText('Сессия завершена')],
    ];
    for (const [step, find] of cases) {
      const r = await renderSession(fakeDriver(step));
      expect(find()).toBeTruthy();
      r.platform.fullscreen.length = 0;
      cleanup();
    }
  });

  it('the text screens sit in .app-chrome, a signal screen never does: no new rule reaches it (spec §9.6)', async () => {
    const chrome = (): boolean | undefined => document.querySelector('section.session')?.classList.contains('app-chrome');
    const cases: Array<[Step, boolean]> = [
      [INSTRUCTION, true],
      [REACTION, false],
      [TABLE, false],
      [SERIES, false],
      [MEMORY, false],
      [RESULT, true],
      [{ kind: 'history_error' }, true],
      [CARD_DONE, true],
    ];
    for (const [step, inChrome] of cases) {
      await renderSession(fakeDriver(step));
      expect(chrome(), step.kind).toBe(inChrome);
      cleanup();
    }
    // The pause over a stopped block is a text screen again.
    const c = fakeDriver(REACTION);
    await renderSession(c);
    expect(chrome()).toBe(false);
    frames.run(1000);
    await press('Escape');
    expect(shownScreen()).toBe('pause');
    expect(chrome()).toBe(true);
  });

  it('the class stays off a running block when the session renders again with new props (U-R30)', async () => {
    const chrome = (): boolean | undefined => document.querySelector('section.session')?.classList.contains('app-chrome');
    for (const step of [REACTION, TABLE, SERIES, MEMORY]) {
      const r = await renderSession(fakeDriver(step));
      expect(chrome(), step.kind).toBe(false);
      act(() => {
        r.rerender();
      });
      await act(async () => {
        await nextTask();
      });
      expect(shownScreen(), step.kind).toBe(step.kind === 'numseries_block' ? 'series' : step.kind.replace('_block', ''));
      expect(chrome(), step.kind).toBe(false);
      cleanup();
    }
  });

  it('React owns the class: nothing adds, removes or toggles .app-chrome by hand (text, block, re-render, crash; U-R30)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const spies = (['add', 'remove', 'toggle'] as const).map((name) => vi.spyOn(DOMTokenList.prototype, name));
    const touched = (): unknown[][] => spies.flatMap((spy) => spy.mock.calls.filter((args) => (args as unknown[]).includes('app-chrome')));
    const chrome = (): boolean | undefined => document.querySelector('section.session')?.classList.contains('app-chrome');
    try {
      // A text screen.
      await renderSession(fakeDriver(INSTRUCTION));
      expect(chrome()).toBe(true);
      cleanup();
      // A block, rendered again with new props, then the crash fallback over it.
      let broken = false;
      const c = fakeDriver(REACTION);
      Object.defineProperty(c, 'step', {
        get: (): Step => {
          if (broken) throw new Error('нет такого шага');
          return REACTION;
        },
      });
      c.discardBlock.mockImplementation(() => {
        broken = true;
        return Promise.resolve(RESTARTED);
      });
      const r = await renderSession(c);
      expect(chrome()).toBe(false);
      act(() => {
        r.rerender();
      });
      await act(async () => {
        await nextTask();
      });
      expect(chrome()).toBe(false);
      frames.run(1000);
      await press('Escape');
      expect(await screen.findByText('Что-то пошло не так. Данные пройденных блоков сохранены.')).toBeTruthy();
      expect(shownScreen()).toBe('crash');
      expect(chrome()).toBe(true);
      expect(touched()).toEqual([]);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('walks instruction → result → fatigue → the end of the card and back home', async () => {
    const c = fakeDriver(INSTRUCTION);
    c.ackInstruction.mockImplementation(() => {
      c.step = RESULT;
    });
    c.continueAfterResult.mockImplementation(() => {
      c.step = { kind: 'fatigue_prompt', module: 'pzmr' };
      return Promise.resolve();
    });
    c.answerFatigue.mockImplementation(() => {
      c.step = CARD_DONE;
      return Promise.resolve();
    });
    const { onExit, platform } = await renderSession(c);
    await press('Enter');
    expect(c.ackInstruction).toHaveBeenCalledTimes(1);
    expect(screen.getByText(wholeText('280 мс · обычно 284 мс'))).toBeTruthy();
    await press('Enter');
    expect(c.continueAfterResult).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Похоже на усталость: реакция замедлилась, ошибок больше. Закончить этот модуль?')).toBeTruthy();
    await click('Продолжить');
    expect(c.answerFatigue).toHaveBeenCalledWith(false);
    // The end of the card: its rows, no 0.3.0 list of the modules.
    expect(screen.getByRole('heading', { name: 'Готово · 15 минут' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Результаты' })).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('list', { name: 'Итог по модулям' })).toBeNull();
    await waitFor(() => {
      expect(platform.fullscreen).toEqual([true, false]);
    });
    await click('На главную (Enter)');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('the last result of a free session: «Готово — Enter» leaves the session for where it was started (§7.9, U-R31)', async () => {
    const c = fakeDriver({ ...RESULT, last: true });
    c.continueAfterResult.mockImplementation(() => {
      c.step = NONE_DONE;
      return Promise.resolve();
    });
    const { onExit, platform } = await renderSession(c);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Готово (Enter)' }));
    await press('Enter');
    expect(c.continueAfterResult).toHaveBeenCalledTimes(1);
    // No end screen: the session leaves once, fullscreen off.
    await waitFor(() => {
      expect(onExit).toHaveBeenCalledTimes(1);
    });
    expect(shownScreen()).toBeNull();
    expect(platform.fullscreen).toEqual([true, false]);
    await press('Enter');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('a free session that ends without a result (its writes skipped) leaves the same way', async () => {
    const c = fakeDriver({ kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: true, what: 'block' });
    c.abandonPending.mockImplementation(() => {
      c.step = NONE_DONE;
      return Promise.resolve();
    });
    const { onExit } = await renderSession(c);
    await click('Пропустить этот блок');
    await waitFor(() => {
      expect(onExit).toHaveBeenCalledTimes(1);
    });
  });

  it('moves focus to the new screen heading unless something on it has focus', async () => {
    const c = fakeDriver({ kind: 'lesson', lines: CARD_LESSON });
    c.ackLesson.mockImplementation(() => {
      c.step = INSTRUCTION;
    });
    c.ackInstruction.mockImplementation(() => {
      c.step = SERIES;
    });
    await renderSession(c);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Как запоминать карточку 3×3.' }));
    await press('Enter');
    // The instruction's main button has the focus: the heading does not take it away.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Начать (Enter)' }));
    await click('Начать (Enter)');
    // The answer field has autofocus; the heading does not take it away.
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Ответ' }));
  });

  it('the strategy lesson: its lines, «Понятно (Enter)»; Enter or the button goes to the instruction (F13)', async () => {
    const c = fakeDriver({ kind: 'lesson', lines: CARD_LESSON });
    c.ackLesson.mockImplementation(() => {
      c.step = INSTRUCTION;
    });
    await renderSession(c);
    expect(document.querySelector('.lesson')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Как запоминать карточку 3×3.' })).toBeTruthy();
    for (const line of CARD_LESSON.slice(1)) expect(screen.getByText(line)).toBeTruthy();
    expect(document.activeElement?.tagName).toBe('H2');
    await press('Enter');
    expect(c.ackLesson).toHaveBeenCalledTimes(1);
    expect(screen.getByText(INSTRUCTION.view.rule)).toBeTruthy();

    cleanup();
    const clicked = fakeDriver({ kind: 'lesson', lines: CARD_LESSON });
    clicked.ackLesson.mockImplementation(() => {
      clicked.step = INSTRUCTION;
    });
    await renderSession(clicked);
    await click('Понятно (Enter)');
    expect(clicked.ackLesson).toHaveBeenCalledTimes(1);
    expect(screen.getByText(INSTRUCTION.view.rule)).toBeTruthy();
  });

  it('Escape on the lesson pauses; going on brings the lesson back', async () => {
    const c = fakeDriver({ kind: 'lesson', lines: CARD_LESSON });
    await renderSession(c);
    await press('Escape');
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    expect(actionOf('Продолжить')).toBe('primary');
    expect(c.discardBlock).not.toHaveBeenCalled();
    await click('Продолжить');
    expect(document.querySelector('.lesson')).not.toBeNull();
  });

  it('the rest between parts: Enter starts the next part, a part with sound unlocks the audio in that key press (§7.8, M4)', async () => {
    const order: string[] = [];
    const audio: AudioOut = {
      available: true,
      unlock: vi.fn<AudioOut['unlock']>(() => {
        order.push('unlock');
        return Promise.resolve();
      }),
      setVolume: vi.fn<AudioOut['setVolume']>(),
      prepare: vi.fn<AudioOut['prepare']>(() => null),
      hold: vi.fn<AudioOut['hold']>(() => () => undefined),
    };
    const c = fakeDriver(REST);
    c.continueAfterRest.mockImplementation(() => {
      order.push('continue');
      c.step = { ...REACTION, layers: { noise: null, audio: { layers: ['hum'], gain: 0.5 }, gate: 'all', noiseGate: 'noisy', seed: 1 } };
      return Promise.resolve();
    });
    await renderSession(c, { audio });
    expect(screen.getByText('Без ошибок.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Дальше (Enter)' }));
    let inKeyPress: string[] = [];
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
      inKeyPress = [...order];
      await Promise.resolve();
    });
    await nextTask();
    expect(inKeyPress).toEqual(['continue', 'unlock']);
    expect(c.continueAfterRest).toHaveBeenCalledTimes(1);
    expect(document.querySelector('canvas')).not.toBeNull();
  });

  it('Escape on the rest pauses; going on brings the rest back, the button goes on', async () => {
    const c = fakeDriver(REST);
    c.continueAfterRest.mockImplementation(() => {
      c.step = REACTION;
      return Promise.resolve();
    });
    await renderSession(c);
    await press('Escape');
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    expect(c.discardBlock).not.toHaveBeenCalled();
    await click('Продолжить');
    expect(shownScreen()).toBe('rest');
    await click('Дальше (Enter)');
    expect(c.continueAfterRest).toHaveBeenCalledTimes(1);
    expect(shownScreen()).toBe('reaction');
  });

  it('a diagnostic replay notice: Enter starts the replayed block (I1)', async () => {
    const c = fakeDriver({ kind: 'notice', module: 'pzmr', text: 'Замер ненадёжен (пропуски кадров). Блок будет повторён.' });
    c.ackNotice.mockImplementation(() => {
      c.step = REACTION;
    });
    await renderSession(c);
    expect(screen.getByRole('heading', { name: 'Повтор блока' })).toBeTruthy();
    expect(screen.getByText('Замер ненадёжен (пропуски кадров). Блок будет повторён.')).toBeTruthy();
    await press('Enter');
    expect(c.ackNotice).toHaveBeenCalledTimes(1);
    expect(document.querySelector('canvas')).not.toBeNull();
  });

  it('«Закончить модуль» answers the fatigue prompt with stop', async () => {
    const c = fakeDriver({ kind: 'fatigue_prompt', module: 'szmr' });
    await renderSession(c);
    await click('Закончить модуль');
    expect(c.answerFatigue).toHaveBeenCalledWith(true);
  });

  it('disables the controls while a call is in flight and does not call twice', async () => {
    const c = fakeDriver(RESULT);
    let finish: () => void = () => undefined;
    c.continueAfterResult.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            c.step = CARD_DONE;
            resolve();
          };
        }),
    );
    await renderSession(c);
    await press('Enter');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Дальше (Enter)' }).disabled).toBe(true);
    await press('Enter');
    fireEvent.click(screen.getByRole('button', { name: 'Дальше (Enter)' }));
    expect(c.continueAfterResult).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(screen.getByRole('heading', { name: 'Готово · 15 минут' })).toBeTruthy();
  });

  it('routes table and series results to the controller', async () => {
    const c = fakeDriver(TABLE);
    await renderSession(c);
    frames.run(5000);
    const grid = screen.getByRole('group', { name: 'Таблица' });
    for (const b of within(grid).getAllByRole('button').sort((a, b) => Number(a.textContent) - Number(b.textContent))) {
      fireEvent(b, stamped(createEvent.mouseDown(b, { button: 0 }), 6000));
    }
    await waitFor(() => {
      expect(c.submitTable).toHaveBeenCalledTimes(1);
    });

    cleanup();
    const s = fakeDriver(SERIES);
    await renderSession(s);
    const input = screen.getByRole('textbox', { name: 'Ответ' });
    fireEvent.change(input, { target: { value: '11' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    await waitFor(() => {
      expect(s.submitNumSeries).toHaveBeenCalledWith([expect.objectContaining({ itemId: 'arith:1', given: 11 })]);
    });
  });

  it('shows the diagnostic results with units', async () => {
    const diagnostic: DiagnosticResults = {
      ...EMPTY_RESULTS,
      pzmrMedianRt: 251.4,
      pzmrMeanRt: 262.4,
      szmrMedianRt: 402,
      gonogoScore: 93.3,
      rdoMeanAbsErrorMs: 18.6,
      gorbov: { V: 41.25, P: 70.5, Pi: -12 },
      numseriesCorrect: 14,
      unreliable: [],
    };
    const comparison = { previous: null, readiness: 61.6, readinessPrevious: null, earlierUnreadable: false };
    await renderSession(fakeDriver(checkDone({ diagnostic, seriesTotal: 20, indexDeferred: true, comparison })), {
      plan: { ...PLAN, kind: 'diagnostic' },
    });
    expect(screen.getByText('Новые показатели войдут в индекс со следующей диагностики.')).toBeTruthy();
    expect(screen.getByText('Индекс: 62')).toBeTruthy();
    expect(screen.getByText('Первая диагностика — сравнивать пока не с чем')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Результаты диагностики' });
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('cell').map((td) => td.textContent.replaceAll('\u00a0', ' ')));
    expect(rows).toEqual([
      ['Простая реакция — медиана времени реакции', '251 мс', 'по среднему 262 мс: средний', '—'],
      ['Реакция с выбором — медиана времени реакции', '402 мс', '—', '—'],
      ['Нажать или удержаться — верные ответы', '93 %', '—', '—'],
      ['Поймай момент — средняя ошибка по модулю', '19 мс', '—', '—'],
      ['Красно-чёрная таблица — V, среднее время заданий 1 и 2', '41,3 с', 'средний', '—'],
      ['Красно-чёрная таблица — P, время задания 3', '70,5 с', 'высокий', '—'],
      ['Красно-чёрная таблица — Π, переключение внимания', '−12,0 с', '—', '—'],
      ['Числовые ряды — решено верно', '14 из 20', '—', '—'],
      ['Реакция при помехах — разница с помехами и без', 'нет данных', '—', '—'],
      ['Цвет и слово — интерференция', 'нет данных', '—', '—'],
      ['Смена правил — цена переключения', 'нет данных', '—', '—'],
      ['Память — объём', 'нет данных', '—', '—'],
    ]);
  });

  it('marks missing diagnostic metrics', async () => {
    await renderSession(fakeDriver(checkDone()));
    expect(screen.getAllByText('нет данных')).toHaveLength(12);
    expect(screen.queryByText(/войдут в индекс/)).toBeNull();
  });
});

describe('Session reaction blocks', () => {
  async function finishBlock(): Promise<void> {
    frames.run(1000);
    frames.run(1100);
    fireEvent(window, stamped(createEvent.keyDown(window, { code: 'Space', key: ' ' }), 1300));
    frames.run(1316);
    frames.run(1650);
    await act(async () => {
      await Promise.resolve();
    });
  }

  it('submits the timeline of a finished block', async () => {
    const c = fakeDriver(REACTION);
    await renderSession(c);
    await finishBlock();
    await waitFor(() => {
      expect(c.submitReaction).toHaveBeenCalledTimes(1);
    });
    expect((c.submitReaction.mock.calls[0]?.[0] as BlockTimeline).presses).toEqual([{ key: 'Space', ts: 1300 }]);
  });

  it('mounts one renderer per block: instruction → block → discard → fresh block', async () => {
    vi.restoreAllMocks();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const canvas = mockCanvas();
    const c = fakeDriver(INSTRUCTION);
    c.ackInstruction.mockImplementation(() => {
      c.step = REACTION;
    });
    c.discardBlock.mockImplementation(() => {
      c.step = { ...REACTION, L: 1 };
      return Promise.resolve(RESTARTED);
    });
    await renderSession(c);
    await press('Enter');
    await nextTask();
    expect(canvas.contexts()).toBe(1);
    frames.run(1000);
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      await Promise.resolve();
    });
    await nextTask();
    await press('Enter');
    await nextTask();
    expect(canvas.contexts()).toBe(2);
  });

  it('after two drawing failures in a row the notice also offers to end the session', async () => {
    vi.restoreAllMocks();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    mockCanvas({
      arc: () => {
        throw new Error('draw failed');
      },
    });
    const c = fakeDriver(REACTION);
    c.discardBlock.mockImplementation(() => {
      c.step = { ...REACTION };
      return Promise.resolve(RESTARTED);
    });
    const { onExit } = await renderSession(c);
    const fail = async (): Promise<void> => {
      frames.run(1000);
      frames.run(1100);
      await act(async () => {
        await Promise.resolve();
      });
      await screen.findByText('Ошибка отрисовки. Блок будет повторён.');
      await nextTask();
    };
    await fail();
    expect(document.querySelector('[data-screen="notice"]')?.getAttribute('data-reason')).toBe('error');
    expect(screen.queryByRole('button', { name: 'Завершить сессию' })).toBeNull();
    await click('Дальше (Enter)');
    await fail();
    expect(actionOf('Завершить сессию')).toBe('exit');
    await click('Завершить сессию');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('the Enter that starts the block is not a press', async () => {
    const enterBlock: StepOf<'reaction_block'> = {
      ...REACTION,
      keys: ['Enter'],
      specs: [{ ...TRIAL, expected: { kind: 'press', key: 'Enter' } }],
    };
    const c = fakeDriver(INSTRUCTION);
    c.ackInstruction.mockImplementation(() => {
      c.step = enterBlock;
    });
    await renderSession(c);
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
      // The same key still bouncing before the block has started.
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
      await Promise.resolve();
    });
    await nextTask();
    frames.run(1000);
    frames.run(1100);
    frames.run(1600);
    frames.run(1950);
    await waitFor(() => {
      expect(c.submitReaction).toHaveBeenCalledTimes(1);
    });
    expect((c.submitReaction.mock.calls[0]?.[0] as BlockTimeline).presses).toEqual([]);
  });

  it('focus loss discards the block, explains, and Enter plays a fresh one', async () => {
    const c = fakeDriver(REACTION);
    const fresh = { ...REACTION, L: 1 };
    c.discardBlock.mockImplementation(() => {
      c.step = fresh;
      return Promise.resolve(RESTARTED);
    });
    await renderSession(c);
    frames.run(1000);
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      await Promise.resolve();
    });
    expect(c.discardBlock).toHaveBeenCalledWith('focus_lost', 0);
    expect(screen.getByText('Окно потеряло фокус. Блок будет повторён.')).toBeTruthy();
    expect(shownScreen()).toBe('notice');
    expect(document.querySelector('[data-screen="notice"]')?.getAttribute('data-reason')).toBe('focus');
    expect(document.querySelector('canvas')).toBeNull();
    await nextTask();
    await press('Enter');
    expect(screen.queryByText(/потеряло фокус/)).toBeNull();
    expect(document.querySelector('canvas')).toBeTruthy();
    await finishBlock();
    await waitFor(() => {
      expect(c.submitReaction).toHaveBeenCalledTimes(1);
    });
  });

  it('Escape on the notice opens the pause menu without discarding again', async () => {
    const c = fakeDriver(REACTION);
    await renderSession(c);
    frames.run(1000);
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      await Promise.resolve();
    });
    await nextTask();
    await press('Escape');
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    expect(screen.queryByText(/Блок прерван/)).toBeNull();
    expect(c.discardBlock).toHaveBeenCalledTimes(1);
    await click('Продолжить');
    expect(document.querySelector('canvas')).toBeTruthy();
  });

  it('a renderer failure discards the block with error, logs it and explains', async () => {
    vi.restoreAllMocks();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    mockCanvas({
      arc: () => {
        throw new Error('draw failed');
      },
    });
    const c = fakeDriver(REACTION);
    const { repo } = await renderSession(c);
    frames.run(1000);
    frames.run(1100);
    await act(async () => {
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(c.discardBlock).toHaveBeenCalledWith('error', 1);
    });
    expect(screen.getByText('Ошибка отрисовки. Блок будет повторён.')).toBeTruthy();
    await waitFor(async () => {
      expect((await repo.listLog(10)).map((l) => [l.level, l.message])).toContainEqual(['error', 'Ошибка отрисовки: draw failed']);
    });
  });

  it('Escape pauses: the block is discarded and the menu offers a restart or the end', async () => {
    const c = fakeDriver(REACTION);
    c.discardBlock.mockImplementation(() => {
      c.step = { ...REACTION, L: 1 };
      return Promise.resolve(RESTARTED);
    });
    const { onExit, platform } = await renderSession(c);
    frames.run(1000);
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledWith('user', 0);
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    expect(screen.getByText('Блок прерван в начале — не засчитан.')).toBeTruthy();
    expect(screen.getByText('Сохранённые результаты не пропадут.')).toBeTruthy();
    expect(shownScreen()).toBe('pause');
    expect(actionOf('Продолжить блок заново')).toBe('primary');
    expect(actionOf('Завершить сессию')).toBe('exit');
    // Escape in the menu does nothing: going on takes Enter or a click.
    await press('Escape');
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    expect(c.discardBlock).toHaveBeenCalledTimes(1);
    await click('Продолжить блок заново');
    expect(document.querySelector('canvas')).toBeTruthy();
    frames.run(2000);
    await press('Escape');
    await click('Завершить сессию');
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(platform.fullscreen.at(-1)).toBe(false);
  });

  it('memory_block renders MemoryView and Escape pauses with a discard', async () => {
    const c = fakeDriver(MEMORY);
    c.discardBlock.mockImplementation(() => {
      c.step = { ...MEMORY };
      return Promise.resolve(RESTARTED);
    });
    await renderSession(c);
    expect(document.querySelector('.memory canvas')).toBeTruthy();
    frames.run(1000);
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledWith('user', 0);
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    expect(screen.getByText('Блок прерван в начале — не засчитан.')).toBeTruthy();
    expect(document.querySelector('.memory')).toBeNull();
    await click('Продолжить блок заново');
    expect(document.querySelector('.memory canvas')).toBeTruthy();
  });

  it('a card whose sound could not play: submitMemory hears audioPlayed false (T-R67)', async () => {
    const audio: AudioOut = {
      available: true,
      unlock: () => Promise.resolve(),
      setVolume: vi.fn<AudioOut['setVolume']>(),
      // The sound cannot be built: no card starts it.
      prepare: vi.fn<AudioOut['prepare']>(() => null),
      hold: vi.fn<AudioOut['hold']>(() => () => undefined),
    };
    const c = fakeDriver(CARD);
    await renderSession(c, { audio });
    for (let ts = 0; ts <= 7000 && document.querySelector('.memory-response') === null; ts += 50) {
      frames.run(ts);
      await act(async () => {
        await Promise.resolve();
      });
    }
    expect(document.querySelector('.memory-response')).toBeTruthy();
    await nextTask();
    for (const d of CARD.trials[0]?.items ?? []) await press(d);
    await press('Enter');
    await waitFor(() => {
      expect(c.submitMemory).toHaveBeenCalledTimes(1);
    });
    expect(c.submitMemory.mock.calls[0]?.[1]).toBe(false);
  });

  it('memory answers go to submitMemory; focus loss discards the memory block', async () => {
    const c = fakeDriver(MEMORY);
    await renderSession(c);
    for (let ts = 0; ts <= 1200; ts += 50) {
      frames.run(ts);
      await act(async () => {
        await Promise.resolve();
      });
    }
    expect(document.querySelector('.memory-response')).toBeTruthy();
    // Not in e2e mode: the answer is not exposed.
    expect(document.querySelector('.memory-response')?.hasAttribute('data-e2e-answer')).toBe(false);
    await nextTask();
    await press('4');
    await press('7');
    await press('Enter');
    await waitFor(() => {
      expect(c.submitMemory).toHaveBeenCalledTimes(1);
    });
    expect(c.submitMemory.mock.calls[0]?.[0].map((a) => a.given)).toEqual([['4', '7']]);

    cleanup();
    const lost = fakeDriver(MEMORY);
    await renderSession(lost);
    frames.run(0);
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      await Promise.resolve();
    });
    expect(lost.discardBlock).toHaveBeenCalledWith('focus_lost', 0);
    expect(screen.getByText('Окно потеряло фокус. Блок будет повторён.')).toBeTruthy();
  });

  it('Escape on a table discards it too; on other steps it only pauses', async () => {
    const c = fakeDriver(TABLE);
    await renderSession(c);
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledWith('user', 0);
    await click('Продолжить блок заново');

    cleanup();
    const s = fakeDriver(RESULT);
    await renderSession(s);
    await press('Escape');
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    await click('Продолжить');
    expect(s.discardBlock).not.toHaveBeenCalled();
    expect(screen.getByText(wholeText('280 мс · обычно 284 мс'))).toBeTruthy();
  });
});

describe('Session: Esc after 30 % and the diagnostic restart (F11)', () => {
  const DIAGNOSTIC: SessionPlan = { ...PLAN, kind: 'diagnostic' };
  const HINT = 'Перезапуск уже использован — доведи задание до конца.';

  it('Esc in a table at 50 % in training: the pause says it counts as 0, «Продолжить» goes on to the next block', async () => {
    const c = fakeDriver(TABLE);
    const next = { ...TABLE, seed: 2 };
    // The outcome carries the share the view reported (T-R57).
    c.discardBlock.mockImplementation((_reason, progress) => {
      c.step = next;
      return Promise.resolve({ kind: 'counted', progress, lBefore: 12.5, lAfter: 10.5, levelMoves: true, series: false });
    });
    await renderSession(c);
    frames.run(5000);
    // Two of the four cells found: the share the controller gets.
    const grid = screen.getByRole('group', { name: 'Таблица' });
    for (const value of ['1', '2']) {
      const cell = within(grid).getByText(value);
      fireEvent(cell, stamped(createEvent.mouseDown(cell, { button: 0 }), 6000));
    }
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledWith('user', 0.5);
    expect(screen.getByRole('heading', { name: 'Пауза' })).toBeTruthy();
    expect(screen.getByText('Блок прерван на 50 % — засчитан как 0, уровень 12,5 → 10,5.')).toBeTruthy();
    expect(screen.getByText('Сохранённые результаты не пропадут.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Продолжить блок заново' })).toBeNull();
    await click('Продолжить');
    expect(screen.getByRole('group', { name: 'Таблица' })).toBeTruthy();
    expect(c.discardBlock).toHaveBeenCalledTimes(1);
  });

  it('a counted Esc whose save fails shows the save error, not the level change that may never happen (T-R57)', async () => {
    const c = fakeDriver(TABLE);
    c.discardBlock.mockImplementation((_reason, progress) => {
      c.step = { kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: true, what: 'block' };
      return Promise.resolve({ kind: 'counted', progress, lBefore: 5, lAfter: 3, levelMoves: true, series: false });
    });
    await renderSession(c);
    frames.run(5000);
    const grid = screen.getByRole('group', { name: 'Таблица' });
    for (const value of ['1', '2']) {
      const cell = within(grid).getByText(value);
      fireEvent(cell, stamped(createEvent.mouseDown(cell, { button: 0 }), 6000));
    }
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledWith('user', 0.5);
    expect(screen.getByText('Не удалось сохранить результаты.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
    expect(screen.queryByText(/засчитан как 0/)).toBeNull();
  });

  it('Escape while a controller call runs leaves a reaction block running: it is never stopped without a restart (T-R57)', async () => {
    const c = fakeDriver(RESULT);
    let finish: () => void = () => undefined;
    // The next block is on screen while «Дальше» is still being handled.
    c.continueAfterResult.mockImplementation(() => {
      c.step = REACTION;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    await renderSession(c);
    await click('Дальше (Enter)');
    expect(document.querySelector('canvas')).toBeTruthy();
    frames.run(1000);
    await press('Escape');
    expect(c.discardBlock).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
    // The block runs on and ends as usual.
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    frames.run(1100);
    fireEvent(window, stamped(createEvent.keyDown(window, { code: 'Space', key: ' ' }), 1300));
    frames.run(1316);
    frames.run(1650);
    await waitFor(() => {
      expect(c.submitReaction).toHaveBeenCalledTimes(1);
    });
  });

  it('Esc in the number series of a check sends the answers given so far; its restart notice follows', async () => {
    const two: StepOf<'numseries_block'> = { ...SERIES, items: [SERIES.items[0] as TimedSeriesItem, { ...(SERIES.items[0] as TimedSeriesItem), id: 'arith:2' }] };
    const c = fakeDriver(two);
    c.discardBlock.mockImplementation(() => {
      c.step = { kind: 'notice', module: 'numseries', text: DIAGNOSTIC_RESTART_NOTICE };
      return Promise.resolve(RESTARTED);
    });
    await renderSession(c, { plan: DIAGNOSTIC });
    const input = screen.getByRole('textbox', { name: 'Ответ' });
    fireEvent.change(input, { target: { value: '11' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledWith('user', 0.5, [expect.objectContaining({ itemId: 'arith:1', given: 11 })]);
    expect(shownScreen()).toBe('notice');
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
  });

  it('the first Esc of a diagnostic task goes straight to the restart notice, without the pause', async () => {
    const c = fakeDriver(REACTION);
    c.discardBlock.mockImplementation(() => {
      c.step = { kind: 'notice', module: 'pzmr', text: 'Блок перезапущен. В диагностике это можно сделать один раз за задание.' };
      c.escAllowed = false;
      return Promise.resolve(RESTARTED);
    });
    await renderSession(c, { plan: DIAGNOSTIC });
    frames.run(1000);
    await press('Escape');
    expect(c.discardBlock).toHaveBeenCalledWith('user', 0);
    expect(screen.getByRole('heading', { name: 'Повтор блока' })).toBeTruthy();
    expect(screen.getByText('Блок перезапущен. В диагностике это можно сделать один раз за задание.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
  });

  it('in a diagnostic after the restart was used: the hint, no pause, the block goes on (tables, memory, series)', async () => {
    for (const step of [TABLE, MEMORY, SERIES]) {
      const c = fakeDriver(step);
      c.escAllowed = false;
      await renderSession(c, { plan: DIAGNOSTIC });
      await press('Escape');
      expect(screen.getByText(HINT)).toBeTruthy();
      expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
      expect(c.discardBlock).not.toHaveBeenCalled();
      // The block view stays on screen; the hint comes after it.
      expect(document.querySelector('.session')?.firstElementChild?.classList.contains('session-hint')).toBe(false);
      cleanup();
    }
  });

  it('in a diagnostic reaction block after the restart was used: the hint over the running block', async () => {
    const c = fakeDriver(REACTION);
    c.escAllowed = false;
    await renderSession(c, { plan: DIAGNOSTIC });
    frames.run(1000);
    await press('Escape');
    expect(screen.getByText(HINT)).toBeTruthy();
    expect(c.discardBlock).not.toHaveBeenCalled();
    expect(document.querySelector('canvas')).toBeTruthy();
    frames.run(1100);
    fireEvent(window, stamped(createEvent.keyDown(window, { code: 'Space', key: ' ' }), 1300));
    frames.run(1316);
    frames.run(1650);
    await waitFor(() => {
      expect(c.submitReaction).toHaveBeenCalledTimes(1);
    });
  });

  it('a refused Esc (the controller had the last word) shows the hint too', async () => {
    const c = fakeDriver(TABLE);
    c.discardBlock.mockImplementation(() => Promise.resolve({ kind: 'refused' }));
    await renderSession(c, { plan: DIAGNOSTIC });
    await press('Escape');
    expect(screen.getByText(HINT)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
  });
});

describe('Session save errors and failures', () => {
  it('save_error that cannot be skipped offers «Повторить» and «Завершить сессию»', async () => {
    const c = fakeDriver({ kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: false, what: 'session_start' });
    c.retrySave.mockImplementation(() => {
      c.step = CARD_DONE;
      return Promise.resolve();
    });
    await renderSession(c);
    expect(screen.queryByRole('button', { name: 'Пропустить этот блок' })).toBeNull();
    await press('Escape');
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
    await click('Повторить');
    expect(c.retrySave).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'Готово · 15 минут' })).toBeTruthy();
  });

  it('history_error offers «Повторить» and «На главную»; Escape opens no pause (T-R78)', async () => {
    const c = fakeDriver({ kind: 'history_error' });
    c.retryHistory.mockImplementation(() => {
      c.step = INSTRUCTION;
      return Promise.resolve();
    });
    const { onExit } = await renderSession(c);
    expect(screen.getByRole('heading', { name: 'Ошибка чтения' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Не удалось прочитать историю тренировок. Данные не изменены.');
    await press('Escape');
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
    await click('Повторить');
    expect(c.retryHistory).toHaveBeenCalledTimes(1);
    expect(screen.getByText(wholeText('Esc — пауза'))).toBeTruthy();
    expect(onExit).not.toHaveBeenCalled();
  });

  it('«На главную» on history_error leaves the session for «Сегодня», whatever `from` is (T-R78, U-R31)', async () => {
    const c = fakeDriver({ kind: 'history_error' });
    const { onExit, onHome, platform } = await renderSession(c);
    await click('На главную');
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
    expect(c.retryHistory).not.toHaveBeenCalled();
    expect(platform.fullscreen.at(-1)).toBe(false);
  });

  it('«Завершить сессию» on an unskippable save error leaves the session', async () => {
    const c = fakeDriver({ kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: false, what: 'session_start' });
    const { onExit, platform } = await renderSession(c);
    await click('Завершить сессию');
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(c.abandonPending).not.toHaveBeenCalled();
    expect(platform.fullscreen.at(-1)).toBe(false);
  });

  it.each([
    ['block', 'Пропустить этот блок', null],
    ['block_cache', 'Продолжить без обновления уровня', /Блок сохранён/],
    ['session_end', 'Завершить без сохранения итога', null],
  ] as const)('save_error of a %s offers «%s»', async (what, label, note) => {
    const c = fakeDriver({ kind: 'save_error', message: 'Не удалось сохранить результаты.', canAbandon: true, what });
    await renderSession(c);
    if (note !== null) expect(screen.getByText(note)).toBeTruthy();
    else expect(screen.queryByText(/Блок сохранён/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Завершить сессию' })).toBeNull();
    await click(label);
    expect(c.abandonPending).toHaveBeenCalledTimes(1);
  });

  it('a render error shows the fallback, logs it and leaves fullscreen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = {
      get step(): Step {
        throw new Error('нет такого шага');
      },
    } as SessionDriver;
    const { repo, platform, onExit, onHome } = await renderSession(broken);
    expect(await screen.findByText('Что-то пошло не так. Данные пройденных блоков сохранены.')).toBeTruthy();
    await waitFor(async () => {
      expect((await repo.listLog(10)).map((l) => l.message)).toContain('Сбой экрана сессии: нет такого шага');
    });
    expect(platform.fullscreen.at(-1)).toBe(false);
    expect(shownScreen()).toBe('crash');
    expect(actionOf('На главную')).toBe('primary');
    await click('На главную');
    // To «Сегодня» whatever `from` is (U-R31).
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('a render error over a signal screen: the fallback is a text screen, back in .app-chrome (spec §9.6)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let broken = false;
    const c = fakeDriver(REACTION);
    Object.defineProperty(c, 'step', {
      get: (): Step => {
        if (broken) throw new Error('нет такого шага');
        return REACTION;
      },
    });
    c.discardBlock.mockImplementation(() => {
      broken = true;
      return Promise.resolve(RESTARTED);
    });
    await renderSession(c);
    const chrome = (): boolean | undefined => document.querySelector('section.session')?.classList.contains('app-chrome');
    expect(chrome()).toBe(false);
    frames.run(1000);
    await press('Escape');
    expect(await screen.findByText('Что-то пошло не так. Данные пройденных блоков сохранены.')).toBeTruthy();
    expect(shownScreen()).toBe('crash');
    expect(chrome()).toBe(true);
  });

  it('a controller call that throws ends in the same fallback', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const c = fakeDriver(RESULT);
    c.continueAfterResult.mockRejectedValue(new Error('шаг не тот'));
    const { repo } = await renderSession(c);
    await press('Enter');
    expect(await screen.findByText('Что-то пошло не так. Данные пройденных блоков сохранены.')).toBeTruthy();
    await waitFor(async () => {
      expect((await repo.listLog(10)).map((l) => l.message)).toContain('Сбой экрана сессии: шаг не тот');
    });
  });

  it('leaves fullscreen when closed mid-session and has no e2e hooks', async () => {
    const { platform, unmount } = await renderSession(fakeDriver(INSTRUCTION));
    expect(window.__trainer).toBeUndefined();
    unmount();
    expect(platform.fullscreen).toEqual([true, false]);
  });
});

describe('Session: the mistakes of a set (spec §8.8, §3.9, task I4a)', () => {
  /** The result of a set of «Задачи» with two mistakes, tasks 1 and 2. */
  const MISTAKES = [
    mistakeView({ number: 1, task: TASK, given: '3', reason: 'wrong' }),
    mistakeView({ number: 2, task: { ...TASK, id: 't_towards:2', seed: 2 }, given: null, reason: 'timeout' }),
  ];
  const SET_RESULT: StepOf<'result'> = {
    kind: 'result',
    exercise: 'problems',
    view: { ...RESULT_VIEW, title: 'Задачи', world: 'paper', verdict: 'first', verdictText: 'Первый результат', keyLine: 'Верно 6 из 8', mistakes: MISTAKES },
    last: false,
  };

  it('«Ошибки (2)» on the result of a set opens the mistakes; «Назад», Enter and Esc come back to the same result, nothing goes on', async () => {
    const c = fakeDriver(SET_RESULT);
    await renderSession(c, { plan: SET_PLAN });
    expect(shownScreen()).toBe('result');
    for (const back of ['button', 'Enter', 'Escape'] as const) {
      await click('Ошибки (2)');
      expect(shownScreen()).toBe('mistakes');
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ошибки (2)');
      expect(document.querySelector('[data-screen="mistakes"] .who')?.textContent).toBe('Задачи');
      expect(document.querySelectorAll('.err')).toHaveLength(2);
      if (back === 'button') await click('Назад (Enter)');
      else await press(back);
      expect(shownScreen()).toBe('result');
      expect(screen.getByRole('button', { name: 'Дальше (Enter)' })).toBe(document.activeElement);
    }
    // Esc on the mistakes is «назад», never the pause; the result was not left.
    expect(screen.queryByRole('heading', { name: 'Пауза' })).toBeNull();
    expect(c.continueAfterResult).not.toHaveBeenCalled();
    await press('Enter');
    expect(c.continueAfterResult).toHaveBeenCalledTimes(1);
  });

  it('a result without mistakes has no «Ошибки» button', async () => {
    await renderSession(fakeDriver({ ...SET_RESULT, view: { ...SET_RESULT.view, mistakes: [] } }), { plan: SET_PLAN });
    expect(shownScreen()).toBe('result');
    expect(screen.queryByRole('button', { name: /^Ошибки/ })).toBeNull();
  });

  it('«Задание с ошибкой?» goes to flagItem; once stored the line replaces the link; a failed one keeps the link', async () => {
    const c = fakeDriver(SET_RESULT);
    await renderSession(c, { plan: SET_PLAN });
    await click('Ошибки (2)');
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Задание с ошибкой?' })[0] as HTMLElement);
      await Promise.resolve();
    });
    await nextTask();
    expect(c.flagItem).toHaveBeenCalledWith(MISTAKES[0]?.flagRef);
    const [first, second] = document.querySelectorAll('.err');
    expect(first?.querySelector('.flag')?.textContent).toBe('Отмечено. Это задание больше не появится.');
    expect(shownScreen()).toBe('mistakes');
    c.flagItem.mockRejectedValueOnce(new Error('диск полон'));
    await act(async () => {
      fireEvent.click(within(second as HTMLElement).getByRole('button', { name: 'Задание с ошибкой?' }));
      await Promise.resolve();
    });
    await nextTask();
    expect(within(second as HTMLElement).getByRole('button', { name: 'Задание с ошибкой?' })).toBeTruthy();
  });

  it('a task flagged before the session shows the line at once', async () => {
    const repo = new MemoryRepository();
    const ref = MISTAKES[1]?.flagRef;
    if (ref === undefined) throw new Error('a mistake');
    await repo.saveSettings({ flaggedItems: [{ ...ref, at: '2026-11-27T10:00:00.000Z', appVersion: '0.4.0' }] });
    await renderSession(fakeDriver(SET_RESULT), { plan: SET_PLAN, repo });
    await click('Ошибки (2)');
    const second = document.querySelectorAll('.err')[1];
    expect(second?.querySelector('.flag')?.textContent).toBe('Отмечено. Это задание больше не появится.');
    expect(flagKey(ref)).toBe('t_towards:2');
  });
});
