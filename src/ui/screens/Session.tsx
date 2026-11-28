import { Component, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ErrorInfo, type ReactNode, type RefObject } from 'react';
import type { Repository } from '../../data/repository';
import type { PartId } from '../../engine/dayPlan';
import { mockLimitMs, mockSlotNumbers } from '../../engine/mockPlan';
import { playsOnPaper, type SessionPlan } from '../../engine/planner';
import type { Platform } from '../../platform';
import { isBlockStep, SessionController, type SessionStartOptions } from '../../session/controller';
import { discardText, RESTART_USED_HINT, UNRELIABLE_REPLAY_NOTICE, type DiscardOutcome, type SeriesAnswer, type Step, type TaskAnswer } from '../../session/steps';
import { flagKey } from '../../session/taskSet';
import { MOCK_LABELS } from '../../session/wording/mock';
import { MISTAKES_BACK, type MistakeView } from '../../session/wording/result';
import { setPauseLine } from '../../session/wording/service';
import { e2eHooks } from '../../testing/e2eHooks';
import { useApp } from '../AppContext';
import { logEvent } from '../errorLog';
import { collectFrameTimestamps, FALLBACK_FRAME_MS } from '../frameSampler';
import { useKeyDown } from '../keys';
import { dataAction, dataScreen } from '../screenIds';
import CardDone from '../views/CardDone';
import Done from '../views/Done';
import Instruction from '../views/Instruction';
import Mistakes from '../views/Mistakes';
import MockIntro from '../views/MockIntro';
import MockResult from '../views/MockResult';
import MockView from '../views/MockView';
import MemoryView from '../views/MemoryView';
import NumSeriesView from '../views/NumSeriesView';
import { FatiguePrompt, HistoryError, Lesson, Notice, PauseMenu, SaveError } from '../views/Prompts';
import ReactionView from '../views/ReactionView';
import Rest from '../views/Rest';
import ResultCard from '../views/ResultCard';
import TableView from '../views/TableView';
import TaskSetView from '../views/TaskSetView';
import Warnings from '../views/Warnings';

/** What the session screen uses of SessionController (tests pass a double). */
export type SessionDriver = Pick<
  SessionController,
  | 'step'
  | 'ackInstruction'
  | 'submitReaction'
  | 'submitTable'
  | 'submitNumSeries'
  | 'submitMemory'
  | 'submitTaskSet'
  | 'submitMock'
  | 'continueAfterMockResult'
  | 'discardBlock'
  | 'continueAfterResult'
  | 'continueAfterRest'
  | 'answerFatigue'
  | 'retrySave'
  | 'retryHistory'
  | 'abandonPending'
  | 'ackNotice'
  | 'ackLesson'
  | 'escAllowed'
  | 'flagItem'
>;

export interface SessionProps {
  plan: SessionPlan;
  /** A card of the day: the other card while it is not done (the end of the card names it, §7.9). */
  otherCard?: PartId | null;
  /** Leaves the session for the section it was started from. */
  onExit: () => void;
  /** The way out of the three error exits — start failure, crash, history error: «Сегодня», whatever `from` is (U-R31). */
  onHome: () => void;
  /** Frame timestamps for the pre-session check; tests replace the 1-second sampler. */
  measureFrames?: (signal: AbortSignal) => Promise<number[]>;
  /** Tests pass a controller double. */
  startSession?: (o: SessionStartOptions) => Promise<SessionDriver>;
}

const CHECK_MS = 1000;
/** After this many drawing failures in a row the notice also offers to end the session. */
const RENDER_FAILURES_TO_OFFER_EXIT = 2;
const FOCUS_LOST = 'Окно потеряло фокус. Блок будет повторён.';
const RENDER_FAILED = 'Ошибка отрисовки. Блок будет повторён.';

