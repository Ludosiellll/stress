import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { exportBundle } from '../../data/export';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, session, trial } from '../../data/repository.contract';
import type { FlaggedItem } from '../../engine/types';
import type { AudioOut, StressorHandle } from '../../runtime/audio/audioOut';
import { findForbidden } from '../../session/wording/glossary';
import { settleUntil } from '../../testing/domFakes';
import { createFakePlatform, type FakePlatformOptions } from '../../testing/fakePlatform';
import { renderWithApp } from '../testUtils';
import Settings, { LICENCE_FILES, SOUND_UNLOCK_WAIT_MS, type SettingsProps } from './Settings';

const CHECK = 'Проверить (3 секунды)';
const EXPORT = 'Сохранить копию данных';
const CHOOSE = 'Восстановить из копии';
const NOTE = 'Клавиатура отвечает чуть медленнее, чем кнопка прибора. Сравнивай результаты со своими прошлыми.';
const BATTERY = 'Подключи зарядку: на батарее время реакции измеряется неточно.';
const SMOOTH = 'Экран работает ровно';
const RATE_60 = 'Экран: 60 кадров в секунду';

function frames(count: number, step: number, hiccupEvery = 0): number[] {
  const out: number[] = [];
  let t = 1000;
  for (let i = 0; i < count; i++) {
    out.push(t);
    t += hiccupEvery > 0 && i % hiccupEvery === hiccupEvery - 1 ? step * 3 : step;
  }
  return out;
}

/** The data-screen of the screen on display (spec §8.14). */
const shownScreen = (): string | null => document.querySelector('[data-screen]')?.getAttribute('data-screen') ?? null;
/** «Дополнительно». */
const more = (): HTMLDetailsElement => {
  const d = document.querySelector<HTMLDetailsElement>('[data-screen="settings"] details');
  if (d === null) throw new Error('no «Дополнительно»');
  return d;
};
/** Opens «Дополнительно» (jsdom draws a closed <details> the same: the test opens it as the user would). */
const openMore = (): void => {
  act(() => {
    more().open = true;
  });
};
const pressed = (name: string): string | null => screen.getByRole('button', { name }).getAttribute('aria-pressed');

async function renderSettings(
  { audio, ...options }: FakePlatformOptions & { audio?: AudioOut } = {},
  measureFrames: Mock<(signal: AbortSignal) => Promise<number[]>> = vi.fn(() => Promise.resolve(frames(181, 1000 / 60))),
  extra: Partial<SettingsProps> = {},
) {
  const repo = options.repo ?? new MemoryRepository();
  const platform = createFakePlatform({ ...options, repo });
  const onNavLock = vi.fn();
  const onTheme = vi.fn();
  const view = renderWithApp(<Settings onNavLock={onNavLock} onTheme={onTheme} measureFrames={measureFrames} {...extra} />, platform, repo, audio);
  await screen.findByText(/^Версия /);
  openMore();
  return { repo, platform, onNavLock, onTheme, measureFrames, view };
}

