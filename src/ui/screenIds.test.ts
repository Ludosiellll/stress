import { describe, expect, it } from 'vitest';
import { dataAction, dataNav, dataScreen, SCREEN_IDS } from './screenIds';

/** The data-screen values of spec §8.14, every row of its table; `summary` of 0.3.0 is gone with task U4b1. */
const SPEC_8_14 = [
  'home',
  'results',
  'results-exercise',
  'results-check',
  'exercises',
  'lesson-page',
  'settings',
  'loading',
  'intro',
  'checking',
  'warn',
  'start-failed',
  'instruction',
  'lesson',
  'rest',
  'result',
  'mistakes',
  'done',
  'wellbeing',
  'reaction',
  'table',
  'memory',
  'series',
  'taskset',
  'mock',
  'mock-result',
  'pause',
  'notice',
  'fatigue',
  'save-error',
  'history-error',
  'crash',
];

describe('SCREEN_IDS', () => {
  it('has no value twice', () => {
    expect(new Set(SCREEN_IDS).size).toBe(SCREEN_IDS.length);
  });

  it('has every value of §8.14 and the two error screens of §8.12, nothing else', () => {
    expect([...SCREEN_IDS].sort()).toEqual([...SPEC_8_14, 'boot-error', 'load-error'].sort());
  });

  it('the attribute helpers spread into a root or a button', () => {
    expect(dataScreen('home')).toEqual({ 'data-screen': 'home' });
    expect(dataAction('primary')).toEqual({ 'data-action': 'primary' });
    expect(dataNav('results')).toEqual({ 'data-nav': 'results' });
  });
});
