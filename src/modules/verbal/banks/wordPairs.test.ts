import { describe, expect, it } from 'vitest';
import type { Sense } from '../bankTypes';
import { soundAlike } from '../lint';
import { WORD_PAIRS } from './wordPairs';

const count = (key: Sense): number => WORD_PAIRS.filter((r) => r.key === key).length;

describe('WORD_PAIRS: the first half of the bank (task L14a)', () => {
  it('holds at least 120 records', () => {
    expect(WORD_PAIRS.length).toBeGreaterThanOrEqual(120);
  });

  it('holds at least 40 records of each key', () => {
    expect(count('same')).toBeGreaterThanOrEqual(40);
    expect(count('opposite')).toBeGreaterThanOrEqual(40);
    expect(count('neither')).toBeGreaterThanOrEqual(40);
  });

  it('holds at least 20 sound-alike pairs among the «neither» records', () => {
    expect(WORD_PAIRS.filter((r) => r.key === 'neither' && soundAlike(r.a, r.b)).length).toBeGreaterThanOrEqual(20);
  });

  it('uses no word in two records', () => {
    const words = WORD_PAIRS.flatMap((r) => [r.a, r.b]).map((w) => w.replaceAll('ё', 'е'));
    expect(words.filter((w, i) => words.indexOf(w) !== i)).toEqual([]);
  });
});