describe('Settings: the page (spec §8.11; mockup frame 9б)', () => {
  it('the root is settings, «Загрузка…» is loading; no «Назад» and no title: the sections are in the top bar', async () => {
    const repo = new MemoryRepository();
    renderWithApp(<Settings />, createFakePlatform({ repo }), repo);
    expect(shownScreen()).toBe('loading');
    await screen.findByText(/^Версия /);
    expect(shownScreen()).toBe('settings');
    expect(screen.getByRole('region', { name: 'Настройки' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Назад' })).toBeNull();
    expect(document.querySelector('[data-nav]')).toBeNull();
  });

  it('four blocks on view, the rest folded in «Дополнительно»', async () => {
    const repo = new MemoryRepository();
    renderWithApp(<Settings />, createFakePlatform({ repo }), repo);
    await screen.findByText(/^Версия /);
    const blocks = [...document.querySelectorAll('[data-screen="settings"] > section.set')];
    expect(blocks.map((b) => b.querySelector('h2')?.textContent)).toEqual(['Дата теста', 'Кнопки', 'Громкость помех', 'Оформление']);
    expect(more().open).toBe(false);
    expect(more().querySelector('summary')?.textContent).toBe('Дополнительно проверка компьютера, копия данных, версия');
    for (const name of [CHECK, EXPORT, CHOOSE, 'Сохранить отчёт об ошибке', 'Лицензии шрифтов']) {
      expect(more().contains(screen.getByRole('button', { name })), name).toBe(true);
    }
    expect(more().contains(screen.getByRole('checkbox', { name: 'Менять кнопки по дням' }))).toBe(true);
  });

  it('the small lines of each block, as the spec writes them', async () => {
    await renderSettings();
    for (const text of [
      'Чем отвечать в упражнениях на реакцию.',
      'Помехи звучат в некоторых упражнениях на реакцию. Лучше в наушниках.',
      NOTE,
      'В половине дней — твои кнопки, в остальные — две другие схемы по очереди.',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  it('no word of the glossary anywhere on the page, folded part and the check result included (§12.4)', async () => {
    await renderSettings({ version: '1.2.3', charging: false }, vi.fn(() => Promise.resolve(frames(101, 1000 / 60, 10))));
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(BATTERY);
    expect(findForbidden(document.querySelector('[data-screen="settings"]')?.textContent ?? '')).toEqual([]);
  });

  it('shows the version; Escape does nothing on a section (§8.1)', async () => {
    const { onNavLock } = await renderSettings({ version: '1.2.3' });
    expect(screen.getByText('Версия 1.2.3')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(shownScreen()).toBe('settings');
    expect(onNavLock).not.toHaveBeenCalled();
  });

  it('tells in the web build that nothing is kept', async () => {
    await renderSettings({ kind: 'web' });
    expect(screen.getByText('Веб-версия: данные хранятся только до закрытия страницы.')).toBeTruthy();
  });
});

describe('Settings: buttons, date, theme', () => {
  it('shows the saved buttons and saves new ones at once', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ layout: 'pult' });
    await renderSettings({ repo });
    expect(screen.getByRole('group', { name: 'Кнопки' })).toBeTruthy();
    expect(['Клавиатура', 'Мышь', 'Стрелки и цифры'].map(pressed)).toEqual(['false', 'false', 'true']);
    fireEvent.click(screen.getByRole('button', { name: 'Мышь' }));
    await waitFor(async () => {
      expect((await repo.getSettings()).layout).toBe('mouse');
    });
    expect(pressed('Мышь')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Клавиатура' }));
    await waitFor(async () => {
      expect((await repo.getSettings()).layout).toBe('keyboard');
    });
  });

  it('«Менять кнопки по дням» is on by default and saves layoutRotation (F9)', async () => {
    const { repo } = await renderSettings();
    const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Менять кнопки по дням' });
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await waitFor(async () => {
      expect((await repo.getSettings()).layoutRotation).toBe(false);
    });
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(async () => {
      expect((await repo.getSettings()).layoutRotation).toBe(true);
    });
  });

  it('shows a saved rotation that is off', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ layoutRotation: false });
    await renderSettings({ repo });
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Менять кнопки по дням' }).checked).toBe(false);
  });

  it('saves the test date and «Убрать дату» clears it', async () => {
    const { repo } = await renderSettings();
    const input = screen.getByLabelText<HTMLInputElement>('Дата теста');
    expect(input.type).toBe('date');
    fireEvent.change(input, { target: { value: '2026-12-01' } });
    await waitFor(async () => {
      expect((await repo.getSettings()).testDate).toBe('2026-12-01');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Убрать дату' }));
    await waitFor(async () => {
      expect((await repo.getSettings()).testDate).toBeNull();
    });
    expect(input.value).toBe('');
  });

  it('«Оформление»: light by default; «Тёмное» saves the theme and tells the app at once (§9.2)', async () => {
    const { repo, onTheme } = await renderSettings();
    expect(screen.getByRole('group', { name: 'Оформление' })).toBeTruthy();
    expect([pressed('Светлое'), pressed('Тёмное')]).toEqual(['true', 'false']);
    fireEvent.click(screen.getByRole('button', { name: 'Тёмное' }));
    expect(onTheme).toHaveBeenLastCalledWith('dark');
    expect(pressed('Тёмное')).toBe('true');
    await waitFor(async () => {
      expect((await repo.getSettings()).theme).toBe('dark');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Светлое' }));
    expect(onTheme).toHaveBeenLastCalledWith('light');
    await waitFor(async () => {
      expect((await repo.getSettings()).theme).toBe('light');
    });
  });

  it('shows a saved dark theme', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ theme: 'dark' });
    const { onTheme } = await renderSettings({ repo });
    expect(pressed('Тёмное')).toBe('true');
    expect(onTheme).not.toHaveBeenCalled();
  });
});

describe('Settings: the computer check', () => {
  it('always shows the permanent note', async () => {
    await renderSettings();
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it('measures frames, says the result in words and saves it', async () => {
    const { repo, measureFrames } = await renderSettings({ charging: true });
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(RATE_60);
    expect(measureFrames).toHaveBeenCalledTimes(1);
    expect(screen.getByText(SMOOTH)).toBeTruthy();
    expect(screen.getByText('Точность замера реакции — около 17 мс')).toBeTruthy();
    expect(screen.getByText(/^Проверено \d+ [а-я]+ в \d\d:\d\d$/)).toBeTruthy();
    expect(screen.queryByText(BATTERY)).toBeNull();
    const saved = JSON.parse((await repo.getSettings()).lastSelfCheckJson ?? 'null') as Record<string, unknown>;
    expect(saved).toMatchObject({ charging: true });
    expect(saved['hz']).toBeCloseTo(60, 5);
    expect(typeof saved['at']).toBe('string');
  });

  it('warns on battery power', async () => {
    await renderSettings({ charging: false });
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(BATTERY);
    expect(screen.getByText(SMOOTH)).toBeTruthy();
  });

  it('says the screen stutters when more than 5 % of the frames are dropped', async () => {
    await renderSettings({ charging: true }, vi.fn(() => Promise.resolve(frames(101, 1000 / 60, 10))));
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText('Экран подтормаживает: пропущено 10 % кадров');
    expect(screen.queryByText(SMOOTH)).toBeNull();
  });

  it('judges the rounded percentage that is displayed (5 % is not above 5 %)', async () => {
    // 1 hiccup in 20 gaps = 5 %.
    await renderSettings({ charging: true }, vi.fn(() => Promise.resolve(frames(21, 1000 / 60, 20))));
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(SMOOTH);
  });

  it('unknown power says nothing about it', async () => {
    await renderSettings({ charging: null });
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(RATE_60);
    expect(screen.queryByText(BATTERY)).toBeNull();
  });

  it('shows the previous result after a restart; «Дополнительно» stays folded until opened', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({
      lastSelfCheckJson: JSON.stringify({ at: '2026-10-10T08:00:00.000Z', hz: 144, intervalMs: 6.94, jitterMs: 0.3, droppedRatio: 0.01, charging: true }),
    });
    renderWithApp(<Settings />, createFakePlatform({ repo }), repo);
    await screen.findByText(/^Версия /);
    expect(more().open).toBe(false);
    openMore();
    expect(screen.getByText('Экран: 144 кадра в секунду')).toBeTruthy();
    expect(screen.getByText('Точность замера реакции — около 7 мс')).toBeTruthy();
  });

  it('reports a failed measurement instead of crashing', async () => {
    const { repo } = await renderSettings({}, vi.fn(() => Promise.resolve([1, 2, 3])));
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(/^Не удалось проверить компьютер: /);
    expect((await repo.getSettings()).lastSelfCheckJson).toBeNull();
  });

  it('a fresh warning is an alert, a stored one a status', async () => {
    const { repo, view } = await renderSettings({ charging: false });
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(BATTERY);
    expect(screen.getByText(BATTERY).getAttribute('role')).toBe('alert');
    view.unmount();
    renderWithApp(<Settings />, createFakePlatform({ repo }), repo);
    await screen.findByText(BATTERY);
    expect(screen.getByText(BATTERY).getAttribute('role')).toBe('status');
  });
});

describe('Settings: copy of the data, report, licences', () => {
  async function seeded(): Promise<MemoryRepository> {
    const repo = new MemoryRepository();
    await repo.createSession(session('s1', '2026-10-01T08:00:00.000Z'));
    await repo.addBlock(block('b1', 's1', '2026-10-01T08:01:00.000Z'), [trial('t1', 'b1', 0)], []);
    return repo;
  }

  it('«Сохранить копию данных» writes three files, CSV with BOM, and shows where they went', async () => {
    const repo = await seeded();
    const { platform } = await renderSettings({ repo, version: '1.2.3' });
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    await screen.findByText(/Сохранено/);
    expect(platform.exports).toHaveLength(3);
    const [json, blocks, trials] = platform.exports;
    expect(json?.name).toMatch(/^trainer-export-\d{4}-\d{2}-\d{2}\.json$/);
    expect(blocks?.name).toMatch(/^blocks-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(trials?.name).toMatch(/^trials-\d{4}-\d{2}-\d{2}\.csv$/);
    expect((JSON.parse(json?.contents ?? '') as { appVersion: string }).appVersion).toBe('1.2.3');
    for (const csv of [blocks, trials]) {
      expect(csv?.contents.startsWith('\uFEFF')).toBe(true);
      expect(csv?.contents.length).toBeGreaterThan(1);
    }
    expect(blocks?.contents.slice(1)).toMatch(/^id;sessionId;module;/);
    expect(trials?.contents.slice(1)).toMatch(/^id;blockId;idx;/);
    expect(screen.getByText(`C:\\Downloads\\${blocks?.name ?? ''}`)).toBeTruthy();
  });

  it('no computer check while a copy is written (no concurrent measurement)', async () => {
    const repo = await seeded();
    const { platform, measureFrames } = await renderSettings({ repo });
    let release: () => void = () => undefined;
    platform.exportFile = () => new Promise((resolve) => { release = () => { resolve('C:\\Downloads\\x'); }; });
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    const checkButton = screen.getByRole<HTMLButtonElement>('button', { name: CHECK });
    await waitFor(() => { expect(checkButton.disabled).toBe(true); });
    fireEvent.click(checkButton);
    expect(measureFrames).not.toHaveBeenCalled();
    release();
  });

  it('shows an error and logs it when a file cannot be written', async () => {
    const repo = await seeded();
    const { platform } = await renderSettings({ repo });
    platform.exportFile = () => Promise.reject(new Error('нет места'));
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    await screen.findByText(/Не удалось сохранить.*нет места/);
    const log = await repo.listLog(5);
    expect(log[0]).toMatchObject({ level: 'error' });
    expect(log[0]?.message).toContain('Экспорт');
  });

  it('saves the error report as report-YYYY-MM-DD-HHmm.json', async () => {
    const { platform } = await renderSettings({ version: '2.0.0', kind: 'tauri' });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить отчёт об ошибке' }));
    await screen.findByText(/Отчёт сохранён/);
    expect(platform.exports).toHaveLength(1);
    expect(platform.exports[0]?.name).toMatch(/^report-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(JSON.parse(platform.exports[0]?.contents ?? '')).toMatchObject({ appVersion: '2.0.0', platform: 'tauri' });
  });

  it('«Лицензии шрифтов» opens the texts of the three font licences of the build (§9.4)', async () => {
    const readLicence = vi.fn((file: string) => Promise.resolve(`Copyright … ${file}\nSIL OPEN FONT LICENSE Version 1.1`));
    await renderSettings({}, undefined, { readLicence });
    expect(LICENCE_FILES.map((l) => l.file)).toEqual(['golos-text-OFL.txt', 'ibm-plex-mono-OFL.txt', 'caveat-OFL.txt']);
    const link = screen.getByRole('button', { name: 'Лицензии шрифтов' });
    expect(link.classList.contains('link')).toBe(true);
    expect(link.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(link);
    await screen.findByText(/caveat-OFL\.txt/);
    expect(link.getAttribute('aria-expanded')).toBe('true');
    expect(readLicence.mock.calls.map((c) => c[0])).toEqual(['golos-text-OFL.txt', 'ibm-plex-mono-OFL.txt', 'caveat-OFL.txt']);
    const texts = screen.getByRole('region', { name: 'Лицензии шрифтов' });
    expect(within(texts).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Golos Text', 'IBM Plex Mono', 'Caveat']);
    expect(within(texts).getByText(/golos-text-OFL\.txt/).tagName).toBe('PRE');
    // A second click folds them again.
    fireEvent.click(link);
    expect(screen.queryByRole('region', { name: 'Лицензии шрифтов' })).toBeNull();
  });

  it('a licence that cannot be read says so', async () => {
    await renderSettings({}, undefined, { readLicence: () => Promise.reject(new Error('нет файла')) });
    fireEvent.click(screen.getByRole('button', { name: 'Лицензии шрифтов' }));
    expect(await screen.findByText('Не удалось открыть лицензии: нет файла')).toBeTruthy();
  });
});

describe('Settings: the flagged tasks (spec §3.9, §8.11)', () => {
  const flag = (seed: number): FlaggedItem => ({ pattern: 'v_antonym', seed, targetD: 900, given: '#2', at: '2026-11-27T10:00:00.000Z', appVersion: '0.4.0' });

  it('«Дополнительно» shows «Отмеченные задания: {N}»; «Вернуть все» empties the list', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ flaggedItems: [flag(1), flag(2), flag(3)] });
    await renderSettings({ repo });
    const row = screen.getByText('Отмеченные задания: 3');
    expect(row.closest('details')).toBe(more());
    fireEvent.click(screen.getByRole('button', { name: 'Вернуть все' }));
    await screen.findByText('Отмеченные задания: 0');
    expect((await repo.getSettings()).flaggedItems).toEqual([]);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Вернуть все' }).disabled).toBe(true);
  });

  it('nothing flagged: «Отмеченные задания: 0», and «Вернуть все» has nothing to do', async () => {
    await renderSettings();
    expect(screen.getByText('Отмеченные задания: 0')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Вернуть все' }).disabled).toBe(true);
  });

  it('a failed «Вернуть все» keeps the list and says so', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ flaggedItems: [flag(1), flag(2)] });
    await renderSettings({ repo });
    vi.spyOn(repo, 'saveSettings').mockRejectedValueOnce(new Error('диск полон'));
    fireEvent.click(screen.getByRole('button', { name: 'Вернуть все' }));
    await screen.findByText('Не удалось сохранить настройку «Отмеченные задания»: диск полон.');
    expect(screen.getByText('Отмеченные задания: 2')).toBeTruthy();
    expect((await repo.getSettings()).flaggedItems).toHaveLength(2);
  });
});

describe('Settings failures and cancellation', () => {
  it('shows a load failure and logs it; the top bar leads away from it', async () => {
    const repo = new MemoryRepository();
    vi.spyOn(repo, 'getSettings').mockRejectedValue(new Error('база недоступна'));
    renderWithApp(<Settings />, createFakePlatform({ repo }), repo);
    await screen.findByText(/Не удалось загрузить настройки: база недоступна/);
    expect(shownScreen()).toBe('load-error');
    expect(screen.queryByRole('button', { name: 'Назад' })).toBeNull();
    await waitFor(async () => {
      expect((await repo.listLog(5)).some((r) => r.level === 'error' && r.message.includes('база недоступна'))).toBe(true);
    });
  });

  it('opens without the version when it cannot be read, and the report still saves', async () => {
    const repo = new MemoryRepository();
    const platform = createFakePlatform({ repo });
    platform.appVersion = () => Promise.reject(new Error('нет версии'));
    renderWithApp(<Settings />, platform, repo);
    await screen.findByText('Версия неизвестна');
    openMore();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить отчёт об ошибке' }));
    await screen.findByText(/Отчёт сохранён/);
    expect(JSON.parse(platform.exports[0]?.contents ?? '')).toMatchObject({ appVersion: 'unknown' });
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    await waitFor(() => { expect(platform.exports).toHaveLength(4); });
  });

  it('rolls the buttons back, shows the failure and logs it when saving fails', async () => {
    const repo = new MemoryRepository();
    vi.spyOn(repo, 'saveSettings').mockRejectedValue(new Error('диск полон'));
    await renderSettings({ repo });
    fireEvent.click(screen.getByRole('button', { name: 'Мышь' }));
    await screen.findByText('Не удалось сохранить настройку «Кнопки»: диск полон.');
    expect([pressed('Клавиатура'), pressed('Мышь')]).toEqual(['true', 'false']);
    expect((await repo.listLog(5))[0]).toMatchObject({ level: 'error' });
  });

  it('rolls the rotation back when saving fails', async () => {
    const { repo } = await renderSettings();
    vi.spyOn(repo, 'saveSettings').mockRejectedValueOnce(new Error('диск полон'));
    const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Менять кнопки по дням' });
    fireEvent.click(toggle);
    expect(await screen.findByText('Не удалось сохранить настройку «Менять кнопки по дням»: диск полон.')).toBeTruthy();
    expect(toggle.checked).toBe(true);
  });

  it('rolls the test date back when saving fails', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ testDate: '2026-11-01' });
    await renderSettings({ repo });
    vi.spyOn(repo, 'saveSettings').mockRejectedValue(new Error('диск полон'));
    fireEvent.click(screen.getByRole('button', { name: 'Убрать дату' }));
    await screen.findByText('Не удалось сохранить настройку «Дата теста»: диск полон.');
    expect(screen.getByLabelText<HTMLInputElement>('Дата теста').value).toBe('2026-11-01');
  });

  it('the failure is one sentence: the setting, then the reason, with one full stop (U-R46)', async () => {
    const repo = new MemoryRepository();
    vi.spyOn(repo, 'saveSettings').mockRejectedValueOnce(new Error('диск полон.'));
    await renderSettings({ repo });
    fireEvent.change(screen.getByLabelText('Громкость помех'), { target: { value: '30' } });
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Не удалось сохранить настройку «Громкость помех»: диск полон.');
  });

  it('rolls the theme back and tells the app when saving fails', async () => {
    const { repo, onTheme } = await renderSettings();
    vi.spyOn(repo, 'saveSettings').mockRejectedValueOnce(new Error('диск полон'));
    fireEvent.click(screen.getByRole('button', { name: 'Тёмное' }));
    await screen.findByText('Не удалось сохранить настройку «Оформление»: диск полон.');
    expect(pressed('Светлое')).toBe('true');
    expect(onTheme.mock.calls).toEqual([['dark'], ['light']]);
  });

  it('stops the measurement and saves nothing when the screen is left', async () => {
    const repo = new MemoryRepository();
    let seen: AbortSignal | undefined;
    const measureFrames = vi.fn(
      (signal: AbortSignal) =>
        new Promise<number[]>((resolve) => {
          seen = signal;
          signal.addEventListener('abort', () => { resolve(frames(181, 1000 / 60)); });
        }),
    );
    const { view } = await renderSettings({ repo }, measureFrames);
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await waitFor(() => { expect(seen).toBeDefined(); });
    view.unmount();
    expect(seen?.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect((await repo.getSettings()).lastSelfCheckJson).toBeNull();
  });

  it('shows why the measurement failed when the window was hidden, and keeps the buttons usable', async () => {
    await renderSettings({}, vi.fn(() => Promise.reject(new Error('окно было скрыто во время замера'))));
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await screen.findByText(/окно было скрыто/);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: EXPORT }).disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: CHECK }).disabled).toBe(false);
  });

  it('Escape during the measurement neither stops it nor hides its result; the bar stays open', async () => {
    let finish: (f: number[]) => void = () => undefined;
    const measureFrames = vi.fn(() => new Promise<number[]>((resolve) => { finish = resolve; }));
    const { onNavLock } = await renderSettings({}, measureFrames);
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await settleUntil(() => screen.queryByText('Проверяю компьютер… Не нажимай клавиши.') !== null, 'the measurement');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    finish(frames(181, 1000 / 60));
    await settleUntil(() => screen.queryByText(RATE_60) !== null, 'the measurement result');
    expect(shownScreen()).toBe('settings');
    expect(onNavLock).not.toHaveBeenCalled();
  });
});

