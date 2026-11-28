import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryRepository } from '../data/memoryRepository';
import { exportBundle } from '../data/export';
import { block, item, session, trial } from '../data/repository.contract';
import { deriveRatings } from '../engine/derive';
import { planFree, planFreeSet, type SessionPlan } from '../engine/planner';
import type { SessionKind } from '../engine/types';
import { nextTask, settleUntil } from '../testing/domFakes';
import { createFakePlatform, type FakePlatformOptions } from '../testing/fakePlatform';
import App, { worldOf } from './App';

/** The data-screen of the screen on display (spec §8.14). */
const shownScreen = (): string | null => document.querySelector('[data-screen]')?.getAttribute('data-screen') ?? null;
const attrOf = (name: string, attr: string): string | null => screen.getByRole('button', { name }).getAttribute(attr);
/** The items of the top bar (spec §8.1). */
const barItems = (): HTMLButtonElement[] => within(screen.getByRole('navigation', { name: 'Разделы' })).getAllByRole<HTMLButtonElement>('button');
/** The section the bar marks as current, by its data-nav. */
const current = (): string | null => barItems().find((b) => b.getAttribute('aria-current') === 'page')?.getAttribute('data-nav') ?? null;
/** Clicks an item of the top bar. */
const go = (name: string): void => {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Разделы' })).getByRole('button', { name }));
};
const inSession = (): boolean => screen.queryByRole('region', { name: 'Сессия' }) !== null;
/** A card of «Упражнения» by its data-exercise (spec §8.14), once the page has loaded. */
async function findCard(id: string): Promise<HTMLElement> {
  await screen.findByRole('region', { name: 'Упражнения' });
  const card = document.querySelector<HTMLElement>(`[data-exercise="${id}"]`);
  if (card === null) throw new Error(`no card ${id}`);
  return card;
}
/** The main button of Home: the card of the day Enter starts, «Счёт и логика» first. */
const HOME_START = 'Начать (Enter)';

/**
 * Leaves the session: Escape on the pre-session check leaves it; a session in the notebook has no check, so Escape on its
 * first screen opens the pause, whose way out ends it (key listeners are attached a task after a screen mounts).
 */
async function leaveSession(): Promise<void> {
  await settleUntil(() => {
    if (inSession()) {
      const exit = document.querySelector<HTMLElement>('.session [data-screen="pause"] [data-action="exit"]');
      if (exit !== null) fireEvent.click(exit);
      else fireEvent.keyDown(document.body, { key: 'Escape' });
    }
    return !inSession() && shownScreen() !== 'loading' && shownScreen() !== null;
  }, 'out of the session');
}

async function renderApp(options: FakePlatformOptions = {}) {
  const platform = createFakePlatform(options);
  render(<App platform={platform} />);
  // Not findByRole: Home must be idle, its Enter listener attached, before a test presses a key.
  await settleUntil(() => screen.queryByRole('button', { name: HOME_START }) !== null, 'Home');
  return platform;
}

