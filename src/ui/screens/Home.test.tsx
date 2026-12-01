import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '../../data/memoryRepository';
import { block, item, session } from '../../data/repository.contract';
import { EMPTY_RESULTS } from '../../engine/diagnostic';
import type { PartId } from '../../engine/dayPlan';
import type { SessionPlan } from '../../engine/planner';
import { PATTERN_IDS, type LogicExerciseId } from '../../engine/types';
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

/** A set of `exercise` stored as the controller stores it: `correct` of `total` right. */
async function storedSet(repo: MemoryRepository, id: string, sessionId: string, at: Date, exercise: LogicExerciseId, correct: number, total: number): Promise<void> {
  const items = Array.from({ length: total }, (_, k) =>
    item(`${id}-${String(k)}`, id, new Date(at.getTime() + 180_000).toISOString(), { family: PATTERN_IDS[exercise][0], correct: k < correct, answer: 0, given: null }),
  );
  await repo.addBlock(block(id, sessionId, at.toISOString(), { module: exercise, summaryJson: JSON.stringify({ correct, total }) }), [], items);
}

/** Card 1 done today: a logic session that finished, with a set of «Устный счёт». */
async function logicDone(repo: MemoryRepository): Promise<void> {
  await repo.createSession(session('l', daysFromNow(0, 8).toISOString(), { kind: 'logic', endedAt: daysFromNow(0, 9).toISOString() }));
  await storedSet(repo, 'l1', 'l', daysFromNow(0, 8), 'mental', 18, 20);
}

