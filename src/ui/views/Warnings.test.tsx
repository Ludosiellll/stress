import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { frameStamps as frames } from '../../testing/domFakes';
import { createFakePlatform } from '../../testing/fakePlatform';
import { renderWithApp } from '../testUtils';
import Warnings from './Warnings';

function renderWarnings(charging: boolean | null, measured: Promise<number[]>) {
  const platform = createFakePlatform({ charging });
  const onReady = vi.fn();
  const onBack = vi.fn();
  const measureFrames = vi.fn(() => measured);
  renderWithApp(<Warnings measureFrames={measureFrames} onReady={onReady} onBack={onBack} />, platform, platform.repo);
  return { onReady, onBack, measureFrames };
}

describe('Warnings', () => {
  it('measures, then goes on by itself when power and frames are fine', async () => {
    const { onReady, measureFrames } = renderWarnings(true, Promise.resolve(frames(61, 1000 / 60)));
    expect(screen.getByText('Проверка экрана и питания…')).toBeTruthy();
    expect(document.querySelector('[data-screen]')?.getAttribute('data-screen')).toBe('checking');
    await waitFor(() => {
      expect(onReady).toHaveBeenCalledTimes(1);
    });
    expect(onReady.mock.calls[0]?.[0]).toBeCloseTo(1000 / 60, 6);
    expect(measureFrames).toHaveBeenCalled();
    expect(screen.queryByText(/Подключи зарядку/)).toBeNull();
  });

  it('unknown power is not a reason to stop', async () => {
    const { onReady } = renderWarnings(null, Promise.resolve(frames(61, 1000 / 60)));
    await waitFor(() => {
      expect(onReady).toHaveBeenCalledTimes(1);
    });
  });

  it('on battery: warns and offers «Продолжить всё равно» / «Назад»', async () => {
    const { onReady, onBack } = renderWarnings(false, Promise.resolve(frames(61, 10)));
    expect(await screen.findByText(/^Подключи зарядку и включи режим максимальной производительности/)).toBeTruthy();
    expect(screen.getByText('Ноутбук работает от батареи.')).toBeTruthy();
    expect(document.querySelector('[data-screen]')?.getAttribute('data-screen')).toBe('warn');
    expect(screen.getByRole('button', { name: 'Продолжить всё равно' }).getAttribute('data-action')).toBe('primary');
    expect(screen.getByRole('button', { name: 'Назад' }).getAttribute('data-action')).toBe('secondary');
    expect(onReady).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить всё равно' }));
    expect(onReady).toHaveBeenCalledWith(10);
  });

  it('warns about dropped frames above 5 % with its own headline when charging', async () => {
    renderWarnings(true, Promise.resolve(frames(61, 10, 10)));
    expect(await screen.findByText('Пропущено кадров: 10 % (норма — до 5 %).')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'Экран пропускает кадры. Закрой лишние программы и включи режим максимальной производительности.',
    );
  });

  it('on battery with dropped frames the battery headline leads and the frames are listed', async () => {
    renderWarnings(false, Promise.resolve(frames(61, 10, 10)));
    expect(await screen.findByText('Пропущено кадров: 10 % (норма — до 5 %).')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/^Подключи зарядку/);
  });

  it('a failed measurement warns and continues with 60 Hz', async () => {
    const { onReady } = renderWarnings(true, Promise.resolve([1, 2, 3]));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Не удалось проверить экран.');
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить всё равно' }));
    expect(onReady).toHaveBeenCalledWith(1000 / 60);
  });

  it('on battery a failed measurement is listed under the battery headline', async () => {
    renderWarnings(false, Promise.resolve([1, 2, 3]));
    expect(await screen.findByText('Не удалось проверить экран.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/^Подключи зарядку/);
  });

  it('stops the measurement when unmounted', () => {
    const platform = createFakePlatform({ charging: true });
    let signal: AbortSignal | null = null;
    const { unmount } = renderWithApp(
      <Warnings
        measureFrames={(s) => {
          signal = s;
          return new Promise<number[]>(() => undefined);
        }}
        onReady={vi.fn()}
        onBack={vi.fn()}
      />,
      platform,
      platform.repo,
    );
    unmount();
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
  });

  it('Escape goes back', async () => {
    const { onBack } = renderWarnings(false, Promise.resolve(frames(61, 10)));
    await screen.findByRole('button', { name: 'Назад' });
    await waitFor(() => {
      fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
      expect(onBack).toHaveBeenCalled();
    });
  });
});
