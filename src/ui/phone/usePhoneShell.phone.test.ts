import { cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { createAudioOut } from '../../runtime/audio/audioOut';
import { createFakePlatform, type FakePlatform } from '../../testing/fakePlatform';
import { AppContext } from '../AppContext';
import { usePhoneShell } from './usePhoneShell';

/**
 * The phone's shell (phone spec §3.3, §5): the system Back button calls the shell's handler; the app hidden in the middle
 * of a task of a set (a call, «Домой», the screen off) presses Escape once, as the laptop key does — on no other screen.
 */

let platform: FakePlatform;
let escapes: number;
const countEscape = (e: KeyboardEvent): void => {
  if (e.key === 'Escape') escapes += 1;
};

function setVisibility(state: 'hidden' | 'visible'): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  Object.defineProperty(document, 'hidden', { value: state === 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** A session window with one screen of `screen` in `phase` (the markup the set screen draws). */
function showScreen(screen: string, phase?: string): void {
  document.body.innerHTML = `<main><section class="session"><div data-screen="${screen}"${phase === undefined ? '' : ` data-phase="${phase}"`}></div></section></main>`;
}

function render(enabled: boolean, onBack: () => void = vi.fn()) {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(AppContext.Provider, { value: { platform, repo: new MemoryRepository(), audio: createAudioOut(null) } }, children);
  return renderHook((props: { enabled: boolean; onBack: () => void }) => { usePhoneShell(props); }, { wrapper, initialProps: { enabled, onBack } });
}

beforeEach(() => {
  platform = createFakePlatform({ profile: 'mobile' });
  escapes = 0;
  window.addEventListener('keydown', countEscape);
});

afterEach(() => {
  cleanup();
  window.removeEventListener('keydown', countEscape);
  setVisibility('visible');
  document.body.innerHTML = '';
});

describe('usePhoneShell: the app hidden (phone spec §5)', () => {
  it('hidden while a task of a set is on screen: exactly one Escape, on the window (the document never sees it)', () => {
    render(true);
    showScreen('taskset', 'task');
    let onDocument = 0;
    const inDocument = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onDocument += 1;
    };
    document.addEventListener('keydown', inDocument, true);
    setVisibility('hidden');
    document.removeEventListener('keydown', inDocument, true);
    expect(escapes).toBe(1);
    expect(onDocument).toBe(0);
  });

  it('the Escape is the laptop key: key and code «Escape», cancelable, bubbling', () => {
    render(true);
    showScreen('taskset', 'task');
    let event: KeyboardEvent | null = null;
    const grab = (e: KeyboardEvent): void => {
      event = e;
    };
    window.addEventListener('keydown', grab);
    setVisibility('hidden');
    window.removeEventListener('keydown', grab);
    expect(event).toMatchObject({ key: 'Escape', code: 'Escape', cancelable: true, bubbles: true });
  });

  it('hidden on the feedback of a task, the rule, a result, the test, the pause or outside a session: no Escape', () => {
    render(true);
    for (const [screen, phase] of [['taskset', 'feedback'], ['instruction'], ['result'], ['mock'], ['pause'], ['mistakes']] as const) {
      showScreen(screen, phase);
      setVisibility('hidden');
      setVisibility('visible');
    }
    document.body.innerHTML = '<main><div data-screen="home"></div></main>';
    setVisibility('hidden');
    // A set screen outside the session window is not a running set (a gallery, a probe).
    document.body.innerHTML = '<main><div data-screen="taskset" data-phase="task"></div></main>';
    setVisibility('hidden');
    expect(escapes).toBe(0);
  });

  it('visible again: no Escape', () => {
    render(true);
    showScreen('taskset', 'task');
    setVisibility('visible');
    expect(escapes).toBe(0);
  });

  it('not enabled (the laptop, the database not open): no Escape, no Back', () => {
    const onBack = vi.fn();
    render(false, onBack);
    showScreen('taskset', 'task');
    setVisibility('hidden');
    platform.back();
    expect(escapes).toBe(0);
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe('usePhoneShell: the system Back button', () => {
  it('each press calls onBack — the latest one given; after unmount none', () => {
    const first = vi.fn();
    const second = vi.fn();
    const hook = render(true, first);
    platform.back();
    expect(first).toHaveBeenCalledTimes(1);
    hook.rerender({ enabled: true, onBack: second });
    platform.back();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
    hook.unmount();
    platform.back();
    expect(second).toHaveBeenCalledTimes(1);
    expect(escapes).toBe(0);
  });

  it('unmounted: hiding the app presses nothing', () => {
    const hook = render(true);
    hook.unmount();
    showScreen('taskset', 'task');
    setVisibility('hidden');
    expect(escapes).toBe(0);
  });
});
