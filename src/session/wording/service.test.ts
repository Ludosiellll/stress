import { describe, expect, it } from 'vitest';
import { findForbidden } from './glossary';
import { SET_RESTARTED_LINE, SET_SAVED_LINE } from './service';

describe('the pause of a set of «Счёт и логика» (spec §8.7)', () => {
  it('with solved tasks they are kept; without, the set starts again with new tasks', () => {
    expect(SET_SAVED_LINE).toBe('Решённые задания сохранены. Дальше — новые.');
    expect(SET_RESTARTED_LINE).toBe('Набор начнётся заново, с новыми заданиями.');
  });

  it('says nothing of the first third (a rule of the exercises of the card «Реакция и внимание») and passes the glossary lint', () => {
    for (const line of [SET_SAVED_LINE, SET_RESTARTED_LINE]) {
      expect(line).not.toMatch(/трет/);
      expect(findForbidden(line), line).toEqual([]);
    }
  });
});