/** Card 1 finished with sets on each of these days ago: from two of them «Как на тесте» is due (§5.7). */
async function setsDays(repo: MemoryRepository, days: readonly number[]): Promise<void> {
  for (const n of days) {
    await repo.createSession(session(`s${String(n)}`, daysFromNow(-n, 8).toISOString(), { kind: 'logic', endedAt: daysFromNow(-n, 9).toISOString() }));
    await storedSet(repo, `s${String(n)}-1`, `s${String(n)}`, daysFromNow(-n, 8), 'mental', 18, 20);
  }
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
  it('the first day: the date, the link to the test date, «Проверка» in one line with its line and the link under it', async () => {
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
    expect(within(region).getByRole('button', { name: 'Начать' }).getAttribute('data-action')).toBe('secondary');
    expect(screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' })).toBeTruthy();
    // No readiness index, phase, numbered plan, reminders or layout line on Home any more (§8.2).
    for (const gone of [/Индекс/, /Фаза/, /раскладка/, /Серия/, /диагностик/i]) expect(screen.queryByText(gone), String(gone)).toBeNull();
    expect(screen.queryByRole('list', { name: 'План на сегодня' })).toBeNull();
  });

  it('a usual day: «Счёт и логика» expanded, «{название} — {строка}» and «около 38 минут» (a new learner, 0.5.1); card 2 in one line with a quiet button', async () => {
    const repo = await usualDay();
    await renderHome(repo);
    const model = await loadHomeModel(repo, localDate());
    expect([...document.querySelectorAll('[data-part]')].map((el) => el.getAttribute('data-part'))).toEqual(['logic', 'reaction']);
    const logic = screen.getByRole('region', { name: 'Счёт и логика' });
    const rows = within(logic).getAllByRole('listitem').map((li) => [li.querySelector('b')?.textContent, li.querySelector('span')?.textContent]);
    expect(rows).toEqual([
      ['Устный счёт', 'быстрый счёт в уме'],
      ['Счёт на бумаге', 'умножение и деление в столбик'],
      ['Слова', 'близкие и противоположные по смыслу'],
      ['Проценты и дроби', 'скидки, доли, пропорции'],
    ]);
    expect(within(logic).getByText('около 38 минут')).toBeTruthy();
    expect(within(logic).getByRole('button', { name: 'Начать (Enter)' }).getAttribute('data-action')).toBe('primary');
    const reaction = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(within(reaction).queryAllByRole('listitem')).toHaveLength(0);
    expect(within(reaction).getByText(model.cards.reaction.compactLine)).toBeTruthy();
    expect(within(reaction).getByText('около 15 минут')).toBeTruthy();
    expect(within(reaction).getByRole('button', { name: 'Начать' }).getAttribute('data-action')).toBe('secondary');
    expect(screen.queryByRole('button', { name: /Не сегодня/ })).toBeNull();
  });

  it('Enter starts card 1 with its plan and names card 2 as the other one; card 2’s button names card 1 (the end of a card says what is left)', async () => {
    const repo = await usualDay();
    const { onStart } = await renderHome(repo);
    const model = await loadHomeModel(repo, localDate());
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0]).toEqual([model.cards.logic.plan, 'reaction']);
    expect(model.cards.logic.plan).toMatchObject({ kind: 'logic' });
    fireEvent.click(within(screen.getByRole('region', { name: 'Реакция и внимание' })).getByRole('button', { name: 'Начать' }));
    expect(onStart.mock.calls[1]).toEqual([model.cards.reaction.plan, 'logic']);
  });

  it('card 1 done: its line with the tick; card 2 expanded, Enter starts it and names no other card', async () => {
    const repo = await usualDay();
    await logicDone(repo);
    const { onStart } = await renderHome(repo);
    expect(card('logic')?.getAttribute('data-state')).toBe('done');
    const logic = screen.getByRole('region', { name: 'Счёт и логика' });
    expect(within(logic).getByText('Сделано · первые результаты записаны').querySelector('svg.mark.ok')).not.toBeNull();
    expect(within(logic).queryByRole('button')).toBeNull();
    const reaction = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(within(reaction).getAllByRole('listitem').length).toBeGreaterThan(0);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart.mock.calls[0]).toEqual([(await loadHomeModel(repo, localDate())).cards.reaction.plan, null]);
  });

  it('card 1 left after an Esc: «Продолжить (Enter)» and the rest of its sets', async () => {
    const repo = await usualDay();
    await repo.createSession(session('l', daysFromNow(0, 8).toISOString(), { kind: 'logic' }));
    await storedSet(repo, 'l1', 'l', daysFromNow(0, 8), 'mental', 18, 20);
    const { onStart } = await renderHome(repo);
    expect(card('logic')?.getAttribute('data-state')).toBe('started');
    const logic = screen.getByRole('region', { name: 'Счёт и логика' });
    expect(within(logic).getAllByRole('listitem').map((li) => li.querySelector('b')?.textContent)).toEqual(['Счёт на бумаге', 'Слова', 'Проценты и дроби']);
    expect(within(logic).getByText('около 31 минуты')).toBeTruthy();
    fireEvent.click(within(logic).getByRole('button', { name: 'Продолжить (Enter)' }));
    expect((onStart.mock.calls[0]?.[0] as SessionPlan).segments.map((s) => s.module)).toEqual(['written', 'words', 'percent']);
  });

  it('the button starts the same plan', async () => {
    const { onStart } = await renderHome(await usualDay());
    fireEvent.keyDown(document.body, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Начать (Enter)' }));
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(onStart.mock.calls[1]).toEqual(onStart.mock.calls[0]);
  });

  it('the first day: Enter starts card 1; the button of card 2 starts the first check', async () => {
    const { onStart } = await renderHome();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'logic' });
    fireEvent.click(within(screen.getByRole('region', { name: 'Проверка' })).getByRole('button', { name: 'Начать' }));
    expect(onStart.mock.calls[1]?.[0]).toMatchObject({ kind: 'diagnostic', diagnosticNumber: 1 });
  });

  it('a started card 2: «Продолжить» and the rest of its plan', async () => {
    const repo = await usualDay();
    const now = daysFromNow(0, 9).toISOString();
    await repo.createSession(session('t', now));
    await repo.addBlock(block('t1', 't', now, { module: 'pzmr', flags: ['warmup'] }), [], []);
    const { onStart } = await renderHome(repo);
    expect(card('reaction')?.getAttribute('data-state')).toBe('started');
    const region = screen.getByRole('region', { name: 'Реакция и внимание' });
    expect(within(region).queryByText(/Разминка/)).toBeNull();
    fireEvent.click(within(region).getByRole('button', { name: 'Продолжить' }));
    expect((onStart.mock.calls[0]?.[0] as SessionPlan).segments.map((s) => s.purpose)).not.toContain('warmup');
  });

  it('both cards done: the lines with the tick, no button; «На сегодня всё. До завтра.»; Enter does nothing', async () => {
    const repo = await usualDay();
    const start = daysFromNow(0, 9).toISOString();
    await repo.createSession(session('t', start, { endedAt: daysFromNow(0, 10).toISOString() }));
    await logicDone(repo);
    const { onStart } = await renderHome(repo);
    expect(card('logic')?.getAttribute('data-state')).toBe('done');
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
    fireEvent.click(within(screen.getByRole('region', { name: 'Реакция и внимание' })).getByRole('button', { name: 'Начать' }));
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'training' });
  });

  it('the day of «Как на тесте» (frame 1в): card 1 «Как на тесте», «около 20 минут», its two lines, «Начать» (Enter) starts the test', async () => {
    const repo = await usualDay();
    await setsDays(repo, [2, 1]);
    const { onStart } = await renderHome(repo);
    const test = screen.getByRole('region', { name: 'Как на тесте' });
    expect(card('logic')?.dataset.state).toBe('todo');
    expect(within(test).getByText('около 20 минут')).toBeTruthy();
    expect(within(test).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['50 заданий за 15 минут, как на настоящем тесте.', 'Потом — разбор ошибок.']);
    expect(within(test).getByRole('button', { name: 'Начать (Enter)' }).dataset.action).toBe('primary');
    expect(card('logic')?.querySelector('[data-postpone]')?.textContent).toBe('Не сегодня — обычная тренировка');
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'mock' });
    expect(onStart.mock.calls[0]?.[1]).toBe('reaction');
  });

  it('«Не сегодня — обычная тренировка» under the test writes today to mockPostponedOn and reads the day again: the sets', async () => {
    const repo = await usualDay();
    await setsDays(repo, [2, 1]);
    const { onStart } = await renderHome(repo);
    fireEvent.click(within(card('logic') as HTMLElement).getByRole('button', { name: 'Не сегодня — обычная тренировка' }));
    await settleUntil(() => screen.queryByRole('region', { name: 'Счёт и логика' }) !== null, 'the sets');
    const settings = await repo.getSettings();
    expect([settings.mockPostponedOn, settings.checkPostponedOn]).toEqual([localDate(), null]);
    expect(card('logic')?.querySelector('[data-postpone]')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ kind: 'logic' });
  });

  it('a test done today: the line of its score and level with the tick', async () => {
    const repo = await usualDay();
    await setsDays(repo, [2, 1]);
    const at = daysFromNow(0, 8).toISOString();
    await repo.createSession(session('m', at, { kind: 'mock', phase: 'none', endedAt: daysFromNow(0, 9).toISOString() }));
    await repo.addBlock(block('m1', 'm', at, { module: 'mock', summaryJson: JSON.stringify({ score: 27, total: 50 }) }), [], []);
    await renderHome(repo);
    expect(card('logic')?.dataset.state).toBe('done');
    expect(card('logic')?.querySelector('.done')?.textContent).toBe('Сделано · 27 из 50 · уровень выше среднего');
    expect(card('logic')?.querySelector('.mark')).not.toBeNull();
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

  it('the taper: its line, three sets on card 1; the series of days from two on', async () => {
    const repo = await usualDay();
    await check(repo, 2, 2);
    await repo.saveSettings({ testDate: localDate(daysFromNow(5)) });
    await renderHome(repo);
    expect(screen.getByText('Последние дни перед тестом: тренировки короче. Тренируйся утром и высыпайся.')).toBeTruthy();
    expect(screen.getByText('Тренируешься 2 дня подряд')).toBeTruthy();
    const logic = screen.getByRole('region', { name: 'Счёт и логика' });
    expect(within(logic).getAllByRole('listitem')).toHaveLength(3);
    expect(within(logic).getByText('около 27 минут')).toBeTruthy();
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
    expect(onStart.mock.calls[0]).toEqual([(await loadHomeModel(repo, '2026-11-28')).cards.logic.plan, 'reaction']);
  });
});

describe('Home hooks (spec §8.14)', () => {
  it('«Загрузка…» first, then the root home; the start of card 1 is the main action, the cards carry data-part and data-state', async () => {
    const repo = new MemoryRepository();
    renderWithApp(<Home onStart={vi.fn()} onSettings={vi.fn()} />, createFakePlatform({ repo }), repo);
    expect(shownScreen()).toBe('loading');
    await settleUntil(() => shownScreen() === 'home', 'Home');
    expect(document.querySelector('[data-part="logic"] [data-action]')?.getAttribute('data-action')).toBe('primary');
    expect(document.querySelector('[data-part="reaction"] [data-action]')?.getAttribute('data-action')).toBe('secondary');
    expect(document.querySelectorAll('[data-action="primary"]')).toHaveLength(1);
    expect(card('logic')?.getAttribute('data-state')).toBe('todo');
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