/** An AudioOut double whose loop handle records what the screen does with it. */
function spyAudio(started = true) {
  const handle = {
    playing: false,
    start: vi.fn<StressorHandle['start']>(() => started),
    setActive: vi.fn<StressorHandle['setActive']>(),
    stop: vi.fn<StressorHandle['stop']>(),
  };
  const audio = {
    unlock: vi.fn<AudioOut['unlock']>(() => Promise.resolve()),
    setVolume: vi.fn<AudioOut['setVolume']>(),
    prepare: vi.fn<AudioOut['prepare']>(() => handle),
    /** Settings never holds the sound: after «Проверить звук» it may sleep again (W2-R39). */
    hold: vi.fn<AudioOut['hold']>(() => {
      throw new Error('Settings must not hold the sound');
    }),
    available: true,
  };
  return { audio, handle };
}

async function clickCheckSound(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Проверить звук' }));
    await Promise.resolve();
  });
}

describe('Settings sound', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the default volume of 60 % with its number', async () => {
    await renderSettings();
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Громкость помех' }).value).toBe('60');
    expect(screen.getByText('60 %')).toBeTruthy();
  });

  it('the slider saves stressVolume in steps of 5 and sets the output volume', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ stressVolume: 40 });
    const { audio } = spyAudio();
    await renderSettings({ repo, audio });
    const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Громкость помех' });
    expect(slider.value).toBe('40');
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('100');
    expect(slider.step).toBe('5');
    // The pen's part of the track follows the value.
    expect(slider.style.getPropertyValue('--fill')).toBe('40%');
    expect(audio.setVolume).toHaveBeenLastCalledWith(0.4);
    fireEvent.change(slider, { target: { value: '75' } });
    await waitFor(async () => {
      expect((await repo.getSettings()).stressVolume).toBe(75);
    });
    expect(screen.getByText('75 %')).toBeTruthy();
    expect(slider.style.getPropertyValue('--fill')).toBe('75%');
    expect(audio.setVolume).toHaveBeenLastCalledWith(0.75);
  });

  it('«Проверить звук» plays hum and beeps at the set volume and stops after 2 s', async () => {
    const { audio, handle } = spyAudio();
    await renderSettings({ audio });
    vi.useFakeTimers();
    await clickCheckSound();
    expect(audio.unlock).toHaveBeenCalledTimes(1);
    expect(audio.setVolume).toHaveBeenLastCalledWith(0.6);
    expect(audio.prepare).toHaveBeenCalledWith({ layers: ['hum', 'beeps'], gain: 1 }, expect.any(Number));
    expect(handle.start).toHaveBeenCalledTimes(1);
    expect(handle.setActive).toHaveBeenCalledWith(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Проверить звук' }).disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(handle.stop).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(handle.stop).toHaveBeenCalledTimes(1);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Проверить звук' }).disabled).toBe(false);
  });

  it('stops the check sound when the screen closes', async () => {
    const { audio, handle } = spyAudio();
    const { view } = await renderSettings({ audio });
    await clickCheckSound();
    expect(handle.start).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(handle.stop).toHaveBeenCalledTimes(1);
  });

  it('without Web Audio says the sound is unavailable at once, before any click (B4)', async () => {
    await renderSettings();
    expect(screen.getByText('Звук недоступен на этом компьютере')).toBeTruthy();
    await clickCheckSound();
    expect(screen.getByText('Звук недоступен на этом компьютере')).toBeTruthy();
  });

  it('with Web Audio says nothing until the check', async () => {
    const { audio } = spyAudio();
    await renderSettings({ audio });
    expect(screen.queryByText('Звук недоступен на этом компьютере')).toBeNull();
  });

  it('a resume that never settles does not hold the check: the button comes back (B4)', async () => {
    const { audio, handle } = spyAudio(false);
    audio.unlock.mockImplementation(() => new Promise<void>(() => undefined));
    await renderSettings({ audio });
    vi.useFakeTimers();
    await clickCheckSound();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Проверить звук' }).disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SOUND_UNLOCK_WAIT_MS);
    });
    expect(handle.start).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Звук не воспроизводился')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Проверить звук' }).disabled).toBe(false);
  });

  it('at volume 0 the check says the sound is off, not that it failed (B4)', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ stressVolume: 0 });
    const { audio, handle } = spyAudio();
    await renderSettings({ repo, audio });
    await clickCheckSound();
    expect(screen.getByText('Громкость помех — 0: звук выключен.')).toBeTruthy();
    expect(screen.queryByText('Звук не воспроизводился')).toBeNull();
    expect(handle.start).not.toHaveBeenCalled();
    // Turning the volume up takes the note away.
    fireEvent.change(screen.getByRole('slider', { name: 'Громкость помех' }), { target: { value: '50' } });
    expect(screen.queryByText('Громкость помех — 0: звук выключен.')).toBeNull();
  });

  it('says so when the sound could not start', async () => {
    const { audio, handle } = spyAudio(false);
    await renderSettings({ audio });
    await clickCheckSound();
    expect(screen.getByText('Звук не воспроизводился')).toBeTruthy();
    expect(handle.setActive).not.toHaveBeenCalled();
    expect(handle.stop).toHaveBeenCalled();
  });

  const BUSY_ACTIONS = [CHECK, EXPORT, 'Сохранить отчёт об ошибке', CHOOSE];
  const isDisabled = (name: string): boolean => screen.getByRole<HTMLButtonElement>('button', { name }).disabled;

  it('the sound check waits for the computer check and the copy (M3)', async () => {
    let finish: (f: number[]) => void = () => undefined;
    const measureFrames = vi.fn(() => new Promise<number[]>((resolve) => { finish = resolve; }));
    const { audio } = spyAudio();
    const { platform } = await renderSettings({ audio }, measureFrames);
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    await settleUntil(() => screen.queryByText(/^Проверяю компьютер/) !== null, 'the measurement');
    expect(isDisabled('Проверить звук')).toBe(true);
    await clickCheckSound();
    expect(audio.prepare).not.toHaveBeenCalled();
    finish(frames(181, 1000 / 60));
    await settleUntil(() => screen.queryByText(RATE_60) !== null, 'the measurement result');
    expect(isDisabled('Проверить звук')).toBe(false);

    let release: () => void = () => undefined;
    const written = new Promise<void>((resolve) => { release = resolve; });
    // Each file has its own path, as on a real disk: the saved paths are listed by path.
    platform.exportFile = async (name) => {
      await written;
      return `C:\\Downloads\\${name}`;
    };
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    await waitFor(() => { expect(isDisabled('Проверить звук')).toBe(true); });
    release();
    await settleUntil(() => screen.queryByText('Сохранено:') !== null, 'the export');
    expect(isDisabled('Проверить звук')).toBe(false);
  });

  it('while the sound check plays, the computer check, copy, report and restore wait (M3)', async () => {
    const { audio, handle } = spyAudio();
    const { measureFrames } = await renderSettings({ audio });
    vi.useFakeTimers();
    await clickCheckSound();
    expect(handle.start).toHaveBeenCalledTimes(1);
    for (const name of BUSY_ACTIONS) expect(isDisabled(name), name).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: CHECK }));
    expect(measureFrames).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(handle.stop).toHaveBeenCalledTimes(1);
    for (const name of BUSY_ACTIONS) expect(isDisabled(name), name).toBe(false);
  });

  it('a prepare or start that throws ends the check with a message, never with an error (M3)', async () => {
    const { audio, handle } = spyAudio();
    audio.prepare.mockImplementation(() => {
      throw new Error('the buffer was refused');
    });
    await renderSettings({ audio });
    await clickCheckSound();
    await settleUntil(() => screen.queryByText('Звук недоступен на этом компьютере') !== null, 'the message');
    expect(isDisabled('Проверить звук')).toBe(false);
    for (const name of BUSY_ACTIONS) expect(isDisabled(name), name).toBe(false);

    audio.prepare.mockImplementation(() => handle);
    handle.start.mockImplementation(() => {
      throw new Error('createBufferSource failed');
    });
    await clickCheckSound();
    await settleUntil(() => screen.queryByText('Звук не воспроизводился') !== null, 'the message');
    expect(handle.stop).toHaveBeenCalled();
    expect(isDisabled('Проверить звук')).toBe(false);
  });
});

