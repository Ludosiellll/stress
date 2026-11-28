import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PHONE_TYPED_LIMIT_FACTOR, phoneLimitMs } from './logicPace';

/**
 * The time of a typed answer on the phone (phone spec §6, M-R7, M-R18): the limit of the laptop × 1.25, to 100 ms, in
 * one place (buildSet); a choice, the row «0…N» and «Как на тесте» go without it.
 */

describe('phoneLimitMs (phone spec §6)', () => {
  it('a quarter more, to 100 ms', () => {
    expect(PHONE_TYPED_LIMIT_FACTOR).toBe(1.25);
    expect(phoneLimitMs(4000)).toBe(5000);
    // 5125 → 5100: to the nearest 100 ms.
    expect(phoneLimitMs(4100)).toBe(5100);
    expect(phoneLimitMs(30_000)).toBe(37_500);
    expect(phoneLimitMs(4300)).toBe(5400);
  });

  it('a limit that is no time is a RangeError', () => {
    for (const bad of [0, -4000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => phoneLimitMs(bad), String(bad)).toThrow(RangeError);
    }
  });

  it('above every limit a set gives (4 s and more), never more than a quarter and 50 ms above it; a whole number of 100 ms', () => {
    fc.assert(
      fc.property(fc.integer({ min: 40, max: 4000 }).map((x) => x * 100), (limit) => {
        const phone = phoneLimitMs(limit);
        expect(phone).toBeGreaterThan(limit);
        expect(phone).toBeLessThanOrEqual(limit * PHONE_TYPED_LIMIT_FACTOR + 50);
        expect(phone % 100).toBe(0);
      }),
      { numRuns: 1000 },
    );
  });
});
