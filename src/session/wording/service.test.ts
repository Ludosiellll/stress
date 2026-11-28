import { describe, expect, it } from 'vitest';
import { NBSP } from '../../engine/text';
import { findForbidden } from './glossary';
import { checkedAtLine, computerCheckView, SET_RESTARTED_LINE, SET_SAVED_LINE, setPauseLine } from './service';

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

/** The texts of the spec write a plain space between a number and its unit; the screen keeps them together. */
const nb = (text: string): string => text.replace(/(\d) (?=(?:кадр|мс|%))/g, `$1${NBSP}`);

const CHECK = { hz: 60, intervalMs: 1000 / 60, droppedRatio: 0, charging: true };

describe('computerCheckView (spec §8.11, §7.13)', () => {
  it('a smooth screen: the rate, «работает ровно», the accuracy of the measurement', () => {
    expect(computerCheckView(CHECK)).toEqual([
      { text: nb('Экран: 60 кадров в секунду'), warn: false },
      { text: 'Экран работает ровно', warn: false },
      { text: nb('Точность замера реакции — около 17 мс'), warn: false },
    ]);
  });

  it('the rate takes its noun form and is rounded; the accuracy is one frame in whole milliseconds', () => {
    expect(computerCheckView({ ...CHECK, hz: 144.2, intervalMs: 6.94 }).map((r) => r.text)).toEqual([
      nb('Экран: 144 кадра в секунду'),
      'Экран работает ровно',
      nb('Точность замера реакции — около 7 мс'),
    ]);
    expect(computerCheckView({ ...CHECK, hz: 120.6, intervalMs: 8.3 })[0]?.text).toBe(nb('Экран: 121 кадр в секунду'));
  });

  it('more than 5 % of the frames dropped: the screen stutters, the share in tenths with a comma', () => {
    expect(computerCheckView({ ...CHECK, droppedRatio: 0.075 })[1]).toEqual({ text: nb('Экран подтормаживает: пропущено 7,5 % кадров'), warn: true });
    expect(computerCheckView({ ...CHECK, droppedRatio: 0.1 })[1]).toEqual({ text: nb('Экран подтормаживает: пропущено 10 % кадров'), warn: true });
    // The shown, rounded share is judged: 5 % is not above 5 %.
    expect(computerCheckView({ ...CHECK, droppedRatio: 0.0504 })[1]).toEqual({ text: 'Экран работает ровно', warn: false });
  });

  it('on battery: the line of the check before a session (§8.9); unknown power says nothing', () => {
    expect(computerCheckView({ ...CHECK, charging: false }).at(-1)).toEqual({ text: 'Подключи зарядку: на батарее время реакции измеряется неточно.', warn: true });
    expect(computerCheckView({ ...CHECK, charging: null })).toHaveLength(3);
  });

  it('when the check was made, in the local time', () => {
    const at = new Date(2026, 9, 10, 9, 5).toISOString();
    expect(checkedAtLine(at)).toBe('Проверено 10 октября в 09:05');
  });

  it('no word of the glossary', () => {
    const rows = [
      ...computerCheckView({ hz: 60, intervalMs: 16.7, droppedRatio: 0.2, charging: false }),
      ...computerCheckView(CHECK),
    ];
    for (const r of rows) expect(findForbidden(r.text), r.text).toEqual([]);
    expect(findForbidden(checkedAtLine(new Date().toISOString()))).toEqual([]);
  });
});
