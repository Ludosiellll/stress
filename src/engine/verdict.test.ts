import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { EPS, higherIsBetter, shownValue, toleranceOf, USUAL_DAYS, USUAL_UNITS, usualOf, verdictOf, whole, type KeyKind } from './verdict';

const AT = '2026-11-27T10:00:00.000Z';
const DAY_MS = 86_400_000;
/** An ISO string `days` (fractions allowed) before AT. */
const ago = (days: number): string => new Date(Date.parse(AT) - days * DAY_MS).toISOString();
const entry = (days: number, value: number | null): { at: string; value: number | null } => ({ at: ago(days), value });

describe('the constants of «обычно» (spec §7.2)', () => {
  it('eight results, sixty days', () => {
    expect(USUAL_UNITS).toBe(8);
    expect(USUAL_DAYS).toBe(60);
  });
});

describe('the shared helpers', () => {
  it('higherIsBetter: memory and sets; less is better in the others', () => {
    expect(higherIsBetter('memory_percent')).toBe(true);
    expect(higherIsBetter('set_correct')).toBe(true);
    expect(higherIsBetter('speed_ms')).toBe(false);
    expect(higherIsBetter('miss_ms')).toBe(false);
    expect(higherIsBetter('table_s')).toBe(false);
  });

  it('whole rounds half up and never gives -0; EPS is far below a tenth', () => {
    expect(whole(286.5)).toBe(287);
    expect(Object.is(whole(-0.4), 0)).toBe(true);
    expect(EPS).toBeGreaterThan(0);
    expect(EPS).toBeLessThan(1e-6);
  });
});

describe('usualOf', () => {
  it('is the median of the last eight values before `at`', () => {
    // Ten earlier results: the two oldest (1000, 1000) fall out.
    const past = [1000, 1000, 10, 20, 30, 40, 50, 60, 70, 80].map((v, i) => entry(20 - i, v));
    expect(usualOf(past, AT)).toBe(45);
  });

  it('one earlier result is enough; none gives null', () => {
    expect(usualOf([entry(3, 301)], AT)).toBe(301);
    expect(usualOf([], AT)).toBeNull();
  });

  it('skips the results without a number', () => {
    expect(usualOf([entry(3, null), entry(2, 300), entry(1, null)], AT)).toBe(300);
    expect(usualOf([entry(3, null)], AT)).toBeNull();
    // A null does not take one of the eight places.
    const past = [entry(10, 1000), ...[1, 2, 3, 4, 5, 6, 7, 8].map((v) => entry(9 - v, v)), entry(0.5, null)];
    expect(usualOf(past, AT)).toBe(4.5);
  });

  it('takes earlier results of the same day, never the current or later ones', () => {
    expect(usualOf([entry(1 / 24, 280)], AT)).toBe(280);
    expect(usualOf([{ at: AT, value: 200 }, entry(-1, 100), entry(2, 300)], AT)).toBe(300);
  });

  it('looks back sixty days, the boundary included', () => {
    expect(usualOf([entry(60, 250), entry(60.01, 999)], AT)).toBe(250);
    expect(usualOf([entry(61, 250)], AT)).toBeNull();
  });

  it('reads the results in time order whatever the input order', () => {
    const past = [70, 80, 90, 10, 20, 30, 40, 50, 60].map((v, i) => entry([3, 2, 1, 9, 8, 7, 6, 5, 4][i] as number, v));
    // The oldest (10) falls out: median of 20…90.
    expect(usualOf(past, AT)).toBe(55);
  });

  it('leaves out unreadable dates; an unreadable `at` has no «обычно»', () => {
    expect(usualOf([{ at: 'yesterday', value: 1 }, entry(1, 300)], AT)).toBe(300);
    expect(usualOf([entry(1, 300)], 'now')).toBeNull();
  });
});

