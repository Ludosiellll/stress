import { useLayoutEffect, type ReactNode } from 'react';
import type { Segment } from '../engine/planner';
import type { ModuleId } from '../engine/types';
import { cardDone } from '../session/cardDone';
import { planBlock, type BlockPlan, type PlanContext } from '../session/blocks';
import { instructionView, type InstructionOptions } from '../session/instructionView';
import type { DetailId, DetailRef, ExerciseOutcome } from '../session/resultModel';
import { cardDoneView } from '../session/wording/cardDone';
import { resultCard } from '../session/wording/result';
import CardDone from '../ui/views/CardDone';
import Instruction from '../ui/views/Instruction';
import ResultCard from '../ui/views/ResultCard';

/**
 * The screen gallery for the e2e screenshots (`?e2e=1&probe=gallery:{name}`): one session screen drawn from a prepared
 * model, for states a scripted session does not reach on purpose (a verdict «Слабее обычного» with a flag, a long rule
 * with six keys, the end of a card with every verdict). The models are numbers and identifiers; the strings come from
 * the real wording functions (resultCard, cardDoneView, instructionView), as in a session. Its buttons do nothing.
 */

export interface GalleryEntry {
  world: 'paper' | 'device';
  render: () => ReactNode;
}

/** The day the cards are shown: «Лучший результат» is dated against it. */
const TODAY = new Date('2026-11-27T12:00:00');
const CTX: PlanContext = { layout: 'keyboard', scale: 1, diagnostic: false, planSeed: 1, segmentIndex: 0, floors: null, feedback: 'none', rdoCount: null };
const PARTS: InstructionOptions = { dayLayout: null, part: null, parts: 7, minutes: 5 };
const nothing = (): void => undefined;

const d = (id: DetailId, nums: readonly number[], text: string | null = null, at: string | null = null): DetailRef => ({ id, nums, text, at });

/** «Реакция с выбором» better than usual, two wrong keys (mockup frame 13). */
const BETTER: ExerciseOutcome = {
  exercise: 'szmr',
  identity: 'main',
  variant: 'band1',
  world: 'device',
  key: { value: 286, unit: 'ms', of: null },
  unfinished: false,
  usual: 301,
  verdict: 'better',
  tip: { id: 'r_wrong_key', n: 2 },
  difficulty: { change: 'harder', reason: null },
  flags: [],
  details: [
    d('signals', [60]),
    d('correct_presses', [57, 60]),
    d('early', [1]),
    d('wrong_key', [2]),
    d('missed', [0]),
    d('mean_time', [291]),
    d('evenness', [0]),
    d('window', [412, 389]),
    d('best', [271], null, '2026-11-12T12:00:00'),
  ],
  mistakes: [],
  parts: 5,
};

/** «Нажать или удержаться» slower than usual, one part with dropped frames, the first trainings (§7.7, flags 2 and 10). */
const WORSE: ExerciseOutcome = {
  ...BETTER,
  exercise: 'gonogo',
  key: { value: 412, unit: 'ms', of: null },
  usual: 380,
  verdict: 'worse',
  tip: { id: 'r_slower' },
  difficulty: { change: 'same', reason: null },
  flags: [{ id: 'unreliable_some', n: 1 }, { id: 'calibration' }],
  details: [
    d('signals', [60]),
    d('correct_presses', [58, 60]),
    d('early', [0]),
    d('nogo_presses', [1]),
    d('missed', [1]),
    d('mean_time', [418]),
    d('evenness', [0]),
    d('window', [380, 395]),
    d('best', [371], null, '2026-11-20T12:00:00'),
  ],
};

/** «Цвет и слово» after the warm-up, with its two conditions, one part stopped by Esc and a second flag in «Подробнее». */
const DETAILED: ExerciseOutcome = {
  ...BETTER,
  exercise: 'stroop',
  key: { value: 541, unit: 'ms', of: null },
  usual: 545,
  verdict: 'usual',
  tip: { id: 'r_stroop_cost', ms: 90 },
  difficulty: { change: 'same', reason: 'interrupted' },
  flags: [{ id: 'interrupted', n: 1 }, { id: 'calibration' }],
  details: [
    d('signals', [80]),
    d('correct_presses', [78, 80]),
    d('early', [0]),
    d('wrong_key', [2]),
    d('missed', [0]),
    d('mean_time', [552]),
    d('evenness', [0]),
    d('window', [700]),
    d('stroop_same', [498]),
    d('stroop_diff', [588]),
    d('stroop_cost', [90]),
    d('best', [512], null, '2026-11-12T12:00:00'),
    d('warmup_today', [286, 301]),
    d('warmup_spread', [31, 35]),
  ],
};