const sampleFrames = (signal: AbortSignal): Promise<number[]> => collectFrameTimestamps(CHECK_MS, signal);
const startController = (o: SessionStartOptions): Promise<SessionDriver> => SessionController.start(o);
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The line of the pause after an Esc that stopped a block (F11) or a set (§8.7). */
function pauseLine(o: Exclude<DiscardOutcome, { kind: 'refused' }>): string {
  if (o.kind === 'set_saved' || o.kind === 'set_restarted') return setPauseLine(o);
  return discardText(o);
}

/** A stable number per step object: a block view is keyed by it, so it mounts once per block (a discard makes a new step). */
const stepIds = new WeakMap<Step, number>();
let lastStepId = 0;
function stepId(step: Step): number {
  let id = stepIds.get(step);
  if (id === undefined) {
    id = ++lastStepId;
    stepIds.set(step, id);
  }
  return id;
}

type Phase =
  | { kind: 'check' }
  | { kind: 'starting' }
  | { kind: 'running'; c: SessionDriver }
  | { kind: 'failed'; message: string };

/** The pause menu: what Escape did to the block on screen ('' when it stopped none) and whether it starts again. */
interface PauseState {
  text: string;
  restartBlock: boolean;
}

/** The share of a block or a set done and, for number series and sets, the answers so far, as its view last reported them (F11, §8.7). */
interface BlockProgress {
  step: Step;
  share: number;
  answered: readonly SeriesAnswer[] | readonly TaskAnswer[];
}

const NOT_STARTED: Omit<BlockProgress, 'step'> = { share: 0, answered: [] };

/**
 * A session in the notebook has no computer check (§8.9): nothing in it measures a reaction time. It starts the session
 * at once, a task after it mounts (a mount undone at once, as in StrictMode, starts nothing).
 */
function NoCheck({ onReady }: { onReady: (nominalFrameMs: number) => void }) {
  const ready = useEffectEvent(onReady);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => {
      if (live) ready(FALLBACK_FRAME_MS);
    });
    return () => {
      live = false;
    };
  }, []);
  return (
    <p className="screen-center" {...dataScreen('loading')}>
      Загрузка…
    </p>
  );
}

/**
 * One session: pre-session check (none in the notebook, §8.9), fullscreen, then whatever `controller.step` says, until
 * done or exit.
 *
 * Every controller call goes through `run`: one at a time, controls disabled meanwhile, the screen re-read
 * from `controller.step` afterwards. A block view is keyed by its step object, so it mounts once per block
 * and a discarded block mounts fresh. Escape on a block goes to the controller with the share of the block its view
 * reported (F11): training and free sessions pause and say whether the block was restarted for free or counted as 0;
 * a diagnostic shows its restart notice, and once a task's restart is used up the block goes on with a hint. While
 * the controller decides, a new block step is not shown, so no fresh block starts under the pause. Escape elsewhere
 * pauses. Focus loss and drawing errors discard the block and explain before a fresh one starts. Escape in a set sends
 * the share of it done and the answers so far (§8.7): the controller keeps the solved tasks, the pause says so. When
 * nothing on the new screen has focus, its heading gets it (screen readers announce the change).
 */
