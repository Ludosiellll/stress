import { describe, expect, it } from 'vitest';
import { longDivision, longMultiplication } from './column';

describe('column layouts (stub until task L4a)', () => {
  it('longMultiplication and longDivision are not implemented yet', () => {
    expect(() => longMultiplication({ digits: 406, scale: 0 }, { digits: 37, scale: 0 })).toThrow(/^не реализовано$/);
    expect(() => longDivision({ digits: 2484, scale: 0 }, { digits: 23, scale: 0 }, { places: null })).toThrow(/^не реализовано$/);
  });
});