/** A long run of «Реакция с выбором» (§7.6, §7.7 flag 6). */
const LONG_RUN: ExerciseOutcome = {
  ...BETTER,
  identity: 'long_run',
  variant: 'run',
  key: { value: 352, unit: 'ms', of: null },
  usual: 358,
  verdict: 'usual',
  tip: { id: 'r_few_errors' },
  difficulty: null,
  flags: [{ id: 'long_run', n: 70 }],
  details: [d('run_signals', [70]), d('run_errors', [2]), d('run_early', [0]), d('run_thirds', [340, 352, 371]), d('best', [341], null, '2026-11-12T12:00:00')],
  parts: 1,
};

/** «Память» for the first time. */
const MEMORY_FIRST: ExerciseOutcome = {
  ...BETTER,
  exercise: 'memory',
  variant: 'digits',
  key: { value: 85, unit: 'percent', of: null },
  usual: null,
  verdict: 'first',
  tip: { id: 'm_good' },
  difficulty: { change: 'harder', reason: null },
  details: [d('memory_exact_rows', [12, 30]), d('memory_mode', [85], 'digits'), d('memory_length', [7])],
};

function result(o: ExerciseOutcome): ReactNode {
  return <ResultCard exercise={o.exercise} view={resultCard(o, TODAY)} primaryLabel="Дальше" busy={false} onContinue={nothing} />;
}

const free = (module: ModuleId): Segment => ({ module, budgetMs: 300_000, purpose: 'free' });

function rule(plan: BlockPlan, o: Partial<InstructionOptions> = {}): ReactNode {
  return <Instruction view={instructionView(plan, CTX.layout, { ...PARTS, ...o })} onStart={nothing} />;
}

/** The same part played boosted (an overload block of a mix, §6.3). */
const boosted = (plan: BlockPlan): BlockPlan => (plan.kind === 'reaction' ? { ...plan, overload: true } : plan);

const device = (render: () => ReactNode): GalleryEntry => ({ world: 'device', render });

export const GALLERY: Readonly<Record<string, GalleryEntry>> = {
  'result-device-better': device(() => result(BETTER)),
  'result-device-worse-flag': device(() => result(WORSE)),
  'result-device-details': device(() => result(DETAILED)),
  'result-long-run': device(() => result(LONG_RUN)),
  // A boosted part with sound its rule does not mention: two badges (§8.4); the keys of the day would be a third.
  'instruction-device-badges': device(() => rule(boosted(planBlock(free('szmr'), 8, 0, CTX)), { dayLayout: 'pult' })),
  'instruction-part-label': device(() => rule(planBlock(free('szmr'), 0, 0, CTX), { part: { k: 3, n: 7 } })),
  // The longest rule of the reaction exercises: six colours on six keys, set small, and a badge (§8.4, §9.7 p. 5).
  'instruction-long-rule': device(() => rule(planBlock(free('szmr'), 36, 0, CTX), { dayLayout: 'mouse' })),
  // A table: no keycaps, the line about the keys instead.
  'instruction-table': device(() => rule(planBlock(free('gorbov'), 0, 0, CTX), { parts: 3, minutes: null })),
  'card-done-device': device(() => (
    <CardDone
      view={cardDoneView(
        cardDone({
          part: 'reaction',
          outcomes: [BETTER, WORSE, MEMORY_FIRST],
          warmup: { today: null, verdict: 'usual' },
          startedAt: '2026-11-27T09:00:00',
          endedAt: '2026-11-27T09:15:00',
          otherCard: 'logic',
        }),
      )}
      onHome={nothing}
    />
  )),
};

/** One gallery screen in the session window of its world; an unknown name says so. */
export default function ScreenGallery({ name }: { name: string }) {
  const entry = Object.hasOwn(GALLERY, name) ? GALLERY[name] : undefined;
  useLayoutEffect(() => {
    document.documentElement.dataset.world = entry?.world ?? 'paper';
    document.documentElement.dataset.theme = 'light';
  }, [entry]);
  return (
    <section className="session app-chrome" aria-label="Сессия">
      {entry === undefined ? <p role="alert">Нет такого экрана в галерее: {name}</p> : entry.render()}
    </section>
  );
}
