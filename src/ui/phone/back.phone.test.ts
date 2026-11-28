import { describe, expect, it } from 'vitest';
import type { Route } from '../App';
import { backAction } from './back';

/** The system Back button, screen by screen (phone spec §5): every row of the table. */

const SCREENS: readonly Route['screen'][] = ['home', 'results', 'results-exercise', 'exercises', 'settings', 'session'];

describe('backAction (phone spec §5)', () => {
  it('«Сегодня»: leaves the app', () => {
    expect(backAction('home', false)).toEqual({ kind: 'leave' });
  });

  it('«Результаты», «Упражнения», «Настройки»: to «Сегодня»', () => {
    for (const screen of ['results', 'exercises', 'settings'] as const) expect(backAction(screen, false), screen).toEqual({ kind: 'go', to: 'home' });
  });

  it('the page of an exercise in «Результаты»: back to «Результаты»', () => {
    expect(backAction('results-exercise', false)).toEqual({ kind: 'go', to: 'results' });
  });

  it('a training or a test: the Escape of the laptop (the session decides what it does there)', () => {
    expect(backAction('session', false)).toEqual({ kind: 'escape' });
  });

  it('«Настройки» while a restore writes (the sections locked): nothing, on any screen', () => {
    for (const screen of SCREENS) expect(backAction(screen, true), screen).toEqual({ kind: 'none' });
  });
});
