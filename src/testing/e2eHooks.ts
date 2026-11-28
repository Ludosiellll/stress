import type { Expected, TrialCond, TrialResult, TrialSpec } from '../engine/reaction/types';
import { isPatternId, type PatternId, type ReactionModuleId } from '../engine/types';
import type { FrameClock } from '../runtime/frameClock';
import type { StimulusRenderer } from '../runtime/reactionRunner';

/**
 * Hooks for the Playwright tests (Task 17), active only with `?e2e=1` in the address. Then
 * `window.__trainer` lets a test follow the stimuli and read the last block's results, `&scale=0.02`
 * shrinks segment budgets and block sizes, `&probe=pzmr` opens the timing probe instead of the app, and
 * `&probe=gallery:{name}` one screen of the screen gallery (src/testing/ScreenGallery.tsx), and
 * `&probe=task:{pattern}:{seed}:{targetD}` the set screen with that one task (TaskProbe in the same file).
 * In normal use nothing is exposed and every call is a no-op.
 */

/** Timing probes a test can open with `&probe=`. */
export type ProbeId = 'pzmr';

export interface StimulusEvent {
  module: ReactionModuleId;
  expected: Expected;
  /** Frame timestamp of the stimulus onset (performance.now() time base). */
  onset: number;
  /** The trial's condition (e.g. `noisy`), for modules that compare two kinds of trials. */
  cond?: TrialCond;
}

/** The task of the set probe: a generator's pattern, seed and target; a bank's pattern and record (seed). */
export interface TaskProbeId {
  pattern: PatternId;
  seed: number;
  targetD: number;
}

/** `window.__trainer`. */
export interface TrainerApi {
  readonly scale: number;
  onStimulus(cb: (e: StimulusEvent) => void): void;
  /** resolveBlock results of the last finished reaction block; null before the first one. */
  lastResults: TrialResult[] | null;
}

declare global {
  interface Window {
    __trainer?: TrainerApi;
  }
}

/** The part of `window` the hooks use (tests pass a plain object). */
export interface E2eHost {
  location: { search: string };
  __trainer?: TrainerApi;
}

export interface E2eHooks {
  readonly enabled: boolean;
  /** SessionController scale; 1 unless e2e mode sets `scale=`. */
  readonly scale: number;
  /** The timing probe to open instead of the app (e2e mode with `probe=pzmr`); null otherwise. */
  readonly probe: ProbeId | null;
  /** The gallery screen to open instead of the app (e2e mode with `probe=gallery:{name}`); null otherwise. */
  readonly gallery: string | null;
  /** The one task of the set probe (e2e mode with `probe=task:{pattern}:{seed}:{targetD}`); null otherwise. */
  readonly task: TaskProbeId | null;
  emitStimulus(e: StimulusEvent): void;
  setLastResults(results: TrialResult[]): void;
}

const DISABLED: E2eHooks = {
  enabled: false,
  scale: 1,
  probe: null,
  gallery: null,
  task: null,
  emitStimulus: () => undefined,
  setLastResults: () => undefined,
};

let active: E2eHooks = DISABLED;

const GALLERY_PREFIX = 'gallery:';

/** The name after `gallery:`; null without one. */
function parseGallery(raw: string | null): string | null {
  if (raw?.startsWith(GALLERY_PREFIX) !== true) return null;
  const name = raw.slice(GALLERY_PREFIX.length);
  return name === '' ? null : name;
}

/** `task:{pattern}:{seed}:{targetD}` with a known pattern and two whole numbers; null otherwise. */
function parseTask(raw: string | null): TaskProbeId | null {
  const m = /^task:([a-z_]+):(\d+):(\d+)$/u.exec(raw ?? '');
  if (m === null) return null;
  const [, pattern = '', seed = '', targetD = ''] = m;
  return isPatternId(pattern) ? { pattern, seed: Number(seed), targetD: Number(targetD) } : null;
}

function parseScale(raw: string | null): number {
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** Reads the address once at startup (main.tsx) and exposes `__trainer` in e2e mode. */
export function installE2eHooks(host: E2eHost): E2eHooks {
  const params = new URLSearchParams(host.location.search);
  if (params.get('e2e') !== '1') {
    delete host.__trainer;
    active = DISABLED;
    return active;
  }
  const listeners: Array<(e: StimulusEvent) => void> = [];
  const trainer: TrainerApi = {
    scale: parseScale(params.get('scale')),
    onStimulus(cb) {
      listeners.push(cb);
    },
    lastResults: null,
  };
  host.__trainer = trainer;
  active = {
    enabled: true,
    scale: trainer.scale,
    probe: params.get('probe') === 'pzmr' ? 'pzmr' : null,
    gallery: parseGallery(params.get('probe')),
    task: parseTask(params.get('probe')),
    emitStimulus(e) {
      for (const cb of listeners) {
        try {
          cb(e);
        } catch {
          // A broken test subscriber must not stop the block.
        }
      }
    },
    setLastResults(results) {
      trainer.lastResults = results;
    },
  };
  return active;
}

/** The hooks installed at startup (disabled until then). */
export function e2eHooks(): E2eHooks {
  return active;
}

/**
 * In e2e mode wraps the block's clock and renderer so that every `show` is followed by a stimulus event
 * with that frame's timestamp (the onset the runner records), the trial's expected answer (its own key, whatever the
 * segment's key mapping, F9) and its condition; `show` and `cue` pass the jitter on, and `hide`, `tick`, `beginFrame`,
 * `frame`, `mark` and `clearMark` pass through unchanged.
 * Otherwise returns them unchanged.
 */
export function instrumentBlock(
  hooks: E2eHooks,
  module: ReactionModuleId,
  specs: readonly TrialSpec[],
  base: { clock: FrameClock; renderer: StimulusRenderer },
): { clock: FrameClock; renderer: StimulusRenderer } {
  if (!hooks.enabled) return base;
  let frameTs = 0;
  let shown = 0;
  const clock: FrameClock = {
    request: (cb) =>
      base.clock.request((ts) => {
        frameTs = ts;
        cb(ts);
      }),
    cancel: (id) => {
      base.clock.cancel(id);
    },
  };
  const renderer: StimulusRenderer = {
    show(s, jitter) {
      base.renderer.show(s, jitter);
      const spec = specs[shown++];
      if (spec === undefined) return;
      const event: StimulusEvent = { module, expected: spec.expected, onset: frameTs };
      if (spec.cond !== undefined) event.cond = spec.cond;
      hooks.emitStimulus(event);
    },
    hide() {
      base.renderer.hide();
    },
    tick(ms) {
      base.renderer.tick(ms);
    },
    cue(s, jitter) {
      base.renderer.cue?.(s, jitter);
    },
    beginFrame(ts) {
      base.renderer.beginFrame?.(ts);
    },
    frame(ts) {
      base.renderer.frame?.(ts);
    },
    mark(text) {
      base.renderer.mark?.(text);
    },
    clearMark() {
      base.renderer.clearMark?.();
    },
  };
  return { clock, renderer };
}
