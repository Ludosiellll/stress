import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportBundle } from '../../data/export';
import { MemoryRepository } from '../../data/memoryRepository';
import type { Repository } from '../../data/repository';
import { block, session, trial } from '../../data/repository.contract';
import { createAudioOut } from '../../runtime/audio/audioOut';
import { RESTORE_NOTE_PHONE } from '../../session/wording/phone';
import { settleUntil } from '../../testing/domFakes';
import { createFakePlatform, type FakePlatform } from '../../testing/fakePlatform';
import { AppContext } from '../AppContext';
import { ProfileContext } from '../profile';
import RestoreSection from './RestoreSection';

/**
 * «Восстановить из копии» on the phone (phone spec §7): the system file picker of the platform (`openTextFile`) instead
 * of the page's file field; the text goes through the same check, preview, backup and writing; a picker closed without
 * a choice changes nothing; the explanation speaks of the phone. Without `openTextFile` the field chooses, as before.
 */

const T1 = '2026-10-01T08:00:00.000Z';
const CHOOSE = 'Восстановить из копии';

async function copyText(): Promise<string> {
  const source = new MemoryRepository();
  await source.createSession(session('s1', T1));
  await source.addBlock(block('b1', 's1', T1), [trial('t1', 'b1', 0)], []);
  return exportBundle(source, '0.5.0');
}

const audio = createAudioOut(null);

function renderSection(o: { platform: FakePlatform; repo: Repository; profile?: 'mobile' | 'desktop' }) {
  const onBusy = vi.fn<(on: boolean) => void>();
  render(
    <ProfileContext.Provider value={o.profile ?? 'mobile'}>
      <AppContext.Provider value={{ platform: o.platform, repo: o.repo, audio }}>
        <RestoreSection busy={false} onBusy={onBusy} />
      </AppContext.Provider>
    </ProfileContext.Provider>,
  );
  return { onBusy };
}

function phone(openTextFile: () => Promise<string | null>) {
  const repo = new MemoryRepository();
  const platform = createFakePlatform({ repo, kind: 'tauri', profile: 'mobile', openTextFile });
  return { repo, platform };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name: (n) => n === name });

describe('RestoreSection on the phone (phone spec §7)', () => {
  it('the picker of the platform, not the field: the text goes to the preview, then the backup and the writing', async () => {
    const text = await copyText();
    const open = vi.fn(() => Promise.resolve(text));
    const { repo, platform } = phone(open);
    const backupNow = vi.spyOn(platform, 'backupNow').mockResolvedValue('/data/backups/trainer-before-restore.db');
    renderSection({ platform, repo });
    const input = screen.getByLabelText<HTMLInputElement>('Файл копии');
    const clicked = vi.spyOn(input, 'click');
    fireEvent.click(button(CHOOSE));
    expect(open).toHaveBeenCalledTimes(1);
    expect(clicked).not.toHaveBeenCalled();
    expect((await screen.findByText(/^В файле:/)).textContent).toMatch(/^В файле: 1 тренировка .* Новых: 1, уже есть: 0\./);
    expect(await repo.listSessions()).toEqual([]);
    fireEvent.click(button('Восстановить'));
    await screen.findByText(/^Готово\. Добавлено тренировок: 1,/);
    expect(backupNow).toHaveBeenCalledTimes(1);
    expect((await repo.listSessions()).map((s) => s.id)).toEqual(['s1']);
    expect((await repo.listBlocks()).map((b) => b.id)).toEqual(['b1']);
  });

  it('a file that is not a copy is refused by the same check', async () => {
    const { repo, platform } = phone(() => Promise.resolve('{"not":"a copy"}'));
    renderSection({ platform, repo });
    fireEvent.click(button(CHOOSE));
    expect((await screen.findByRole('alert')).textContent).not.toBe('');
    expect(screen.queryByText(/^В файле:/)).toBeNull();
  });

  it('a failed read: «Не удалось прочитать файл: …»', async () => {
    const { repo, platform } = phone(() => Promise.reject(new Error('нет доступа')));
    renderSection({ platform, repo });
    fireEvent.click(button(CHOOSE));
    expect((await screen.findByRole('alert')).textContent).toBe('Не удалось прочитать файл: нет доступа.');
  });

  it('the picker closed without a choice: nothing happens, the button is there again', async () => {
    let close: (v: string | null) => void = () => undefined;
    const open = vi.fn(() => new Promise<string | null>((resolve) => { close = resolve; }));
    const { repo, platform } = phone(open);
    const { onBusy } = renderSection({ platform, repo });
    fireEvent.click(button(CHOOSE));
    // While the picker is open a second tap opens nothing.
    expect(button(CHOOSE).disabled).toBe(true);
    fireEvent.click(button(CHOOSE));
    expect(open).toHaveBeenCalledTimes(1);
    close(null);
    await settleUntil(() => !button(CHOOSE).disabled, 'the picker closed');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(/^В файле:/)).toBeNull();
    expect(onBusy).not.toHaveBeenCalled();
  });

  it('the explanation speaks of the phone', () => {
    const { repo, platform } = phone(() => Promise.resolve(null));
    renderSection({ platform, repo });
    expect(RESTORE_NOTE_PHONE).toBe('Загрузит тренировки из копии. Записи на этом телефоне не меняются и не удаляются: те, что уже есть, из копии пропускаются.');
    expect(screen.getByText(new RegExp(`^${RESTORE_NOTE_PHONE.replace(/[.:]/g, '\\$&')}`))).toBeTruthy();
    expect(screen.queryByText(/на этом компьютере/)).toBeNull();
  });
});

