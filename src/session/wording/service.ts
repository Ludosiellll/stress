import type { DiscardOutcome } from '../steps';

/**
 * The words of the service screens of a session (spec §8.7). Only the lines of the pause of a set so far: the other
 * texts of the pause, the notices and the errors keep their 0.3.0 form in this release (U-R38).
 */

/** Esc in a set of «Счёт и логика» with solved tasks: they are stored, the rest of the set comes with new tasks. */
export const SET_SAVED_LINE = 'Решённые задания сохранены. Дальше — новые.';
/** Esc in a set before any task was solved: the set starts again with new tasks. */
export const SET_RESTARTED_LINE = 'Набор начнётся заново, с новыми заданиями.';
/** Esc after the last task of a set was answered: they are stored and the result comes next — nothing new to promise. */
const SET_SAVED_LAST_LINE = 'Решённые задания сохранены.';

/** The line of the pause after an Esc in a set (§8.7): the line of its row, without «Дальше — новые.» when no task is left. */
export function setPauseLine(o: Extract<DiscardOutcome, { kind: 'set_saved' | 'set_restarted' }>): string {
  if (o.kind === 'set_restarted') return SET_RESTARTED_LINE;
  return o.left > 0 ? SET_SAVED_LINE : SET_SAVED_LAST_LINE;
}
