import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { ExportCancelled } from '../../platform/errors';
import { COPY_SAVED } from '../../session/wording/phone';
import { createFakePlatform } from '../../testing/fakePlatform';
import { ProfileContext } from '../profile';
import { renderWithApp } from '../testUtils';
import Settings from './Settings';

/**
 * The copy of the data and the error report on the phone (phone spec §4.5, §7; M-R17, M-R18): one file, the copy in
 * JSON, saved through the system dialog (the platform's exportFile); a dialog closed without a choice says nothing and
 * logs nothing; the laptop keeps its three files and its lines.
 */

const EXPORT = 'Сохранить копию данных';
const REPORT = 'Сохранить отчёт об ошибке';

async function renderSettings(profile: 'mobile' | 'desktop', repo = new MemoryRepository()) {
  const platform = createFakePlatform({ repo, profile, version: '0.5.0', kind: 'tauri' });
  renderWithApp(
    <ProfileContext.Provider value={profile}>
      <Settings readLicence={() => Promise.resolve('')} />
    </ProfileContext.Provider>,
    platform,
    repo,
  );
  await screen.findByText('Версия 0.5.0');
  return { platform, repo };
}

/** Lets the pending promises of the screen settle. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('the copy of the data on the phone (phone spec §7)', () => {
  it('saves one file, trainer-export-{date}.json, and says where to open it on the laptop', async () => {
    const { platform } = await renderSettings('mobile');
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    expect((await screen.findByRole('status')).textContent).toBe(COPY_SAVED);
    expect(COPY_SAVED).toBe('Копия сохранена. На ноутбуке открой её: „Настройки → Дополнительно → Восстановить из копии“.');
    expect(platform.exports).toHaveLength(1);
    expect(platform.exports[0]?.name).toMatch(/^trainer-export-\d{4}-\d{2}-\d{2}\.json$/);
    expect((JSON.parse(platform.exports[0]?.contents ?? '') as { appVersion: string }).appVersion).toBe('0.5.0');
    expect(screen.queryByText('Сохранено:')).toBeNull();
    expect(screen.queryByText(/C:\\Downloads/)).toBeNull();
  });

  it('the dialog closed without a choice: no line, nothing in the log of errors, the buttons free again', async () => {
    const { platform, repo } = await renderSettings('mobile');
    platform.exportFile = () => Promise.reject(new ExportCancelled());
    const button = screen.getByRole<HTMLButtonElement>('button', { name: EXPORT });
    fireEvent.click(button);
    await waitFor(() => { expect(button.disabled).toBe(false); });
    await settle();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await repo.listLog(5)).toEqual([]);
  });

  it('a failed save: «Не удалось сохранить: {причина}», logged', async () => {
    const { platform, repo } = await renderSettings('mobile');
    platform.exportFile = () => Promise.reject(new Error('нет места'));
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    expect((await screen.findByRole('alert')).textContent).toBe('Не удалось сохранить: нет места');
    const log = await repo.listLog(5);
    expect(log[0]).toMatchObject({ level: 'error' });
    expect(log[0]?.message).toContain('нет места');
  });

  it('a second save after a closed dialog works', async () => {
    const { platform } = await renderSettings('mobile');
    const real = platform.exportFile.bind(platform);
    platform.exportFile = () => Promise.reject(new ExportCancelled());
    const button = screen.getByRole<HTMLButtonElement>('button', { name: EXPORT });
    fireEvent.click(button);
    await waitFor(() => { expect(button.disabled).toBe(false); });
    platform.exportFile = real;
    fireEvent.click(button);
    expect((await screen.findByRole('status')).textContent).toBe(COPY_SAVED);
    expect(platform.exports).toHaveLength(1);
  });
});

describe('the error report on the phone (M-R17)', () => {
  it('is there and saves report-*.json through the same exportFile', async () => {
    const { platform } = await renderSettings('mobile');
    fireEvent.click(screen.getByRole('button', { name: REPORT }));
    // The fake platform answers with a path; the phone's dialog gives back the name.
    await screen.findByText(/^Отчёт сохранён: .*report-.*\.json$/);
    expect(platform.exports).toHaveLength(1);
    expect(platform.exports[0]?.name).toMatch(/^report-.*\.json$/);
  });

  it('the dialog closed without a choice: no line and nothing logged', async () => {
    const { platform, repo } = await renderSettings('mobile');
    platform.exportFile = () => Promise.reject(new ExportCancelled());
    const button = screen.getByRole<HTMLButtonElement>('button', { name: REPORT });
    fireEvent.click(button);
    await waitFor(() => { expect(button.disabled).toBe(false); });
    await settle();
    expect(screen.queryByText(/Отчёт сохранён|Не удалось сохранить отчёт/)).toBeNull();
    expect(await repo.listLog(5)).toEqual([]);
  });
});

describe('the laptop keeps its copy (M-R10)', () => {
  it('three files and «Сохранено:» with the paths', async () => {
    const { platform } = await renderSettings('desktop');
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    await screen.findByText('Сохранено:');
    expect(platform.exports.map((e) => e.name.replace(/\d{4}-\d{2}-\d{2}/, 'D'))).toEqual(['trainer-export-D.json', 'blocks-D.csv', 'trials-D.csv']);
    expect(screen.queryByText(COPY_SAVED)).toBeNull();
    expect(screen.getByText(`C:\\Downloads\\${platform.exports[0]?.name ?? ''}`)).toBeTruthy();
  });
});
