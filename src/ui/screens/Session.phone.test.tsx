import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { onProfile, planFreeSet } from '../../engine/planner';
import { settleUntil } from '../../testing/domFakes';
import { renderWithApp } from '../testUtils';
import Session from './Session';

/**
 * A set on the phone through the real Tauri host (phone spec §3.2; A1's finding): the window command of fullscreen is
 * desktop-only, so on the phone the host never sends it — and a set that starts and ends writes no warning row.
 */

const windowSetFullscreen = vi.fn(() => Promise.reject(new Error('command set_fullscreen not found')));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0.4.0'), onBackButtonPress: vi.fn(), exit: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: () => Promise.resolve(null) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setFullscreen: windowSetFullscreen }) }));
vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: vi.fn() } }));

const { createTauriPlatform } = await import('../../platform/tauri');

afterEach(() => {
  cleanup();
});

async function playToThePauseAndLeave(profile: 'mobile' | 'desktop'): Promise<MemoryRepository> {
  const repo = new MemoryRepository();
  const onExit = vi.fn();
  renderWithApp(<Session plan={onProfile(planFreeSet('mental', 1), profile)} onExit={onExit} onHome={vi.fn()} />, createTauriPlatform(profile), repo);
  await settleUntil(() => document.querySelector('.session [data-screen="instruction"]') !== null, 'the rule');
  await settleUntil(() => {
    if (document.querySelector('.session [data-screen="pause"]') === null) fireEvent.keyDown(window, { key: 'Escape' });
    return document.querySelector('.session [data-screen="pause"]') !== null;
  }, 'the pause');
  fireEvent.click(screen.getByRole('button', { name: 'Завершить сессию' }));
  await settleUntil(() => onExit.mock.calls.length > 0, 'left');
  return repo;
}

describe('fullscreen on the phone (A1 finding 6)', () => {
  it('a set started and left on the phone: the window command is never sent, no warning row in the log', async () => {
    const repo = await playToThePauseAndLeave('mobile');
    expect(windowSetFullscreen).not.toHaveBeenCalled();
    expect((await repo.listLog(50)).filter((r) => r.message.startsWith('Полноэкранный режим'))).toEqual([]);
  });

  it('the laptop app still asks the window for fullscreen (here it fails, as the command does on Android, and says so)', async () => {
    const repo = await playToThePauseAndLeave('desktop');
    expect(windowSetFullscreen).toHaveBeenCalledWith(true);
    await settleUntil(() => true, 'the log');
    expect((await repo.listLog(50)).some((r) => r.message.startsWith('Полноэкранный режим'))).toBe(true);
  });
});
