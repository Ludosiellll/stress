import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settleUntil } from '../testing/domFakes';
import { createFakePlatform, type FakePlatform } from '../testing/fakePlatform';
import App from './App';

/**
 * The phone's frame (phone spec §3.2, §4.1, §5): `data-profile` on the root, the tabs at the bottom instead of the top bar,
 * none in a training; the system Back button goes back a section, leaves the app on «Сегодня», and is the laptop's Escape
 * in a training. Without the phone profile the app is the laptop's, unchanged.
 */

const shownScreen = (): string | null => document.querySelector('[data-screen]')?.getAttribute('data-screen') ?? null;
const nav = (): HTMLElement | null => screen.queryByRole('navigation', { name: 'Разделы' });
const inSession = (): boolean => screen.queryByRole('region', { name: 'Сессия' }) !== null;
const START = 'Начать (Enter)';

let escapes = 0;
const countEscape = (e: KeyboardEvent): void => {
  if (e.key === 'Escape') escapes += 1;
};

beforeEach(() => {
  escapes = 0;
  window.addEventListener('keydown', countEscape);
});
afterEach(() => {
  window.removeEventListener('keydown', countEscape);
});

async function renderApp(profile: 'mobile' | 'desktop'): Promise<FakePlatform> {
  const platform = createFakePlatform({ profile });
  render(<App platform={platform} />);
  await settleUntil(() => screen.queryByRole('button', { name: START }) !== null, 'Home');
  return platform;
}

/** Taps a tab of the phone. */
const tap = (name: string): void => {
  fireEvent.click(within(nav() as HTMLElement).getByRole('button', { name }));
};

/** Presses the system Back button, as Android delivers it: outside React's own events. */
function back(platform: FakePlatform): void {
  act(() => {
    platform.back();
  });
}

describe('App on the phone', () => {
  it('html carries data-profile="mobile"; the tabs come after <main>; no top bar', async () => {
    await renderApp('mobile');
    expect(document.documentElement.dataset.profile).toBe('mobile');
    const main = document.querySelector('main');
    expect(main).not.toBeNull();
    expect(screen.getAllByRole('navigation', { name: 'Разделы' })).toHaveLength(1);
    expect((main as HTMLElement).compareDocumentPosition(nav() as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('header.bar')).toBeNull();
    expect(within(nav() as HTMLElement).getByRole('button', { name: 'Сегодня' }).getAttribute('aria-current')).toBe('page');
  });

  it('the tabs go to the sections and mark the current one', async () => {
    await renderApp('mobile');
    for (const [name, id] of [['Результаты', 'results'], ['Упражнения', 'exercises'], ['Настройки', 'settings'], ['Сегодня', 'home']] as const) {
      tap(name);
      await settleUntil(() => shownScreen() === id, id);
      expect(within(nav() as HTMLElement).getByRole('button', { name }).getAttribute('aria-current')).toBe('page');
    }
  });

  it('Back on «Результаты», «Упражнения», «Настройки»: «Сегодня»; on «Сегодня»: the app is left', async () => {
    const platform = await renderApp('mobile');
    for (const [name, id] of [['Результаты', 'results'], ['Упражнения', 'exercises'], ['Настройки', 'settings']] as const) {
      tap(name);
      await settleUntil(() => shownScreen() === id, id);
      back(platform);
      await settleUntil(() => shownScreen() === 'home', `home from ${id}`);
    }
    expect(platform.left).toBe(0);
    back(platform);
    expect(platform.left).toBe(1);
    expect(shownScreen()).toBe('home');
  });

  it('Back on the page of an exercise: «Результаты»', async () => {
    const platform = await renderApp('mobile');
    tap('Результаты');
    await settleUntil(() => document.querySelector('[data-screen="results"] [data-exercise="percent"]') !== null, 'results');
    fireEvent.click(document.querySelector('[data-screen="results"] [data-exercise="percent"]') as HTMLElement);
    await settleUntil(() => shownScreen() === 'results-exercise', 'the page');
    back(platform);
    await settleUntil(() => shownScreen() === 'results', 'results again');
    expect(platform.left).toBe(0);
  });

  it('a training has no tabs; Back there is one Escape: the rule goes to the pause', async () => {
    const platform = await renderApp('mobile');
    fireEvent.click(screen.getByRole('button', { name: START }));
    await settleUntil(() => document.querySelector('.session [data-screen="instruction"]') !== null, 'the rule');
    expect(inSession()).toBe(true);
    expect(nav()).toBeNull();
    // The rule listens a task after it came up (useKeyDown).
    await settleUntil(() => true, 'listening');
    back(platform);
    expect(escapes).toBe(1);
    await settleUntil(() => document.querySelector('.session [data-screen="pause"]') !== null, 'the pause');
    expect(platform.left).toBe(0);
  });

  it('the plan the card starts is the phone plan', async () => {
    await renderApp('mobile');
    expect(document.querySelector('[data-part="reaction"]')).toBeNull();
    expect(document.querySelectorAll('[data-part]')).toHaveLength(1);
  });
});

describe('App on the laptop (decision M-R10)', () => {
  it('html carries data-profile="desktop"; the top bar comes before <main>; Back is nobody’s', async () => {
    const platform = await renderApp('desktop');
    expect(document.documentElement.dataset.profile).toBe('desktop');
    const bar = document.querySelector('header.bar');
    expect(bar).not.toBeNull();
    expect((bar as HTMLElement).compareDocumentPosition(document.querySelector('main') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('.tabbar')).toBeNull();
    expect(document.querySelectorAll('[data-part]')).toHaveLength(2);
    back(platform);
    expect(platform.left).toBe(0);
    expect(escapes).toBe(0);
  });
});