describe('App', () => {
  it('has no app heading: the name is in the window title only; the top bar is on Home (spec §8.1, §7.13)', async () => {
    await renderApp();
    expect(screen.queryByText('Тренажёр отбора')).toBeNull();
    // The heading of «Сегодня» is the date (mockup frame 1а).
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^[А-Я][а-я]+, \d+ [а-я]+$/);
    expect(current()).toBe('home');
  });

  // Регрессия: без cleanup между тестами DOM накапливается и getByRole находит две панели.
  it('starts each test with a clean DOM', async () => {
    await renderApp();
    expect(screen.getAllByRole('navigation', { name: 'Разделы' })).toHaveLength(1);
  });

  it('the bar comes before the section: Tab reaches its four items first', async () => {
    await renderApp();
    const bar = screen.getByRole('navigation', { name: 'Разделы' });
    const main = document.querySelector('main');
    expect(main).not.toBeNull();
    expect(bar.compareDocumentPosition(main as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Nothing in the section takes the focus away from the start of the page.
    expect(document.activeElement).toBe(document.body);
  });

  it('the bar goes to each of the four sections and marks it; the section is the one of §8.1', async () => {
    await renderApp();
    go('Результаты');
    expect(await screen.findByRole('heading', { name: 'Реакция и внимание' })).toBeTruthy();
    expect(current()).toBe('results');
    go('Упражнения');
    expect(await screen.findByRole('region', { name: 'Упражнения' })).toBeTruthy();
    expect(current()).toBe('exercises');
    go('Настройки');
    expect(await screen.findByRole('region', { name: 'Настройки' })).toBeTruthy();
    expect(current()).toBe('settings');
    go('Сегодня');
    expect(await screen.findByRole('button', { name: HOME_START })).toBeTruthy();
    expect(current()).toBe('home');
  });

  it('Escape on a section does nothing', async () => {
    await renderApp();
    for (const [item, shown] of [['Результаты', 'results'], ['Упражнения', 'exercises'], ['Настройки', 'settings'], ['Сегодня', 'home']] as const) {
      go(item);
      await settleUntil(() => shownScreen() === shown, shown);
      await nextTask();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      fireEvent.keyDown(window, { key: 'Escape' });
      await nextTask();
      expect(shownScreen()).toBe(shown);
      expect(current()).toBe(shown);
    }
  });

  it('after a mouse click on «Сегодня», Enter still starts the card of the day (U-R31)', async () => {
    await renderApp();
    go('Настройки');
    await screen.findByText(/^Версия /);
    const home = within(screen.getByRole('navigation', { name: 'Разделы' })).getByRole('button', { name: 'Сегодня' });
    home.focus();
    fireEvent.click(home, { detail: 1 });
    await settleUntil(() => screen.queryByRole('button', { name: HOME_START }) !== null, 'Home');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Enter' });
    expect(await screen.findByRole('region', { name: 'Сессия' })).toBeTruthy();
  });

  it('Enter on Home opens the session screen of card 1: in the notebook, without the pre-session check; no bar in a session (§8.9)', async () => {
    await renderApp();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    const session = await screen.findByRole('region', { name: 'Сессия' });
    expect(within(session).queryByText('Проверка экрана и питания…')).toBeNull();
    await settleUntil(() => shownScreen() === 'instruction', 'the rule of the first set');
    expect(document.documentElement.dataset.world).toBe('paper');
    expect(screen.queryByRole('navigation', { name: 'Разделы' })).toBeNull();
  });

  it('a reaction exercise still starts with the pre-session check, on the device', async () => {
    await renderApp();
    go('Упражнения');
    fireEvent.click(await findCard('szmr'));
    const session = await screen.findByRole('region', { name: 'Сессия' });
    expect(within(session).getByText('Проверка экрана и питания…')).toBeTruthy();
    expect(document.documentElement.dataset.world).toBe('device');
    await leaveSession();
  });

  it('a session started on Home returns to Home', async () => {
    await renderApp();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await screen.findByRole('region', { name: 'Сессия' });
    await leaveSession();
    expect(shownScreen()).toBe('home');
    expect(current()).toBe('home');
  });

  it('«Результаты»: a row opens the page of its exercise, the bar still on «Результаты»; Esc goes back to the row (spec §8.1)', async () => {
    await renderApp();
    go('Результаты');
    fireEvent.click(await screen.findByRole('button', { name: 'Поймай момент: ещё не тренировал' }));
    await settleUntil(() => shownScreen() === 'results-exercise', 'the exercise page');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Поймай момент');
    expect(current()).toBe('results');
    await nextTask();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await settleUntil(() => shownScreen() === 'results', 'Results');
    expect(document.activeElement?.getAttribute('data-exercise')).toBe('rdo');
    // «Назад» does the same; the bar goes back to «Результаты» too.
    fireEvent.click(screen.getByRole('button', { name: 'Поймай момент: ещё не тренировал' }));
    await settleUntil(() => shownScreen() === 'results-exercise', 'the exercise page');
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    await settleUntil(() => shownScreen() === 'results', 'Results');
  });

  it('«Тренировать отдельно» on the page of an exercise opens its free training; leaving it returns to «Упражнения»', async () => {
    await renderApp();
    go('Результаты');
    fireEvent.click(await screen.findByRole('button', { name: 'Память: ещё не тренировал' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Тренировать отдельно (Enter)' }));
    expect(await screen.findByRole('region', { name: 'Сессия' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Разделы' })).toBeNull();
    await leaveSession();
    expect(await screen.findByRole('region', { name: 'Упражнения' })).toBeTruthy();
  });

  it('an exercise chosen in «Упражнения» opens the session screen without the bar; leaving it returns to «Упражнения»', async () => {
    await renderApp();
    go('Упражнения');
    fireEvent.click(await findCard('rdo'));
    expect(await screen.findByRole('region', { name: 'Сессия' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Разделы' })).toBeNull();
    await leaveSession();
    expect(await screen.findByRole('region', { name: 'Упражнения' })).toBeTruthy();
    expect(current()).toBe('exercises');
  });

  it('the check started on Home returns to Home', async () => {
    await renderApp();
    fireEvent.click(screen.getByRole('button', { name: HOME_START }));
    await screen.findByRole('region', { name: 'Сессия' });
    await leaveSession();
    expect(current()).toBe('home');
  });

  it('while Settings restores a file, the bar is locked: the screen stays open', async () => {
    const platform = await renderApp();
    go('Настройки');
    await screen.findByText(/^Версия /);
    let release: () => void = () => undefined;
    platform.backupNow = () =>
      new Promise((resolve) => {
        release = () => { resolve(null); };
      });
    const source = new MemoryRepository();
    await source.createSession(session('s1', '2026-10-01T08:00:00.000Z'));
    await source.addBlock(block('b1', 's1', '2026-10-01T08:01:00.000Z'), [trial('t1', 'b1', 0)], []);
    const text = await exportBundle(source, '0.2.0');
    fireEvent.change(screen.getByLabelText('Файл копии'), { target: { files: [new File([text], 'trainer-export.json')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Восстановить' }));
    await settleUntil(() => screen.queryByText('Резервная копия…') !== null, 'the restore');
    for (const item of barItems()) expect(item.disabled, item.textContent).toBe(true);
    go('Сегодня');
    expect(shownScreen()).toBe('settings');

    release();
    await settleUntil(() => screen.queryByText(/^Готово\./) !== null, 'the result');
    for (const item of barItems()) expect(item.disabled, item.textContent).toBe(false);
    go('Сегодня');
    expect(await screen.findByRole('button', { name: HOME_START })).toBeTruthy();
  });

  it('shows why the database did not open', async () => {
    const platform = createFakePlatform();
    platform.openRepository = () => Promise.reject(new Error('файл занят'));
    render(<App platform={platform} />);
    expect(shownScreen()).toBe('loading');
    expect(await screen.findByText(/Не удалось открыть базу данных.*файл занят/)).toBeTruthy();
    expect(shownScreen()).toBe('boot-error');
    expect(attrOf('Повторить', 'data-action')).toBe('primary');
  });

  it('retries opening the database on «Повторить»', async () => {
    const platform = createFakePlatform();
    let calls = 0;
    platform.openRepository = () => (++calls === 1 ? Promise.reject(new Error('файл занят')) : Promise.resolve(platform.repo));
    render(<App platform={platform} />);
    await screen.findByText(/файл занят/);
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByRole('button', { name: HOME_START })).toBeTruthy();
    expect(calls).toBe(2);
  });
});

describe('worldOf (spec §9.2)', () => {
  it.each<[SessionKind, 'paper' | 'device']>([
    ['training', 'device'],
    ['diagnostic', 'device'],
    ['free', 'device'],
    ['logic', 'paper'],
    ['mock', 'paper'],
  ])('a %s session is drawn on %s', (kind, world) => {
    expect(worldOf({ screen: 'session', plan: { ...planFree('pzmr', 1), kind }, from: 'home' })).toBe(world);
  });

  it('a free session by what it plays: a set in the notebook — number series too —, a reaction or memory exercise on the device', () => {
    const session = (plan: SessionPlan) => worldOf({ screen: 'session', plan, from: 'exercises' });
    expect(session(planFreeSet('mental', 1))).toBe('paper');
    expect(session(planFreeSet('numseries', 1))).toBe('paper');
    expect(session(planFree('memory', 1))).toBe('device');
    expect(session(planFree('szmr', 1))).toBe('device');
  });

  it('every section outside a session is paper', () => {
    for (const screen of ['home', 'results', 'exercises', 'settings'] as const) expect(worldOf({ screen })).toBe('paper');
    expect(worldOf({ screen: 'results-exercise', exercise: 'pzmr' })).toBe('paper');
  });
});

describe('the world on display (spec §9.1, §9.2)', () => {
  const world = (): [string | undefined, string | undefined] => [document.documentElement.dataset.world, document.documentElement.dataset.theme];
  beforeEach(() => {
    delete document.documentElement.dataset.world;
    delete document.documentElement.dataset.theme;
  });

  it('Home and the other sections are paper, light; the new screens sit in .app-chrome', async () => {
    await renderApp();
    expect(world()).toEqual(['paper', 'light']);
    expect(document.querySelector('main')?.classList.contains('app-chrome')).toBe(true);
    expect(screen.getByRole('navigation', { name: 'Разделы' }).closest('header')?.classList.contains('app-chrome')).toBe(true);
    go('Настройки');
    await screen.findByRole('region', { name: 'Настройки' });
    expect(world()).toEqual(['paper', 'light']);
  });

  it('a training session is the device; leaving it is paper again', async () => {
    await renderApp();
    // The first day's card is «Проверка»: put off, it is a training.
    fireEvent.click(screen.getByRole('button', { name: 'Не сегодня — обычная тренировка' }));
    await settleUntil(() => screen.queryByRole('region', { name: 'Реакция и внимание' }) !== null, 'the training card');
    fireEvent.click(within(screen.getByRole('region', { name: 'Реакция и внимание' })).getByRole('button', { name: 'Начать' }));
    await screen.findByRole('region', { name: 'Сессия' });
    expect(world()).toEqual(['device', 'light']);
    // The session window holds its own .app-chrome, so the page around it has none: no new rule reaches a signal screen.
    expect(document.querySelector('main')?.classList.contains('app-chrome')).toBe(false);
    await leaveSession();
    expect(world()).toEqual(['paper', 'light']);
    expect(document.querySelector('main')?.classList.contains('app-chrome')).toBe(true);
  });

  it('the check is the device', async () => {
    await renderApp();
    fireEvent.click(within(screen.getByRole('region', { name: 'Проверка' })).getByRole('button', { name: 'Начать' }));
    await screen.findByRole('region', { name: 'Сессия' });
    expect(world()).toEqual(['device', 'light']);
    await leaveSession();
    expect(world()).toEqual(['paper', 'light']);
  });

  it('the sets of «Счёт и логика», which Enter starts first, are paper', async () => {
    await renderApp();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await screen.findByRole('region', { name: 'Сессия' });
    expect(world()).toEqual(['paper', 'light']);
  });

  it('a free exercise is the device', async () => {
    await renderApp();
    go('Упражнения');
    fireEvent.click(await findCard('memory'));
    await screen.findByRole('region', { name: 'Сессия' });
    expect(world()).toEqual(['device', 'light']);
    await leaveSession();
    expect(world()).toEqual(['paper', 'light']);
  });
});

describe('the theme (spec §9.2)', () => {
  const world = (): [string | undefined, string | undefined] => [document.documentElement.dataset.world, document.documentElement.dataset.theme];
  beforeEach(() => {
    delete document.documentElement.dataset.world;
    delete document.documentElement.dataset.theme;
  });

  it('«Тёмное» in Settings sets data-theme="dark" at once and saves it; «Светлое» brings light back', async () => {
    const platform = await renderApp();
    go('Настройки');
    await screen.findByRole('region', { name: 'Настройки' });
    fireEvent.click(screen.getByRole('button', { name: 'Тёмное' }));
    expect(world()).toEqual(['paper', 'dark']);
    await waitFor(async () => {
      expect((await platform.repo.getSettings()).theme).toBe('dark');
    });
    go('Сегодня');
    await screen.findByRole('button', { name: HOME_START });
    expect(world()).toEqual(['paper', 'dark']);
    go('Настройки');
    await screen.findByRole('region', { name: 'Настройки' });
    fireEvent.click(screen.getByRole('button', { name: 'Светлое' }));
    expect(world()).toEqual(['paper', 'light']);
  });

  it('at startup the attribute comes from the setting, before Home is shown', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ theme: 'dark' });
    const platform = createFakePlatform({ repo });
    render(<App platform={platform} />);
    await screen.findByRole('navigation', { name: 'Разделы' });
    expect(world()).toEqual(['paper', 'dark']);
  });

  it('a setting that cannot be read opens the app light', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ theme: 'dark' });
    let reads = 0;
    const getSettings = repo.getSettings.bind(repo);
    repo.getSettings = () => (++reads === 1 ? Promise.reject(new Error('база занята')) : getSettings());
    await renderApp({ repo });
    expect(world()[1]).toBe('light');
  });

  it('the theme does not reach the device: a session keeps the colours of the device whatever the setting', async () => {
    const repo = new MemoryRepository();
    await repo.saveSettings({ theme: 'dark' });
    await renderApp({ repo });
    go('Упражнения');
    fireEvent.click(await findCard('memory'));
    await screen.findByRole('region', { name: 'Сессия' });
    expect(world()[0]).toBe('device');
    // The device tokens are one rule, the dark theme is scoped to paper: no rule pairs the device with a theme.
    const tokens = readFileSync(join(process.cwd(), 'src/ui/styles/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...tokens.matchAll(/([^{}]+)\{/g)].map((m) => (m[1] ?? '').trim());
    expect(selectors.filter((sel) => sel.includes('data-theme'))).toEqual([":root[data-world='paper'][data-theme='dark']"]);
    await leaveSession();
    expect(world()).toEqual(['paper', 'dark']);
  });
});

describe('startup', () => {
  async function logOf(repo: MemoryRepository) {
    return repo.listLog(20);
  }

  it('logs a failed backup as an error', async () => {
    const repo = new MemoryRepository();
    await renderApp({ repo, kind: 'tauri', backup: { ok: false, path: null, error: 'disk full', at: 1 } });
    const log = await logOf(repo);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ level: 'error', message: 'Резервная копия: disk full' });
  });

  it('logs a successful backup as info with its path', async () => {
    const repo = new MemoryRepository();
    await renderApp({ repo, kind: 'tauri', backup: { ok: true, path: 'C:\\b\\trainer.db', error: null, at: 1 } });
    expect((await logOf(repo))[0]).toMatchObject({ level: 'info', message: 'Резервная копия: C:\\b\\trainer.db' });
  });

  it('logs "копия не нужна" when no copy was made', async () => {
    const repo = new MemoryRepository();
    await renderApp({ repo, kind: 'tauri', backup: { ok: true, path: null, error: null, at: 1 } });
    expect((await logOf(repo))[0]).toMatchObject({ level: 'info', message: 'Резервная копия: новая копия не понадобилась' });
  });

  it('writes nothing about a backup on the web', async () => {
    const repo = new MemoryRepository();
    await renderApp({ repo, backup: null });
    expect(await logOf(repo)).toEqual([]);
  });

  it('installs the error log', async () => {
    const repo = new MemoryRepository();
    await renderApp({ repo });
    window.dispatchEvent(new ErrorEvent('error', { message: 'стартовый тест', error: new Error('стартовый тест') }));
    await expect.poll(async () => (await logOf(repo)).length).toBe(1);
  });

  it('rebuilds the caches from history before Home loads (R30)', async () => {
    const repo = new MemoryRepository();
    await repo.createSession(session('s1', '2026-10-01T08:00:00.000Z', { endedAt: '2026-10-01T08:30:00.000Z' }));
    await repo.addBlock(block('b1', 's1', '2026-10-01T08:01:00.000Z', { module: 'numseries' }), [], [
      item('i1', 'b1', '2026-10-01T08:02:00.000Z', { family: 'arith', correct: true }),
      item('i2', 'b1', '2026-10-01T08:03:00.000Z', { family: 'geom', correct: false }),
    ]);
    await repo.saveRatings(new Map([['powers', { rating: 1500, n: 7 }]])); // stale: disagrees with the items
    const expected = deriveRatings(await repo.listLogicItems());
    expect(expected.has('powers')).toBe(false);

    await renderApp({ repo });

    expect(await repo.getRatings()).toEqual(expected);
  });

  it('logs a failed rebuild and still opens Home', async () => {
    const repo = new MemoryRepository();
    // The rebuild at start reads the tasks first; Home reads them again for the plan of card 1, and then they load.
    const list = repo.listLogicItems.bind(repo);
    let reads = 0;
    repo.listLogicItems = () => (reads++ === 0 ? Promise.reject(new Error('база повреждена')) : list());
    await renderApp({ repo });
    const log = await logOf(repo);
    expect(log.some((r) => r.level === 'error' && r.message.includes('база повреждена'))).toBe(true);
  });
});
