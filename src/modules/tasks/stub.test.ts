import { describe, expect, it } from 'vitest';
import { createRng } from '../../engine/rng';
import { isStub, stubPattern } from './stub';

describe('stubPattern', () => {
  it('gives a generator definition with empty names, D 0 and a build that is not implemented yet', () => {
    const def = stubPattern('p_reverse', 'generator');
    expect(def).toEqual({
      id: 'p_reverse',
      exercise: 'percent',
      title: '',
      tipName: '',
      advice: '',
      lesson: null,
      dMin: 0,
      dMax: 0,
      source: 'generator',
      build: expect.any(Function) as unknown,
    });
    expect(() => def.build?.(createRng(1), 1000)).toThrow(/^не реализовано$/);
    expect(isStub(def)).toBe(true);
  });

  it('gives a bank definition without build; the owner comes from patternOwner', () => {
    expect(stubPattern('v_antonym', 'bank')).toMatchObject({ id: 'v_antonym', exercise: 'words', source: 'bank', build: null });
    expect(stubPattern('k_fact', 'bank')).toMatchObject({ exercise: 'mock', build: null });
    expect(stubPattern('s_replace', 'generator').exercise).toBe('numseries');
    expect(isStub(stubPattern('l_curated', 'bank'))).toBe(true);
  });
});

describe('isStub', () => {
  it('is false for a definition stubPattern did not make, a copy of a stub too', () => {
    const stub = stubPattern('t_age', 'generator');
    expect(isStub({ ...stub })).toBe(false);
    expect(isStub({ ...stub, title: 'возраст', build: () => null })).toBe(false);
  });
});
