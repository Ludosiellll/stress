import type { Route } from '../App';

/** What the system Back button does (phone spec §5). */
export type BackAction = { kind: 'escape' } | { kind: 'go'; to: 'home' | 'results' } | { kind: 'leave' } | { kind: 'none' };

/**
 * The table of §5: «Сегодня» leaves the app; a section goes to «Сегодня» (the first tab); the page of an exercise back to
 * «Результаты»; a training or a test is the laptop's Escape (the session decides: the pause, «Прервать?», nothing); while a
 * restore writes (the sections locked) nothing.
 */
export function backAction(screen: Route['screen'], locked: boolean): BackAction {
  if (locked) return { kind: 'none' };
  switch (screen) {
    case 'home':
      return { kind: 'leave' };
    case 'results':
    case 'exercises':
    case 'settings':
      return { kind: 'go', to: 'home' };
    case 'results-exercise':
      return { kind: 'go', to: 'results' };
    case 'session':
      return { kind: 'escape' };
  }
}
