import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import type { FlaggedItem } from '../../engine/types';
import { createFakePlatform } from '../../testing/fakePlatform';
import { ProfileContext } from '../profile';
import { renderWithApp } from '../testUtils';
import Settings from './Settings';

/**
 * «Настройки» on the phone (phone spec §4.5; frame a-settings; decision M-R17): nothing folded, top to bottom — the test
 * date, the theme, the copy of the data with its line, the flagged tasks, the error report, the version with the font
 * licences. Nothing of the reaction exercises or of the computer.
 */

const FLAGGED: FlaggedItem = { pattern: 'p_of', seed: 42, targetD: 1150, given: '12,5', at: '2026-11-20T10:00:00.000Z', appVersion: '0.4.0' };

async function renderSettings(repo = new MemoryRepository()) {
  const platform = createFakePlatform({ repo, profile: 'mobile', version: '0.4.0' });
  const onTheme = vi.fn();
  renderWithApp(
    <ProfileContext.Provider value="mobile">
      <Settings onTheme={onTheme} readLicence={() => Promise.resolve('licence text')} />
    </ProfileContext.Provider>,
    platform,
    repo,
  );
  await screen.findByText('Версия 0.4.0');
  return { platform, onTheme, repo };
}

/** The first element whose own text is `text`. */
const at = (text: string): Element => screen.getAllByText(text)[0] ?? (() => { throw new Error(text); })();

describe('Settings on the phone (phone spec §4.5)', () => {
  it('the title, then the blocks top to bottom: date, theme, copy, flagged tasks, report, version and licences', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ flaggedItems: [FLAGGED, { ...FLAGGED, seed: 43 }] });
    await renderSettings(repo);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Настройки');
    const order = ['Дата теста', 'Оформление', 'Копия данных', 'Сохранить копию данных', 'Восстановить из копии', 'Копия — один файл. С ним результаты переходят между телефоном и ноутбуком.', 'Отмеченные задания: 2', 'Вернуть все', 'Сохранить отчёт об ошибке', 'Версия 0.4.0', 'Лицензии шрифтов'].map(at);
    for (let i = 1; i < order.length; i++) {
      const [a, b] = [order[i - 1] as Element, order[i] as Element];
      expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING, `${a.textContent} before ${b.textContent}`).toBeTruthy();
    }
  });

  it('nothing folded and nothing of the laptop: no «Дополнительно», «Кнопки», «Громкость помех», computer check, «Менять кнопки по дням»', async () => {
    await renderSettings();
    expect(document.querySelector('details')).toBeNull();
    for (const gone of ['Дополнительно', 'Кнопки', 'Громкость помех', 'Проверка компьютера', 'Менять кнопки по дням', 'Проверить звук']) expect(screen.queryByText(gone), gone).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Проверить/ })).toBeNull();
  });

  it('the controls work as on the laptop: the date, the theme, «Вернуть все», the copy and the report', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ flaggedItems: [FLAGGED] });
    const { platform, onTheme } = await renderSettings(repo);
    fireEvent.change(screen.getByLabelText('Дата теста'), { target: { value: '2026-12-20' } });
    await waitFor(async () => { expect((await repo.getSettings()).testDate).toBe('2026-12-20'); });
    fireEvent.click(screen.getByRole('button', { name: 'Тёмное' }));
    expect(onTheme).toHaveBeenCalledWith('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Вернуть все' }));
    await waitFor(async () => { expect((await repo.getSettings()).flaggedItems).toEqual([]); });
    expect(screen.getByText('Отмеченные задания: 0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить копию данных' }));
    await waitFor(() => { expect(platform.exports.some((e) => /^trainer-export-.*\.json$/.test(e.name))).toBe(true); });
    await screen.findByText('Копия сохранена. На ноутбуке открой её: „Настройки → Дополнительно → Восстановить из копии“.');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить отчёт об ошибке' }));
    await waitFor(() => { expect(platform.exports.some((e) => /^report-/.test(e.name))).toBe(true); });
  });

  it('«Лицензии шрифтов» opens the three texts', async () => {
    await renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Лицензии шрифтов' }));
    expect(await screen.findByRole('region', { name: 'Лицензии шрифтов' })).toBeTruthy();
  });

  it('the laptop keeps its settings: «Кнопки» on view and «Дополнительно» folded', async () => {
    const repo = new MemoryRepository();
    renderWithApp(<Settings readLicence={() => Promise.resolve('')} />, createFakePlatform({ repo, version: '0.4.0' }), repo);
    await screen.findByText('Версия 0.4.0');
    expect(screen.getByText('Кнопки', { selector: 'h2' })).toBeTruthy();
    expect(document.querySelector('details')).not.toBeNull();
    expect(screen.queryByText('Копия — один файл. С ним результаты переходят между телефоном и ноутбуком.')).toBeNull();
  });
});