describe('RestoreSection without a picker of the platform: the field, as before', () => {
  it('the button clicks the hidden field; the laptop keeps its explanation', () => {
    const repo = new MemoryRepository();
    const platform = createFakePlatform({ repo, kind: 'tauri' });
    expect(platform.openTextFile).toBeNull();
    renderSection({ platform, repo, profile: 'desktop' });
    const input = screen.getByLabelText<HTMLInputElement>('Файл копии');
    const clicked = vi.spyOn(input, 'click');
    fireEvent.click(button(CHOOSE));
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Записи на этом компьютере не меняются/)).toBeTruthy();
    expect(screen.queryByText(/на этом телефоне/)).toBeNull();
  });

  it('the phone in a browser (e2e) has no picker of its own: the field chooses, the phone explanation shows', () => {
    const repo = new MemoryRepository();
    const platform = createFakePlatform({ repo, profile: 'mobile' });
    renderSection({ platform, repo });
    const input = screen.getByLabelText<HTMLInputElement>('Файл копии');
    const clicked = vi.spyOn(input, 'click');
    fireEvent.click(button(CHOOSE));
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Записи на этом телефоне/)).toBeTruthy();
  });
});

describe('the preview, a refusal and the result stand above the tabs on the phone (review A5, Minor 1)', () => {
  // jsdom has no scrollIntoView: the tests put a recorder in its place and take it away again.
  const had = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  afterEach(() => {
    if (had === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    else Object.defineProperty(Element.prototype, 'scrollIntoView', had);
  });

  it('each is scrolled into the window by its last line; the laptop scrolls nothing', async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    const text = await copyText();
    const { repo, platform } = phone(() => Promise.resolve(text));
    renderSection({ platform, repo });
    fireEvent.click(button(CHOOSE));
    const restoreButton = await screen.findByRole('button', { name: 'Восстановить' });
    expect(scrolled.some((el) => el.contains(restoreButton))).toBe(true);
    fireEvent.click(restoreButton);
    const done = await screen.findByText(/^Готово\./);
    await settleUntil(() => scrolled.some((el) => el.contains(done)), 'the result scrolled');
    cleanup();
    scrolled.length = 0;
    const laptopRepo = new MemoryRepository();
    const laptop = createFakePlatform({ repo: laptopRepo, kind: 'tauri' });
    renderSection({ platform: laptop, repo: laptopRepo, profile: 'desktop' });
    const input = screen.getByLabelText<HTMLInputElement>('Файл копии');
    fireEvent.change(input, { target: { files: [new File(['{"not":"a copy"}'], 'x.json', { type: 'application/json' })] } });
    await screen.findByRole('alert');
    expect(scrolled).toEqual([]);
  });

  it('a refusal on the phone is scrolled into the window', async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    const { repo, platform } = phone(() => Promise.resolve('{"not":"a copy"}'));
    renderSection({ platform, repo });
    fireEvent.click(button(CHOOSE));
    const alert = await screen.findByRole('alert');
    await settleUntil(() => scrolled.includes(alert), 'the refusal scrolled');
  });
});