describe('Settings restore', () => {
  async function chooseCopy(): Promise<void> {
    const source = new MemoryRepository();
    await source.createSession(session('s1', '2026-10-01T08:00:00.000Z'));
    await source.addBlock(block('b1', 's1', '2026-10-01T08:01:00.000Z'), [trial('t1', 'b1', 0)], []);
    const text = await exportBundle(source, '0.2.0');
    fireEvent.change(screen.getByLabelText('Файл копии'), { target: { files: [new File([text], 'trainer-export.json')] } });
    await settleUntil(() => screen.queryByRole('button', { name: 'Восстановить' }) !== null, 'the preview');
  }

  const disabled = (name: string): boolean | undefined => screen.queryByRole<HTMLButtonElement>('button', { name })?.disabled;
  const OTHERS = [CHECK, EXPORT, 'Сохранить отчёт об ошибке', 'Убрать дату', 'Проверить звук', 'Клавиатура', 'Мышь', 'Стрелки и цифры', 'Светлое', 'Тёмное'];

  it('while a restore runs, every other control is locked and so is the top bar', async () => {
    const { platform, onNavLock, repo } = await renderSettings();
    let release: () => void = () => undefined;
    platform.backupNow = () =>
      new Promise((resolve) => {
        release = () => { resolve(null); };
      });
    await chooseCopy();
    fireEvent.click(screen.getByRole('button', { name: 'Восстановить' }));
    await settleUntil(() => screen.queryByText('Резервная копия…') !== null, 'the restore');

    for (const name of OTHERS) expect(disabled(name), name).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Менять кнопки по дням' }).disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Дата теста').disabled).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Громкость помех' }).disabled).toBe(true);
    expect(onNavLock.mock.calls).toEqual([[true]]);

    release();
    await settleUntil(() => screen.queryByText(/^Готово\./) !== null, 'the result');
    expect(await repo.listIds('blocks')).toEqual(new Set(['b1']));
    for (const name of OTHERS) expect(disabled(name), name).toBe(false);
    expect(onNavLock.mock.calls).toEqual([[true], [false]]);
  });

  it('the restore is locked while a copy is written', async () => {
    const { platform } = await renderSettings();
    let release: () => void = () => undefined;
    platform.exportFile = () =>
      new Promise((resolve) => {
        release = () => { resolve('C:\\Downloads\\x'); };
      });
    expect(disabled(CHOOSE)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: EXPORT }));
    await waitFor(() => { expect(disabled(CHOOSE)).toBe(true); });
    release();
  });

  it('shows the test date and buttons the restore took from the file; the rotation and the theme stay local', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ theme: 'dark' });
    await renderSettings({ repo });
    const source = new MemoryRepository();
    await source.createSession(session('s1', '2026-10-01T08:00:00.000Z'));
    await source.saveSettings({ layout: 'pult', testDate: '2026-12-01', layoutRotation: false, theme: 'light' });
    const text = await exportBundle(source, '0.2.0');
    fireEvent.change(screen.getByLabelText('Файл копии'), { target: { files: [new File([text], 'trainer-export.json')] } });
    await settleUntil(() => screen.queryByRole('button', { name: 'Восстановить' }) !== null, 'the preview');
    fireEvent.click(screen.getByRole('button', { name: 'Восстановить' }));
    await settleUntil(() => screen.queryByText(/Из файла взяты: дата теста, кнопки\.$/) !== null, 'the result');
    await waitFor(() => {
      expect(pressed('Стрелки и цифры')).toBe('true');
    });
    expect(screen.getByLabelText<HTMLInputElement>('Дата теста').value).toBe('2026-12-01');
    // The rotation is local: the file's «off» is not taken (F9); so is the theme (§10.6).
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Менять кнопки по дням' }).checked).toBe(true);
    expect(pressed('Тёмное')).toBe('true');
  });
});
