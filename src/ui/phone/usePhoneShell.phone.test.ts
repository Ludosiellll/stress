import { cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { createAudioOut } from '../../runtime/audio/audioOut';
import { createFakePlatform, type FakePlatform } from '../../testing/fakePlatform';
import { AppContext } from '../AppContext';
import { pressEscape } from './escape';
import { HIDDEN_RETRIES, HIDDEN_RETRY_MS, usePhoneShell } from './usePhoneShell';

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

/**
 * A session window with one screen of `screen` in `phase` (the markup the set screen draws); `auto` — the feedback of a
 * right answer, which brings the next task by itself (`data-auto`, M-R21).
 */
function showScreen(screen: string, phase?: string, auto = false): void {
  document.body.innerHTML = `<main><section class="session"><div data-screen="${screen}"${phase === undefined ? '' : ` data-phase="${phase}"`}${auto ? ' data-auto=""' : ''}><h2>Задачи · задание 4 из 8</h2></div></section></main>`;
}

function render(enabled: boolean, onBack: () => void = vi.fn(), repo = new MemoryRepository()) {
  const wrapper = ({ children }: { children: ReactNode }) => createElement(AppContext.Provider, { value: { platform, repo, audio: createAudioOut(null) } }, children);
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

  it('hidden in the pause after a right answer, before the next task comes by itself: exactly one Escape (M-R21)', () => {
    render(true);
    showScreen('taskset', 'feedback', true);
    setVisibility('hidden');
    expect(escapes).toBe(1);
  });

  it('hidden on the feedback of a wrong answer (it waits for «Дальше», no clock runs): no Escape (M-R21)', () => {
    render(true);
    showScreen('taskset', 'feedback');
    setVisibility('hidden');
    expect(escapes).toBe(0);
  });

  it('Back and hiding at the same moment on a task: one Escape, not two', () => {
    render(true, pressEscape);
    showScreen('taskset', 'task');
    platform.back();
    setVisibility('hidden');
    expect(escapes).toBe(1);
    // A changed screen is another moment: hidden on it, the Escape goes.
    setVisibility('visible');
    showScreen('taskset', 'feedback', true);
    setVisibility('hidden');
    expect(escapes).toBe(2);
  });

  it('a hide a moment later than Back is not held back (a Back the screen missed must not cost the task)', async () => {
    render(true, pressEscape);
    showScreen('taskset', 'task');
    platform.back();
    await new Promise((resolve) => setTimeout(resolve, 0));
    setVisibility('hidden');
    expect(escapes).toBe(2);
  });

  it('Back pressed again on the same screen is sent again (a press lost before the screen listened is not swallowed)', () => {
    render(true, pressEscape);
    showScreen('taskset', 'task');
    platform.back();
    platform.back();
    expect(escapes).toBe(2);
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

describe('usePhoneShell: an Escape nobody took is sent again while the app stays hidden', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('the set still runs after the wait (the screen did not listen yet): the Escape again, until the pause is up', () => {
    render(true);
    showScreen('taskset', 'task');
    setVisibility('hidden');
    expect(escapes).toBe(1);
    vi.advanceTimersByTime(HIDDEN_RETRY_MS);
    expect(escapes).toBe(2);
    vi.advanceTimersByTime(HIDDEN_RETRY_MS);
    expect(escapes).toBe(3);
    // The session took it: the pause is on screen, nothing more is sent.
    showScreen('pause');
    vi.advanceTimersByTime(HIDDEN_RETRY_MS * HIDDEN_RETRIES);
    expect(escapes).toBe(3);
  });

  it('never more than the first Escape and HIDDEN_RETRIES more', () => {
    render(true);
    showScreen('taskset', 'task');
    setVisibility('hidden');
    vi.advanceTimersByTime(HIDDEN_RETRY_MS * (HIDDEN_RETRIES + 10));
    expect(escapes).toBe(1 + HIDDEN_RETRIES);
  });

  it('the app shown again, or the shell gone: nothing more is sent', () => {
    const shell = render(true);
    showScreen('taskset', 'task');
    setVisibility('hidden');
    setVisibility('visible');
    vi.advanceTimersByTime(HIDDEN_RETRY_MS * 3);
    expect(escapes).toBe(1);
    setVisibility('hidden');
    expect(escapes).toBe(2);
    shell.unmount();
    vi.advanceTimersByTime(HIDDEN_RETRY_MS * 3);
    expect(escapes).toBe(2);
  });

  it('hidden on a wrong answer\'s feedback: nothing then, nothing later', () => {
    render(true);
    showScreen('taskset', 'feedback');
    setVisibility('hidden');
    vi.advanceTimersByTime(HIDDEN_RETRY_MS * 3);
    expect(escapes).toBe(0);
  });
});

describe('usePhoneShell: the system Back button', () => {
  it('a Back handler the system did not take is written to the app log (M-R21): the error report shows it', async () => {
    const repo = new MemoryRepository();
    platform = { ...createFakePlatform({ profile: 'mobile' }), onBack: (_handler, onError) => {
      onError?.(new Error('not allowed: plugin:app|register_listener'));
      return () => undefined;
    } };
    render(true, vi.fn(), repo);
    await vi.waitFor(async () => {
      expect((await repo.listLog(10)).map((r) => [r.level, r.message])).toEqual([['error', 'Кнопка «Назад» не подключена: not allowed: plugin:app|register_listener']]);
    });
  });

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
