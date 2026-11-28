import type { Repository } from '../data/repository';
import { trainingDayNumber } from '../engine/layouts';
import { planFree, type SessionPlan } from '../engine/planner';
import { hashString } from '../engine/rng';
import { isModuleId, REACTION_CARD_MODULES, type ExerciseId, type LessonId, type ModuleId } from '../engine/types';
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
  /** The lessons «Как решать» at the bottom of the page; empty until task I4b. */
  lessons: ReadonlyArray<{ id: LessonId; title: string }>;
}

const GROUPS: readonly (readonly [ExerciseGroupId, string])[] = [
  ['logic', CARD_NAMES.logic],
  ['reaction', CARD_NAMES.reaction],
  ['memory', EXERCISES.memory.title],
];

/** The exercises of a group that play as a free 5-minute plan, in the order of the catalogue (§8.3). */
function freeExercises(group: ExerciseGroupId): ModuleId[] {
  // «Счёт и логика» plays sets, which task I2b2 brings to this page; until then the group has no card.
  if (group === 'logic') return [];
  return EXERCISE_ORDER.filter((id) => EXERCISES[id].group === group).filter(isModuleId);
}

/**
 * «Упражнения» on the local day `today` (YYYY-MM-DD). Each card plays the 0.3.0 free plan of its exercise (planFree):
 * 5 minutes, the table its three tasks; its seed changes with the day, the exercise and every session started; its
 * marks follow the phase of the day and its keys the layout of the day, as Home plans them (F15, F9, Р10, T-R64). When
 * an exercise was done last is the day of the session of its latest block (the day of a session is the day it started,
 * §6.6), of any kind.
 */
export async function loadExercisesModel(repo: Repository, today: string): Promise<ExercisesModel> {
  const [states, sessions, settings, levels] = await Promise.all([
    repo.getModuleStates(),
    repo.listSessions(),
    repo.getSettings(),
    Promise.all(REACTION_CARD_MODULES.map((m) => repo.listBlockLevels(m))),
  ]);
  const blocks = levels.flat();
  const phase = phaseOfDay(states, sessions, settings, today);
  const layout = { primary: settings.layout, rotation: settings.layoutRotation, trainingDay: trainingDayNumber(sessions, today, card2Sessions(blocks)) };
  const startOf = new Map(sessions.map((s) => [s.id, s.startedAt]));
  const last = new Map<ModuleId, string>();
  for (const b of blocks) {
    if (!isModuleId(b.module)) continue;
    const at = startOf.get(b.sessionId) ?? b.startedAt;
    const seen = last.get(b.module);
    if (seen === undefined || Date.parse(at) > Date.parse(seen)) last.set(b.module, at);
  }
  const card = (m: ModuleId): ExerciseCard => ({
    id: m,
    title: EXERCISES[m].title,
    about: EXERCISES[m].about,
    last: lastDoneText(last.get(m) ?? null, today),
    plan: planFree(m, hashString(`free:${today}:${m}:${String(sessions.length)}`), phase, layout),
  });
  return {
    groups: GROUPS.map(([id, title]) => ({ id, title, cards: freeExercises(id).map(card) })),
    lessons: [],
  };
}