function SessionFlow({
  plan,
  otherCard = null,
  onExit,
  onHome,
  measureFrames = sampleFrames,
  startSession = startController,
  rootRef,
  onSignal,
}: SessionProps & { rootRef: RefObject<HTMLElement | null>; onSignal: (signal: boolean) => void }) {
  const { platform, repo, audio } = useApp();
  const hooks = e2eHooks();
  const [phase, setPhase] = useState<Phase>({ kind: 'check' });
  const [frameMs, setFrameMs] = useState(FALLBACK_FRAME_MS);
  // Bumped after every controller call: the step lives in the controller, not in React state.
  const [, setVersion] = useState(0);
  const [renderFailures, setRenderFailures] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pause, setPause] = useState<PauseState | null>(null);
  /** The block step Escape stopped, while the controller decides what happens to it. */
  const [discarding, setDiscarding] = useState<Step | null>(null);
  /** The block on which Escape found the diagnostic restart used up: the hint shows while it runs. */
  const [hintStep, setHintStep] = useState<Step | null>(null);
  const progress = useRef<BlockProgress | null>(null);
  /** The result whose mistakes are on screen (§8.8): a screen of its own over that result, not a step of the controller. */
  const [mistakesOf, setMistakesOf] = useState<Step | null>(null);
  /** The tasks flagged «Задание с ошибкой?» (flagKey): those of the settings at start, then each one stored here. */
  const [flagged, setFlagged] = useState<ReadonlySet<string>>(() => new Set());
  const [crash, setCrash] = useState<Error | null>(null);
  const busyRef = useRef(false);
  const live = useRef(true);
  /** The saved stress volume, 0..100; read with the other settings when the session starts. */
  const stressVolume = useRef(0);

  const fullscreen = useCallback(
    (on: boolean): void => {
      platform.setFullscreen(on).catch((e: unknown) => logEvent(repo, 'warn', `Полноэкранный режим: ${errorText(e)}`));
    },
    [platform, repo],
  );

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      fullscreen(false);
    };
  }, [fullscreen]);

  // The sound stays awake while the session screen is open: no suspend inside a timed block, and every block with
  // sound finds the context running after the first unlock (W2-R39). It sleeps again once the screen closes.
  useEffect(() => audio.hold(), [audio]);

  const step = phase.kind === 'running' ? phase.c.step : null;
  const stepKind = step?.kind ?? null;

  useEffect(() => {
    if (stepKind === 'done') fullscreen(false);
  }, [stepKind, fullscreen]);

  // A free session has no end screen: once it is done (after «Готово» on its last result, §7.9) it leaves for the
  // section it was started from (fullscreen is off from the effect above). «Как на тесте» ends on «На главную» (§8.8):
  // «Сегодня», wherever it was started. Once only, whatever re-renders.
  const leaves = step?.kind === 'done' && step.view.kind === 'none';
  const left = useRef(false);
  const homeAfter = useRef(false);
  useEffect(() => {
    if (!leaves || left.current) return;
    left.current = true;
    if (homeAfter.current) onHome();
    else onExit();
  }, [leaves, onExit, onHome]);

  // After every render: if focus is not on something inside the session screen, put it on the heading.
  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && root.contains(active)) return;
    root.querySelector<HTMLElement>('h2[tabindex="-1"]')?.focus();
  });

  // Whether a signal screen is on display (U-R30): the session window renders .app-chrome from it. Told from a layout
  // effect, so the class is gone before the paint, and before the block's runner starts (a task after its view mounts).
  // When the flow goes (a render error), the fallback screen is a text screen again.
  const signal = step !== null && isBlockStep(step) && notice === null && pause === null && (discarding === null || step === discarding);
  useLayoutEffect(() => {
    onSignal(signal);
    return () => {
      onSignal(false);
    };
  }, [signal, onSignal]);

  const exit = (): void => {
    fullscreen(false);
    onExit();
  };

  const home = (): void => {
    fullscreen(false);
    onHome();
  };

  const begin = (nominalFrameMs: number): void => {
    setFrameMs(nominalFrameMs);
    setPhase({ kind: 'starting' });
    fullscreen(true);
    void (async () => {
      try {
        const [settings, appVersion] = await Promise.all([repo.getSettings(), platform.appVersion()]);
        stressVolume.current = settings.stressVolume;
        setFlagged(new Set(settings.flaggedItems.map(flagKey)));
        const c = await startSession({
          repo,
          plan,
          otherCard,
          layout: settings.layout,
          now: () => new Date(),
          appVersion,
          scale: hooks.scale,
          lessonsSeen: settings.lessonsSeen,
          flaggedItems: settings.flaggedItems,
        });
        if (live.current) setPhase({ kind: 'running', c });
      } catch (e) {
        fullscreen(false);
        void logEvent(repo, 'error', `Не удалось начать сессию: ${errorText(e)}`);
        if (live.current) setPhase({ kind: 'failed', message: errorText(e) });
      }
    })();
  };

  /**
   * One controller call at a time; afterwards the screen follows `controller.step`. `fn` starts at once, inside the
   * caller's key or click handler (the instruction's audio unlock relies on it, M4).
   */
  const run = (fn: (c: SessionDriver) => void | Promise<void>): void => {
    if (phase.kind !== 'running' || busyRef.current) return;
    const { c } = phase;
    busyRef.current = true;
    setBusy(true);
    void (async () => {
      try {
        await fn(c);
      } catch (e) {
        setCrash(e instanceof Error ? e : new Error(String(e)));
      } finally {
        busyRef.current = false;
        setBusy(false);
        setVersion((v) => v + 1);
      }
    })();
  };

  /**
   * Starts the next part from the screen before it (the instruction, the rest): the saved volume, the controller call,
   * then, still inside the key press or click (the moment the browser lets the audio context start), the unlock — only
   * for a part with sound: a session without sound never creates an audio context (M4). A 3×3 card with sound is one
   * too (F13).
   */
  const startPart = (go: (c: SessionDriver) => void | Promise<void>): void => {
    audio.setVolume(stressVolume.current / 100);
    run((c) => {
      const started = go(c);
      const next = c.step;
      const sound = next.kind === 'reaction_block' ? next.layers.audio : next.kind === 'memory_block' ? next.audio : null;
      if (sound !== null) void audio.unlock();
      return started;
    });
  };

  /** What the view of `s` reported last; nothing yet: none of it done. */
  const progressOf = (s: Step): Omit<BlockProgress, 'step'> => {
    const p = progress.current;
    return p !== null && p.step === s ? p : NOT_STARTED;
  };

  const escAllowed = phase.kind === 'running' && phase.c.escAllowed;

  /** Escape on the running block or set `s`, `share` of it done; number series and sets also send the answers so far (F11, §8.7). */
  const escapeBlock = (s: Step, share: number, answered?: readonly SeriesAnswer[] | readonly TaskAnswer[]): void => {
    if (!escAllowed) {
      setHintStep(s);
      return;
    }
    // Another call is running: run() would drop this one, and the stopped block would never be let go.
    if (busyRef.current) return;
    setDiscarding(s);
    run(async (c) => {
      try {
        const o = await (answered === undefined ? c.discardBlock('user', share) : c.discardBlock('user', share, answered));
        if (o.kind === 'refused') setHintStep(s);
        // A diagnostic's restart notice is the controller's next step. A counted block whose save failed has not moved
        // the level yet (skipping the save leaves it): the save error speaks, not the pause (T-R57).
        else if (plan.kind !== 'diagnostic' && c.step.kind !== 'save_error') setPause({ text: pauseLine(o), restartBlock: o.kind === 'restarted' });
      } finally {
        setDiscarding(null);
      }
    });
  };

  const discardFree = (reason: 'focus_lost' | 'error', share: number): void => {
    run(async (c) => {
      await c.discardBlock(reason, share);
    });
  };

  // A running reaction block handles Escape itself, unless its diagnostic restart is used up (the hint is shown from
  // here); a save error must be resolved first, and a history read error offers its own way home.
  // The mistakes screen takes Escape itself: back to its result (§8.13). The test asks «Прервать?» itself (§5.3), and its
  // result has nothing to pause: the test is over, and leaving before «На главную» would leave the session unfinished.
  const mistakesShown = step !== null && (step.kind === 'result' || step.kind === 'mock_result') && mistakesOf === step;
  const escapeListens =
    step !== null &&
    !mistakesShown &&
    step.kind !== 'mock_block' &&
    step.kind !== 'mock_result' &&
    pause === null &&
    !busy &&
    (notice !== null ||
      (step.kind !== 'save_error' && step.kind !== 'history_error' && step.kind !== 'done' && (step.kind !== 'reaction_block' || !escAllowed)));
  useKeyDown((e) => {
    if (e.key !== 'Escape' || step === null) return;
    e.preventDefault();
    if (notice !== null) {
      // The block after the notice has not started yet: nothing to discard.
      setNotice(null);
      setPause({ text: '', restartBlock: false });
    } else if (isBlockStep(step) || step.kind === 'task_set') {
      const p = progressOf(step);
      escapeBlock(step, p.share, step.kind === 'numseries_block' || step.kind === 'task_set' ? p.answered : undefined);
    } else setPause({ text: '', restartBlock: false });
  }, escapeListens);

  /**
   * «Задание с ошибкой?» (§3.9): not a step, so it runs beside the controller's calls; the line replaces the link once
   * the flag is stored. A failed write is logged by the controller and keeps the link, so it can be pressed again.
   */
  const flagTask = (ref: MistakeView['flagRef']): void => {
    if (phase.kind !== 'running') return;
    phase.c.flagItem(ref).then(
      () => {
        if (live.current) setFlagged((keys) => new Set([...keys, flagKey(ref)]));
      },
      () => undefined,
    );
  };

  if (crash !== null) throw crash;

  switch (phase.kind) {
    case 'check':
      // «Как на тесте» starts from its own screen (§8.9), with the numbers of the test that will be played.
      if (plan.kind === 'mock') {
        return (
          <MockIntro
            tasks={mockSlotNumbers(hooks.scale).length}
            limitMs={mockLimitMs(hooks.scale)}
            onStart={() => {
              begin(FALLBACK_FRAME_MS);
            }}
            onBack={exit}
          />
        );
      }
      return playsOnPaper(plan) ? <NoCheck onReady={begin} /> : <Warnings measureFrames={measureFrames} onReady={begin} onBack={exit} />;
    case 'starting':
      return <p className="screen-center" {...dataScreen('loading')}>Загрузка…</p>;
    case 'failed':
      return (
        <div className="screen-center" {...dataScreen('start-failed')}>
          <p role="alert">Не удалось начать сессию: {phase.message}</p>
          <div className="actions">
            <button type="button" {...dataAction('primary')} autoFocus onClick={home}>
              На главную
            </button>
          </div>
        </div>
      );
    case 'running':
      break;
  }

  if (step === null) return null;
  if (notice !== null) {
    return (
      <Notice
        text={notice}
        reason={notice === FOCUS_LOST ? 'focus' : 'error'}
        onContinue={() => {
          setNotice(null);
        }}
        onExit={renderFailures >= RENDER_FAILURES_TO_OFFER_EXIT ? exit : undefined}
      />
    );
  }
  if (pause !== null) {
    return (
      <PauseMenu
        text={pause.text}
        restartBlock={pause.restartBlock}
        onResume={() => {
          setPause(null);
        }}
        onExit={exit}
      />
    );
  }
  // The controller has moved past the stopped block: what follows waits for the pause (or the notice) to be set.
  if (discarding !== null && step !== discarding) return null;
  const hint =
    hintStep === step ? (
      <p className="session-hint" role="status">
        {RESTART_USED_HINT}
      </p>
    ) : null;

  switch (step.kind) {
    case 'instruction':
      return (
        <Instruction
          view={step.view}
          onStart={() => {
            startPart((c) => {
              c.ackInstruction();
            });
          }}
        />
      );
    case 'rest':
      return (
        <Rest
          exercise={step.module}
          part={step.part}
          of={step.of}
          line={step.line}
          busy={busy}
          onContinue={() => {
            startPart((c) => c.continueAfterRest());
          }}
        />
      );
    case 'reaction_block':
      return (
        <>
          <ReactionView
            key={stepId(step)}
            step={step}
            nominalFrameMs={frameMs}
            // The view stops its runner before this screen decides: it may only when the stop can be handled now, so a
            // stopped block is always restarted or counted (a refused Esc or a busy screen never leaves it dead, T-R57).
            canStop={() => phase.c.escAllowed && !busyRef.current}
            onDone={(timeline) => {
              setRenderFailures(0);
              run((c) => c.submitReaction(timeline));
            }}
            onAbort={(reason, share) => {
              if (reason === 'user') {
                escapeBlock(step, share);
                return;
              }
              setNotice(FOCUS_LOST);
              discardFree('focus_lost', share);
            }}
            onError={(e, share) => {
              void logEvent(repo, 'error', `Ошибка отрисовки: ${errorText(e)}`, e instanceof Error ? (e.stack ?? '') : '');
              setRenderFailures((n) => n + 1);
              setNotice(RENDER_FAILED);
              discardFree('error', share);
            }}
          />
          {hint}
        </>
      );
    case 'table_block':
      return (
        <>
          <TableView
            key={stepId(step)}
            step={step}
            busy={busy}
            onProgress={(share) => {
              progress.current = { step, share, answered: [] };
            }}
            onSubmit={(r) => {
              run((c) => c.submitTable(r));
            }}
          />
          {hint}
        </>
      );
    case 'numseries_block':
      return (
        <>
          <NumSeriesView
            key={stepId(step)}
            step={step}
            exposeAnswer={hooks.enabled}
            busy={busy}
            onProgress={(share, answered) => {
              progress.current = { step, share, answered };
            }}
            onSubmit={(answers) => {
              run((c) => c.submitNumSeries(answers));
            }}
          />
          {hint}
        </>
      );
    case 'memory_block':
      return (
        <>
          <MemoryView
            key={stepId(step)}
            step={step}
            exposeAnswer={hooks.enabled}
            busy={busy}
            onProgress={(share) => {
              progress.current = { step, share, answered: [] };
            }}
            onSubmit={(answers, audioPlayed) => {
              run((c) => c.submitMemory(answers, audioPlayed));
            }}
            onFocusLost={() => {
              setNotice(FOCUS_LOST);
              discardFree('focus_lost', progressOf(step).share);
            }}
          />
          {hint}
        </>
      );
    case 'result':
      if (mistakesShown) {
        return (
          <Mistakes
            title={step.view.title}
            items={step.view.mistakes}
            flagged={flagged}
            onFlag={flagTask}
            backLabel={MISTAKES_BACK}
            onBack={() => {
              setMistakesOf(null);
            }}
          />
        );
      }
      return (
        <ResultCard
          exercise={step.exercise}
          view={step.view}
          primaryLabel={step.last ? 'Готово' : 'Дальше'}
          busy={busy}
          onContinue={() => {
            run((c) => c.continueAfterResult());
          }}
          onMistakes={() => {
            setMistakesOf(step);
          }}
        />
      );
    case 'task_set':
      return (
        <TaskSetView
          key={stepId(step)}
          step={step}
          exposeAnswer={hooks.enabled}
          busy={busy}
          onProgress={(share, answered) => {
            progress.current = { step, share, answered };
          }}
          onSubmit={(answers) => {
            // The «Верно» timer of the last task may fire after an Esc saved the whole set: the step is gone, so are its answers.
            if (discarding !== null || phase.c.step !== step) return;
            run((c) => c.submitTaskSet(answers));
          }}
        />
      );
    case 'mock_block':
      return (
        <MockView
          key={stepId(step)}
          step={step}
          exposeAnswer={hooks.enabled}
          busy={busy}
          onSubmit={(answers, usedMs) => {
            run((c) => c.submitMock(answers, usedMs));
          }}
          // «Прервать»: nothing of the test is stored, only its session row stays; the weekly test stays due (§5.3).
          onAbort={exit}
        />
      );
    case 'mock_result': {
      // «На главную» from the result or from its mistakes: the session ends, then «Сегодня» (§8.8).
      const home = (): void => {
        homeAfter.current = true;
        run((c) => c.continueAfterMockResult());
      };
      if (mistakesShown) {
        return (
          <Mistakes
            title={step.view.title}
            items={step.view.mistakes}
            flagged={flagged}
            onFlag={flagTask}
            backLabel={MOCK_LABELS.home}
            onBack={home}
            onEscape={() => {
              setMistakesOf(null);
            }}
          />
        );
      }
      return (
        <MockResult
          view={step.view}
          onMistakes={() => {
            setMistakesOf(step);
          }}
          onHome={home}
        />
      );
    }
    case 'lesson':
      return (
        <Lesson
          lines={step.lines}
          onContinue={() => {
            run((c) => {
              c.ackLesson();
            });
          }}
        />
      );
    case 'notice':
      return (
        <Notice
          title="Повтор блока"
          text={step.text}
          reason={step.text === UNRELIABLE_REPLAY_NOTICE ? 'timing' : 'restart'}
          onContinue={() => {
            run((c) => {
              c.ackNotice();
            });
          }}
        />
      );
    case 'fatigue_prompt':
      return (
        <FatiguePrompt
          busy={busy}
          onAnswer={(stop) => {
            run((c) => c.answerFatigue(stop));
          }}
        />
      );
    case 'save_error':
      return (
        <SaveError
          message={step.message}
          canAbandon={step.canAbandon}
          what={step.what}
          busy={busy}
          onExit={exit}
          onRetry={() => {
            run((c) => c.retrySave());
          }}
          onAbandon={() => {
            run((c) => c.abandonPending());
          }}
        />
      );
    case 'history_error':
      return (
        <HistoryError
          busy={busy}
          onExit={home}
          onRetry={() => {
            run((c) => c.retryHistory());
          }}
        />
      );
    case 'done':
      switch (step.view.kind) {
        case 'card':
          return <CardDone view={step.view.view} onHome={exit} />;
        case 'check':
          return <Done legacy={step.view.legacy} onHome={exit} />;
        case 'none':
          return null;
      }
  }
}