describe('shownValue', () => {
  it('rounds as the card shows the number', () => {
    expect(shownValue('speed_ms', 286.5)).toBe(287);
    expect(shownValue('speed_ms', 286.49)).toBe(286);
    expect(shownValue('miss_ms', 33.6)).toBe(34);
    expect(shownValue('memory_percent', 84.5)).toBe(85);
    expect(shownValue('set_correct', 7)).toBe(7);
    expect(Object.is(shownValue('miss_ms', -0.2), 0)).toBe(true);
  });

  it('times below a minute to a tenth of a second, from a minute in whole seconds', () => {
    expect(shownValue('table_s', 38.44)).toBe(38.4);
    expect(shownValue('table_s', 38.46)).toBe(38.5);
    expect(shownValue('table_s', 59.94)).toBe(59.9);
    expect(shownValue('table_s', 59.96)).toBe(60);
    expect(shownValue('table_s', 92.4)).toBe(92);
    expect(shownValue('table_s', 92.5)).toBe(93);
  });

  it('is idempotent', () => {
    const kinds: KeyKind[] = ['speed_ms', 'miss_ms', 'table_s', 'memory_percent', 'set_correct'];
    fc.assert(
      fc.property(fc.constantFrom(...kinds), fc.double({ min: 0, max: 10_000, noNaN: true }), (kind, x) => {
        const once = shownValue(kind, x);
        expect(shownValue(kind, once)).toBe(once);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('toleranceOf (spec §7.2)', () => {
  it('speed: max(10 ms, 4 %)', () => {
    expect(toleranceOf('speed_ms', 200)).toBe(10);
    expect(toleranceOf('speed_ms', 301)).toBeCloseTo(12.04, 10);
  });

  it('«Поймай момент»: max(5 ms, 10 %)', () => {
    expect(toleranceOf('miss_ms', 38)).toBeCloseTo(5, 10);
    expect(toleranceOf('miss_ms', 30)).toBe(5);
    expect(toleranceOf('miss_ms', 80)).toBe(8);
  });

  it('tables: max(2 s, 5 %)', () => {
    expect(toleranceOf('table_s', 38.4)).toBe(2);
    expect(toleranceOf('table_s', 98)).toBeCloseTo(4.9, 10);
  });

  it('memory: 5 points', () => {
    expect(toleranceOf('memory_percent', 80)).toBe(5);
    expect(toleranceOf('memory_percent', 20)).toBe(5);
  });

  it('sets: max(1, round(0,1·n)) tasks', () => {
    expect(toleranceOf('set_correct', 7, 10)).toBe(1);
    expect(toleranceOf('set_correct', 14, 20)).toBe(2);
    expect(toleranceOf('set_correct', 4, 6)).toBe(1);
    expect(toleranceOf('set_correct', 12, 16)).toBe(2);
    expect(() => toleranceOf('set_correct', 7)).toThrow(RangeError);
  });
});

describe('verdictOf', () => {
  it('without «обычно»: the first result', () => {
    expect(verdictOf('speed_ms', 286, null)).toBe('first');
    expect(verdictOf('set_correct', 8, null)).toBe('first');
  });

  it('speed at the edges of the tolerance (301 ms: ±12,04)', () => {
    expect(verdictOf('speed_ms', 289, 301)).toBe('usual');
    expect(verdictOf('speed_ms', 288, 301)).toBe('better');
    expect(verdictOf('speed_ms', 313, 301)).toBe('usual');
    expect(verdictOf('speed_ms', 314, 301)).toBe('worse');
  });

  it('memory: 86 % against 80 % is better, 85 % as usual', () => {
    expect(verdictOf('memory_percent', 86, 80)).toBe('better');
    expect(verdictOf('memory_percent', 85, 80)).toBe('usual');
    expect(verdictOf('memory_percent', 75, 80)).toBe('usual');
    expect(verdictOf('memory_percent', 74, 80)).toBe('worse');
  });

  it('sets: 9 of 10 against 7 is better, 8 as usual', () => {
    expect(verdictOf('set_correct', 9, 7, 10)).toBe('better');
    expect(verdictOf('set_correct', 8, 7, 10)).toBe('usual');
    expect(verdictOf('set_correct', 5, 7, 10)).toBe('worse');
  });

  it('«Поймай момент»: less is better', () => {
    expect(verdictOf('miss_ms', 32, 38)).toBe('better');
    expect(verdictOf('miss_ms', 34, 38)).toBe('usual');
    expect(verdictOf('miss_ms', 44, 38)).toBe('worse');
  });

  it('compares the numbers as shown: tenths below a minute, whole seconds from a minute', () => {
    // 42,04 s is shown 42,0 s: 2,0 s from 40,0 s is within the 2 s tolerance (unrounded it would be worse).
    expect(verdictOf('table_s', 42.04, 40)).toBe('usual');
    expect(verdictOf('table_s', 42.06, 40)).toBe('worse');
    expect(verdictOf('table_s', 37.96, 40)).toBe('usual');
    // 105,4 s is shown 1 min 45 s: 5 s from 100 s is within the 5 s tolerance.
    expect(verdictOf('table_s', 105.4, 100)).toBe('usual');
    expect(verdictOf('table_s', 105.5, 100)).toBe('worse');
    expect(verdictOf('table_s', 94.6, 100)).toBe('usual');
    expect(verdictOf('table_s', 94.4, 100)).toBe('better');
    // A tenth-second difference that floating point would make a hair larger than 2 s.
    expect(verdictOf('table_s', 40.4, 38.4)).toBe('usual');
  });

  it('depends only on the shown number and the shown «обычно»', () => {
    const kinds: KeyKind[] = ['speed_ms', 'miss_ms', 'table_s', 'memory_percent', 'set_correct'];
    fc.assert(
      fc.property(
        fc.constantFrom(...kinds),
        fc.double({ min: 0, max: 2000, noNaN: true }),
        fc.option(fc.double({ min: 0, max: 2000, noNaN: true }), { nil: null }),
        fc.integer({ min: 1, max: 40 }),
        (kind, value, usual, n) => {
          const shownUsual = usual === null ? null : shownValue(kind, usual);
          expect(verdictOf(kind, value, usual, n)).toBe(verdictOf(kind, shownValue(kind, value), shownUsual, n));
        },
      ),
      { numRuns: 1000 },
    );
  });
});
