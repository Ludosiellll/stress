import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, session } from '../../data/repository.contract';
import { EMPTY_RESULTS } from '../../engine/diagnostic';
import type { PartId } from '../../engine/dayPlan';
import type { SessionPlan } from '../../engine/planner';
import { settleUntil } from '../../testing/domFakes';
import { createFakePlatform } from '../../testing/fakePlatform';
import { localDate } from '../format';
import { loadHomeModel } from '../homeModel';
import { renderWithApp } from '../testUtils';
import Home from './Home';

/** The data-screen of the screen on display (spec §8.14). */
const shownScreen = (): string | null => document.querySelector('[data-screen]')?.getAttribute('data-screen') ?? null;
const card = (part: PartId): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="${part}"]`);

function daysFromNow(n: number, hours = 10): Date {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(hours, 0, 0, 0);
  return d;
}

/** A check `n` days ago (default yesterday): the card is a training today. */
async function check(repo: MemoryRepository, n = 1, number = 1): Promise<void> {
  const at = daysFromNow(-n, 8).toISOString();
  const id = `check-${String(number)}`;
  await repo.createSession(session(id, at, { kind: 'diagnostic', endedAt: at }));
  await repo.addDiagnostic({ id: `d${String(number)}`, sessionId: id, number, at, resultsJson: JSON.stringify(EMPTY_RESULTS) });
}

async function usualDay(): Promise<MemoryRepository> {
  const repo = new MemoryRepository();
  await check(repo);
  return repo;
}

type StartFn = (plan: SessionPlan, otherCard: PartId | null) => void;

async function renderHome(repo = new MemoryRepository()) {
  const handlers = { onStart: vi.fn<StartFn>(), onSettings: vi.fn<() => void>() };
  renderWithApp(<Home {...handlers} />, createFakePlatform({ repo }), repo);
  // Not findBy: Home must be idle, its Enter listener attached (a task after it mounts), before a test presses a key.
  await settleUntil(() => shownScreen() === 'home', 'Home');
  return { repo, ...handlers };
}

describe('Home: the day (spec §8.2; mockup frames 1а, 1б)', () => {
  it('the first day: the date, the link to the test date, «Проверка» expanded with its line and the link under it', async () => {
    await renderHome();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      (await loadHomeModel(new MemoryRepository(), localDate())).dateLine,
    );
    expect(screen.getByRole('link', { name: 'Указать дату теста' })).toBeTruthy();
    const reaction = card('reaction');
    expect(reaction?.getAttribute('data-state')).toBe('todo');
    const region = screen.getByRole('region', { name: 'Проверка' });
    expect(within(region).getByText('10 упражнений, около 30 минут')).toBeTruthy();
    expect(within(region).getByText('Первый замер: с ним будем сравнивать следующие.')).toBeTruthy();
    expect(within(region).getByRole('button', { name: 'Начать (Enter)' }).getAttribute('data-action')).toBe('primary');
    expect(screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' })).toBeTruthy();
    // No readiness index, phase, numbered plan, reminders or layout line on Home any more (§8.2).
    for (const gone of [/Индекс/, /Фаза/, /раскладка/, /Серия/, /диагностик/i]) expect(screen.queryByText(gone), String(gone)).toBeNull();
    expect(screen.queryByRole('list', { name: 'План на сегодня' })).toBeNull();
  });

  it('a usual day: «Реакция и внимание» expanded with its exercises; there is only one card until the sets come (task I3)', async () => {
    const repo = await usualDay();
    await renderHome(repo);
    const model = await loadHomeModel(repo, localDate());
    const region = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(within(region).getAllByRole('listitem').map((li) => li.querySelector('b')?.textContent)).toEqual(model.cards.reaction.rows.map((r) => r.name));
    expect(within(region).getByText('около 15 минут')).toBeTruthy();
    expect(document.querySelectorAll('[data-part]')).toHaveLength(1);
    expect(card('logic')).toBeNull();
    expect(screen.queryByRole('button', { name: /Не сегодня/ })).toBeNull();
  });

  it('Enter starts the next card with its plan; the other card goes to the session (none is left before task I3)', async () => {
    const repo = await usualDay();
    const { onStart } = await renderHome(repo);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0]).toEqual([(await loadHomeModel(repo, localDate())).cards.reaction.plan, null]);
  });

  it('the button starts the same plan', async () => {
    const { onStart } = await renderHome(await usualDay());
    fireEvent.keyDown(document.body, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Начать (Enter)' }));
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(onStart.mock.calls[1]).toEqual(onStart.mock.calls[0]);
  });

  it('the first day: Enter starts the first check', async () => {
    const { onStart } = await renderHome();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'diagnostic', diagnosticNumber: 1 });
  });

  it('a started card: «Продолжить» and the rest of its plan', async () => {
    const repo = await usualDay();
    const now = daysFromNow(0, 9).toISOString();
    await repo.createSession(session('t', now));
    await repo.addBlock(block('t1', 't', now, { module: 'pzmr', flags: ['warmup'] }), [], []);
    const { onStart } = await renderHome(repo);
    expect(card('reaction')?.getAttribute('data-state')).toBe('started');
    const region = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(within(region).queryByText('Разминка')).toBeNull();
    fireEvent.click(within(region).getByRole('button', { name: 'Продолжить (Enter)' }));
    expect((onStart.mock.calls[0]?.[0] as SessionPlan).segments.map((s) => s.purpose)).not.toContain('warmup');
  });

  it('a done card: the line with the tick, no button; «На сегодня всё. До завтра.»; Enter does nothing', async () => {
    const repo = await usualDay();
    const start = daysFromNow(0, 9).toISOString();
    await repo.createSession(session('t', start, { endedAt: daysFromNow(0, 10).toISOString() }));
    const { onStart } = await renderHome(repo);
    expect(card('reaction')?.getAttribute('data-state')).toBe('done');
    const region = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(within(region).getByText('Сделано').querySelector('svg.mark.ok')).not.toBeNull();
    expect(within(region).queryByRole('button')).toBeNull();
    expect(screen.getByText('На сегодня всё. До завтра.')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
  });

  it('«Не сегодня — обычная тренировка» writes today to checkPostponedOn and reads the day again: a training', async () => {
    const { repo, onStart } = await renderHome();
    fireEvent.click(screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' }));
    await settleUntil(() => screen.queryByRole('region', { name: 'Реакция и внимание' }) !== null, 'the training card');
    expect((await repo.getSettings()).checkPostponedOn).toBe(localDate());
    expect(screen.queryByRole('button', { name: /Не сегодня/ })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'training' });
  });

  it('a failed «Не сегодня» shows the error state, logged; «Повторить» reads the day again (U-R40)', async () => {
    const { repo } = await renderHome();
    vi.spyOn(repo, 'saveSettings').mockRejectedValueOnce(new Error('диск занят'));
    fireEvent.click(screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' }));
    await settleUntil(() => shownScreen() === 'load-error', 'the error state');
    expect(screen.getByRole('alert').textContent).toBe('Не удалось загрузить данные: диск занят');
    expect((await repo.listLog(5)).some((r) => r.level === 'error' && r.message.includes('диск занят'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await settleUntil(() => shownScreen() === 'home', 'Home');
    expect(screen.getByRole('region', { name: 'Проверка' })).toBeTruthy();
  });

  it('the test date: the days left, with the number in its own type; the day itself; a past date', async () => {
    const repo = await usualDay();
    await repo.saveSettings({ testDate: localDate(daysFromNow(23)) });
    await renderHome(repo);
    const line = screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'До теста 23 дня');
    expect(line.querySelector('b')?.textContent).toBe('23');
  });

  it('the test is today; a past date asks to update it; neither is a link', async () => {
    const repo = await usualDay();
    await repo.saveSettings({ testDate: localDate() });
    await renderHome(repo);
    expect(screen.getByText('Тест сегодня')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('«Указать дату теста» opens the settings; Enter on the link does not start the card', async () => {
    const { onSettings, onStart } = await renderHome();
    const link = screen.getByRole('link', { name: 'Указать дату теста' });
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(onSettings).toHaveBeenCalledTimes(1);
  });

  it('the taper: its line; the series of days from two on', async () => {
    const repo = await usualDay();
    await check(repo, 2, 2);
    await repo.saveSettings({ testDate: localDate(daysFromNow(5)) });
    await renderHome(repo);
    expect(screen.getByText('Последние дни перед тестом: тренировки короче. Тренируйся утром и высыпайся.')).toBeTruthy();
    expect(screen.getByText('Тренируешься 2 дня подряд')).toBeTruthy();
  });
});

describe('Home keys (spec §8.13)', () => {
  it('Enter does not start the card from a focused link or button, with a modifier, held, or after preventDefault', async () => {
    const { onStart } = await renderHome();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('link', { name: 'Указать дату теста' }), { key: 'Enter' });
    for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) fireEvent.keyDown(document.body, { key: 'Enter', [mod]: true });
    fireEvent.keyDown(document.body, { key: 'Enter', repeat: true });
    const prevented = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    prevented.preventDefault();
    document.body.dispatchEvent(prevented);
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('nothing takes the focus: Tab starts at the top bar, Enter on the page starts the card; no section buttons here', async () => {
    await renderHome();
    expect(document.activeElement).toBe(document.body);
    for (const name of ['Свободная тренировка', 'Прогресс', 'Настройки', 'Контрольная диагностика']) expect(screen.queryByRole('button', { name }), name).toBeNull();
    expect(document.querySelector('[data-nav]')).toBeNull();
  });
});

describe('Home day change (Review Focus 4)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('the window gets the focus on another local day: the day is read again, both cards are new', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 27, 23, 50) });
    const repo = new MemoryRepository();
    await check(repo);
    await repo.createSession(session('t', new Date(2026, 10, 27, 22, 0).toISOString(), { endedAt: new Date(2026, 10, 27, 22, 20).toISOString() }));
    await renderHome(repo);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Пятница, 27 ноября');
    expect(card('reaction')?.getAttribute('data-state')).toBe('done');
    vi.setSystemTime(new Date(2026, 10, 28, 0, 10));
    fireEvent.focus(window);
    await settleUntil(() => screen.queryByRole('heading', { level: 1 })?.textContent === 'Суббота, 28 ноября', 'the new day');
    expect(card('reaction')?.getAttribute('data-state')).toBe('todo');
    expect(screen.queryByText('На сегодня всё. До завтра.')).toBeNull();
  });

  it('the computer slept past midnight with Home in front: within a minute the new day is read, no focus event (U-R40)', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(2026, 10, 27, 23, 50) });
    const repo = new MemoryRepository();
    await check(repo);
    await repo.createSession(session('t', new Date(2026, 10, 27, 22, 0).toISOString(), { endedAt: new Date(2026, 10, 27, 22, 20).toISOString() }));
    await renderHome(repo);
    expect(card('reaction')?.getAttribute('data-state')).toBe('done');
    vi.setSystemTime(new Date(2026, 10, 28, 7, 30));
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });
    await settleUntil(() => screen.queryByRole('heading', { level: 1 })?.textContent === 'Суббота, 28 ноября', 'the new day');
    expect(card('reaction')?.getAttribute('data-state')).toBe('todo');
  });

  it('Enter on another local day reads the new day first and starts nothing; the next Enter starts its card (U-R40)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 27, 23, 50) });
    const repo = new MemoryRepository();
    await check(repo);
    const { onStart } = await renderHome(repo);
    vi.setSystemTime(new Date(2026, 10, 28, 0, 10));
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
    await settleUntil(() => screen.queryByRole('heading', { level: 1 })?.textContent === 'Суббота, 28 ноября', 'the new day');
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart.mock.calls[0]).toEqual([(await loadHomeModel(repo, '2026-11-28')).cards.reaction.plan, null]);
  });
});

describe('Home hooks (spec §8.14)', () => {
  it('«Загрузка…» first, then the root home; the start is the main action, the cards carry data-part and data-state', async () => {
    const repo = new MemoryRepository();
    renderWithApp(<Home onStart={vi.fn()} onSettings={vi.fn()} />, createFakePlatform({ repo }), repo);
    expect(shownScreen()).toBe('loading');
    await settleUntil(() => shownScreen() === 'home', 'Home');
    expect(document.querySelector('[data-part="reaction"] [data-action]')?.getAttribute('data-action')).toBe('primary');
    expect(document.querySelectorAll('[data-action]')).toHaveLength(1);
    expect(card('reaction')?.getAttribute('data-state')).toBe('todo');
    expect(document.querySelector('[data-part="reaction"] [data-postpone]')).not.toBeNull();
  });
});

describe('Home load failure (spec §8.12)', () => {
  it('logs the error and keeps «Повторить»; the sections stay in the top bar', async () => {
    const repo = new MemoryRepository();
    const getSettings = vi.spyOn(repo, 'getSettings').mockRejectedValueOnce(new Error('плохая дата'));
    renderWithApp(<Home onStart={vi.fn()} onSettings={vi.fn()} />, createFakePlatform({ repo }), repo);
    await screen.findByText(/Не удалось загрузить данные: плохая дата/);
    expect(shownScreen()).toBe('load-error');
    expect(screen.getByRole('button', { name: 'Повторить' }).getAttribute('data-action')).toBe('primary');
    await vi.waitFor(async () => {
      expect((await repo.listLog(5)).some((r) => r.level === 'error' && r.message.includes('плохая дата'))).toBe(true);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await settleUntil(() => shownScreen() === 'home', 'Home');
    expect(getSettings).toHaveBeenCalledTimes(2);
  });

  it('reaches the error state from a damaged session date', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('bad', 'вчера'));
    renderWithApp(<Home onStart={vi.fn()} onSettings={vi.fn()} />, createFakePlatform({ repo }), repo);
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy();
  });
});
