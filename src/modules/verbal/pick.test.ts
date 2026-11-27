import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import { createRng } from '../../engine/rng';
import type { AntonymItem } from './bankTypes';
import { pickBankItem } from './pick';
import { setActiveBanks } from './source';

const RUNS = { numRuns: 1000 };

afterEach(() => {
  setActiveBanks(null);
});

/** An antonyms record with a label; the words do not matter for picking. */
const record = (id: number, d: 1 | 2 | 3): AntonymItem => ({
  id,
  d,
  word: 'слово',
  options: ['первый', 'второй', 'третий', 'четвёртый', 'пятый'],
  key: 0,
  why: 'Пояснение.',
});

/** Activates a set whose antonyms are records with these labels, ids 1, 2, 3…; v_antonym D is 900 / 1050 / 1200. */
function useAntonyms(labels: readonly (1 | 2 | 3)[]): void {
  setActiveBanks({ ...FIXTURE_BANKS, antonyms: labels.map((d, i) => record(i + 1, d)) });
}

const NONE: ReadonlySet<number> = new Set();
const NEVER: ReadonlyMap<number, string> = new Map();

const pick = (targetD: number, o: { lastShown?: ReadonlyMap<number, string>; excluded?: ReadonlySet<number>; seed?: number } = {}): number =>
  pickBankItem('v_antonym', targetD, { lastShown: o.lastShown ?? NEVER, excluded: o.excluded ?? NONE, rng: createRng(o.seed ?? 1) });

describe('pickBankItem', () => {
  it('takes the record whose D is nearest to targetD', () => {
    useAntonyms([1, 2, 3]);
    expect(pick(1000)).toBe(2);
    expect(pick(1130)).toBe(3);
    expect(pick(0)).toBe(1);
    expect(pick(5000)).toBe(3);
  });

  it('on equal distance takes a record never shown before any shown one', () => {
    useAntonyms([1, 1, 1]);
    const lastShown = new Map([
      [1, '2026-01-01T00:00:00.000Z'],
      [3, '2025-01-01T00:00:00.000Z'],
    ]);
    for (let seed = 0; seed < 50; seed++) expect(pick(900, { lastShown, seed })).toBe(2);
  });

  it('when all are shown, takes the one shown longest ago, by the instant and not by the text', () => {
    useAntonyms([1, 1, 1]);
    const lastShown = new Map([
      [1, '2026-03-01T00:00:00.000Z'],
      [2, '2026-01-01T10:00:00+05:00'],
      [3, '2026-01-01T06:00:00.000Z'],
    ]);
    for (let seed = 0; seed < 50; seed++) expect(pick(900, { lastShown, seed })).toBe(2);
  });

  it('falls back to the order of the text when a time does not parse', () => {
    useAntonyms([1, 1, 1, 1]);
    const lastShown = new Map([
      [1, 'b'],
      [2, 'a'],
      [3, 'c'],
      [4, 'a'],
    ]);
    const seen = new Set(Array.from({ length: 50 }, (_, seed) => pick(900, { lastShown, seed })));
    expect(seen).toEqual(new Set([2, 4]));
  });

  it('a nearer record wins even if it was shown and a farther one never was', () => {
    useAntonyms([1, 2]);
    expect(pick(1050, { lastShown: new Map([[2, '2026-01-01T00:00:00.000Z']]) })).toBe(2);
  });

  it('among equal records the rng decides: one seed — one choice, 50 seeds — several', () => {
    useAntonyms([2, 2, 2, 2, 2]);
    expect(pick(1050, { seed: 9 })).toBe(pick(1050, { seed: 9 }));
    const seen = new Set(Array.from({ length: 50 }, (_, seed) => pick(1050, { seed })));
    expect(seen.size).toBeGreaterThan(1);
  });

  it('never returns an excluded record', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom<1 | 2 | 3>(1, 2, 3), { minLength: 2, maxLength: 12 }),
        fc.integer({ min: 600, max: 1800 }),
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.func(fc.boolean()),
        (labels, targetD, seed, out) => {
          useAntonyms(labels);
          const excluded = new Set(labels.map((_, i) => i + 1).filter((id) => out(id)));
          excluded.delete(1);
          expect(excluded.has(pick(targetD, { excluded, seed }))).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it('a targetD that is not finite is a RangeError', () => {
    useAntonyms([1, 2]);
    for (const targetD of [NaN, Infinity, -Infinity]) expect(() => pick(targetD)).toThrow(RangeError);
  });

  it('all records excluded, an empty bank or a pattern that is not a bank pattern is a RangeError', () => {
    useAntonyms([1, 2]);
    expect(() => pick(900, { excluded: new Set([1, 2]) })).toThrow(RangeError);
    useAntonyms([]);
    expect(() => pick(900)).toThrow(RangeError);
    expect(() => pickBankItem('m_mul', 900, { lastShown: NEVER, excluded: NONE, rng: createRng(1) })).toThrow(RangeError);
  });

  it('reads the bank of the pattern from the active banks', () => {
    setActiveBanks(FIXTURE_BANKS);
    const ids = new Set(FIXTURE_BANKS.knowledge.map((r) => r.id));
    expect(ids.has(pickBankItem('k_fact', 850, { lastShown: NEVER, excluded: NONE, rng: createRng(1) }))).toBe(true);
  });

  it('picks again and again with lastShown written back: every record of the nearest label comes before a repeat', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom<1 | 2 | 3>(1, 2, 3), { minLength: 1, maxLength: 15 }),
        fc.integer({ min: 600, max: 1800 }),
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        (labels, targetD, seed) => {
          useAntonyms(labels);
          const gap = (d: number): number => Math.abs(900 + 150 * (d - 1) - targetD);
          const best = Math.min(...labels.map(gap));
          const nearest = labels.map((d, i) => ({ id: i + 1, d })).filter((r) => gap(r.d) === best).map((r) => r.id);
          const lastShown = new Map<number, string>();
          const rng = createRng(seed);
          const picked: number[] = [];
          for (let k = 0; k < nearest.length + 1; k++) {
            const id = pickBankItem('v_antonym', targetD, { lastShown, excluded: NONE, rng });
            picked.push(id);
            lastShown.set(id, new Date(Date.UTC(2026, 0, 1, 0, k)).toISOString());
          }
          expect(new Set(picked.slice(0, nearest.length))).toEqual(new Set(nearest));
          expect(picked[nearest.length]).toBe(picked[0]);
        },
      ),
      RUNS,
    );
  });
});