interface BoundaryProps {
  repo: Repository;
  platform: Platform;
  /** «На главную» of the fallback: «Сегодня» (U-R31). */
  onHome: () => void;
  children: ReactNode;
}

/** A render error ends the session screen: logged, fullscreen off, a way home. Stored blocks stay stored. */
class SessionBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    const e = error instanceof Error ? error : new Error(String(error));
    void logEvent(this.props.repo, 'error', `Сбой экрана сессии: ${e.message}`, `${e.stack ?? ''}\n${info.componentStack ?? ''}`);
    this.props.platform.setFullscreen(false).catch(() => undefined);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="screen-center" {...dataScreen('crash')}>
        <p role="alert">Что-то пошло не так. Данные пройденных блоков сохранены.</p>
        <div className="actions">
          <button type="button" className="primary" {...dataAction('primary')} autoFocus onClick={this.props.onHome}>
            На главную
          </button>
        </div>
      </div>
    );
  }
}

/** The session screen (fills the window); `onExit` goes back where it was started, `onHome` to «Сегодня». */
export default function Session(props: SessionProps) {
  const { platform, repo } = useApp();
  const root = useRef<HTMLElement>(null);
  // The new screens' rules apply inside .app-chrome only: the session window carries the class on its text screens (it
  // opens on one, the check) and not while a signal screen is on display, so none of them reaches that screen (§9.6).
  const [signal, setSignal] = useState(false);
  return (
    <section className={signal ? 'session' : 'session app-chrome'} aria-label="Сессия" ref={root}>
      <SessionBoundary repo={repo} platform={platform} onHome={props.onHome}>
        <SessionFlow {...props} rootRef={root} onSignal={setSignal} />
      </SessionBoundary>
    </section>
  );
}
