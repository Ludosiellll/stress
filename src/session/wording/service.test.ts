import { describe, expect, it } from 'vitest';
import { findForbidden } from './glossary';
import { SET_RESTARTED_LINE, SET_SAVED_LINE, setPauseLine } from './service';

describe('the pause of a set of «Счёт и логика» (spec §8.7)', () => {
  it('with solved tasks they are kept; without, the set starts again with new tasks', () => {
    expect(SET_SAVED_LINE).toBe('Решённые задания сохранены. Дальше — новые.');
    expect(SET_RESTARTED_LINE).toBe('Набор начнётся заново, с новыми заданиями.');
  });

  it('the line after an Esc in a set: with tasks left, the new ones are promised; with none left, only that the solved ones are kept', () => {
    expect(setPauseLine({ kind: 'set_saved', solved: 3, left: 17 })).toBe(SET_SAVED_LINE);
    expect(setPauseLine({ kind: 'set_restarted' })).toBe(SET_RESTARTED_LINE);
    // Every task answered: the result comes next, no new tasks (§8.7 has no row for it).
    expect(setPauseLine({ kind: 'set_saved', solved: 20, left: 0 })).toBe('Решённые задания сохранены.');
  });

  it('says nothing of the first third (a rule of the exercises of the card «Реакция и внимание») and passes the glossary lint', () => {
    for (const line of [SET_SAVED_LINE, SET_RESTARTED_LINE, setPauseLine({ kind: 'set_saved', solved: 1, left: 0 })]) {
      expect(line).not.toMatch(/трет/);
      expect(findForbidden(line), line).toEqual([]);
    }
  });
});
