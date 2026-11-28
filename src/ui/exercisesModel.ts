import type { Repository } from '../data/repository';
import type { SessionRow, Settings } from '../data/rows';
import { planMock } from '../engine/dayPlan';
import { trainingDayNumber } from '../engine/layouts';
import type { PhaseInfo } from '../engine/phases';
import { onProfile, planFree, planFreeSet, type FreeLayout, type ModuleState, type SessionPlan } from '../engine/planner';
import { hashString } from '../engine/rng';
import {
  isLogicExerciseId,
  isModuleId,
  LOGIC_EXERCISE_IDS,
  REACTION_CARD_MODULES,
  type BlockModuleId,
  type ExerciseId,
  type LessonId,
  type ModuleId,
  type Profile,
} from '../engine/types';
import { EXERCISE_ORDER, EXERCISES } from '../modules/registry';
import { CARD_NAMES, lastDoneText } from '../session/wording/home';
import { card2Sessions, phaseOfDay } from './homeModel';

/** A card of «Упражнения» (spec §8.10): the name, what it trains, when it was done last, the plan it starts. */
export interface ExerciseCard {
  id: ExerciseId | 'mock';
  title: string;
  about: string;
  /** «сегодня», «вчера», «{N} {дней} назад», «ещё не делал». */
  last: string;
  plan: SessionPlan;
}

export type ExerciseGroupId = 'logic' | 'reaction' | 'memory';

export interface ExercisesModel {
  groups: ReadonlyArray<{ id: ExerciseGroupId; title: string; cards: readonly ExerciseCard[] }>;
  /** The lessons «Как решать» at the bottom of the page; empty in this release (U-R38). */
  lessons: ReadonlyArray<{ id: LessonId; title: string }>;
}

const GROUPS: readonly (readonly [ExerciseGroupId, string])[] = [
  ['logic', CARD_NAMES.logic],
  ['reaction', CARD_NAMES.reaction],
  ['memory', EXERCISES.memory.title],
];

/**
 * The exercises of a group, in the order of the catalogue (§8.3): «Счёт и логика» its nine exercises (each a set, number
 * series too), the other groups their modules. «Как на тесте» follows the nine (loadExercisesModel).
 */
function groupExercises(group: ExerciseGroupId): ExerciseId[] {
  const ids = EXERCISE_ORDER.filter((id) => id !== 'mock' && EXERCISES[id].group === group) as ExerciseId[];
  return group === 'logic' ? ids.filter(isLogicExerciseId) : ids.filter(isModuleId);
}

/** What a free plan of a day is made of (freeRecipe): the day, the sessions started so far, the phase and the layout of the day. */
export interface FreeRecipe {
  today: string;
  sessions: number;
  phase: PhaseInfo;
  layout: FreeLayout;
}

/**
 * The one recipe of a free plan, for «Упражнения» and «Тренировать отдельно» (spec §8.10, F15, F9, Р10, T-R64): on the
 * local day `today` (YYYY-MM-DD), the phase of the day as Home plans it, the user's layout with its rotation over the
 * training days (`blocks`: those of the sessions, any module; only the card «Реакция и внимание» makes a training day).
 */
export function freeRecipe(
  i: {
    states: Record<ModuleId, ModuleState>;
    sessions: readonly SessionRow[];
    settings: Pick<Settings, 'testDate' | 'layout' | 'layoutRotation'>;
    blocks: readonly { sessionId: string; module: BlockModuleId }[];
  },
  today: string,
): FreeRecipe {
  const { states, sessions, settings, blocks } = i;
  return {
    today,
    sessions: sessions.length,
    phase: phaseOfDay(states, sessions, settings, today),
    layout: { primary: settings.layout, rotation: settings.layoutRotation, trainingDay: trainingDayNumber(sessions, today, card2Sessions(blocks)) },
  };
}

/**
 * The free plan of an exercise by the recipe: its seed changes with the day, the exercise and every session started; an
 * exercise of «Счёт и логика» plays one set (planFreeSet), the others the 0.3.0 free plan (planFree: 5 minutes, the table
 * its three tasks) with the marks of the phase and the keys of the day. On the phone the plan is marked «mobile».
 */
export function freePlan(exercise: ExerciseId, r: FreeRecipe, profile: Profile = 'desktop'): SessionPlan {
  const seed = hashString(`free:${r.today}:${exercise}:${String(r.sessions)}`);
  return onProfile(isLogicExerciseId(exercise) ? planFreeSet(exercise, seed) : planFree(exercise, seed, r.phase, r.layout), profile);
}

/**
 * «Упражнения» on the local day `today` (YYYY-MM-DD): each card plays the free plan of its exercise (freePlan); the card
 * «Как на тесте» after the nine of «Счёт и логика» plays the next test (planMock of every test started, §5.2), and the
 * week of the weekly one runs from it (§5.7). When an exercise was done last is the day of the session of its latest
 * block (the day of a session is the day it started, §6.6), of any kind; of the test, its latest stored one. On the phone
 * (phone spec §4.3, M-R2) the group «Счёт и логика» only — its nine and the test —, every plan marked «mobile».
 */
export async function loadExercisesModel(repo: Repository, today: string, profile: Profile = 'desktop'): Promise<ExercisesModel> {
  const [states, sessions, settings, levels] = await Promise.all([
    repo.getModuleStates(),
    repo.listSessions(),
    repo.getSettings(),
    Promise.all([...REACTION_CARD_MODULES, ...LOGIC_EXERCISE_IDS, 'mock' as const].map((m) => repo.listBlockLevels(m))),
  ]);
  const blocks = levels.flat();
  const recipe = freeRecipe({ states, sessions, settings, blocks }, today);
  const startOf = new Map(sessions.map((s) => [s.id, s.startedAt]));
  const last = new Map<BlockModuleId, string>();
  for (const b of blocks) {
    const at = startOf.get(b.sessionId) ?? b.startedAt;
    const seen = last.get(b.module);
    if (seen === undefined || Date.parse(at) > Date.parse(seen)) last.set(b.module, at);
  }
  const card = (id: ExerciseId): ExerciseCard => ({
    id,
    title: EXERCISES[id].title,
    about: EXERCISES[id].about,
    last: lastDoneText(last.get(id) ?? null, today),
    plan: freePlan(id, recipe, profile),
  });
  const test: ExerciseCard = {
    id: 'mock',
    title: EXERCISES.mock.title,
    about: EXERCISES.mock.about,
    last: lastDoneText(last.get('mock') ?? null, today),
    plan: onProfile(planMock(sessions.filter((s) => s.kind === 'mock').length), profile),
  };
  const groups = profile === 'mobile' ? GROUPS.filter(([id]) => id === 'logic') : GROUPS;
  return {
    groups: groups.map(([id, title]) => ({ id, title, cards: [...groupExercises(id).map(card), ...(id === 'logic' ? [test] : [])] })),
    lessons: [],
  };
}
