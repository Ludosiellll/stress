import type { Page } from '@playwright/test';
import type { BlockRow } from '../../src/data/rows';
import type { ModuleId } from '../../src/engine/types';
import { cancelPendingPresses, exportedFile, historyBundle, openApp, pageDate, playMock, playSeries, playSession, playTaskSet, pressUntil, restoreBundle, type Screen } from './bot';
import {
  action,
  dayCard,
  E2E_URL,
  escapeUntil,
  expect,
  expectFitsViewport,
  expectFitsWidth,
  freshPage,
  goTo,
  lineCount,
  openProgress,
  pauseWithEscape,
  postponeCheck,
  primary,
  screenIs,
  shot,
  startCard,
  startDiagnostic,
  startExercise,
  startTraining,
  test,
} from './fixtures';

// Whole sessions at scale 0.02 still take tens of seconds each.
test.describe.configure({ timeout: 240_000 });

/** What a result card says (§7.1), read when the bot reaches it; texts with plain spaces. */
interface ResultSeen {
  exercise: string;
  verdict: string;
  title: string;
  /** The lines under the title: verdict, number, tip, difficulty, flag. */
  lines: string[];
  /** «Подробнее», row by row. */
  details: string[];
}

/** The result card on screen, by its hooks (§8.14) and its «Подробнее» list. */
async function readResult(page: Page): Promise<ResultSeen> {
  return page.locator('.session [data-screen="result"]').evaluate((el) => {
    const plain = (t: string | null): string => (t ?? '').replace(/\s+/g, ' ').trim();
    return {
      exercise: el.getAttribute('data-exercise') ?? '',
      verdict: el.getAttribute('data-verdict') ?? '',
      title: plain(el.querySelector('h2')?.textContent ?? null),
      lines: [...el.querySelectorAll(':scope > p')].map((p) => plain(p.textContent)),
      details: [...el.querySelectorAll('[aria-label="Подробнее"] li')].map((li) => plain(li.textContent)),
    };
  });
}

/** The row of «Подробнее» in which a perfect player made no mistake, by exercise (§7.6). */
const PERFECT_ROWS: Readonly<Record<string, RegExp>> = {
  pzmr: /^Верных нажатий: (\d+) из \1$/,
  szmr: /^Верных нажатий: (\d+) из \1$/,
  gonogo: /^Верных нажатий: (\d+) из \1$/,
  pomeh: /^Верных нажатий: (\d+) из \1$/,
  stroop: /^Верных нажатий: (\d+) из \1$/,
  taskswitch: /^Верных нажатий: (\d+) из \1$/,
  rdo: /^Попал точно: (\d+) из \1$/,
  memory: /^Рядов без единой ошибки: (\d+) из \1$/,
  gorbov: /^Лишних нажатий: 0$/,
  schulte: /^Лишних нажатий: 0$/,
  numseries: /^Верно: (\d+) из \1$/,
};

/** Headless Chromium can drop frames: a card whose every part did is not counted, and says so (§7.7, flag 1). */
const NOTHING_COUNTED = 'Компьютер притормозил — результат мог получиться неточным и не засчитан.';

/**
 * Every result card the bot reaches is that of a perfect player: its row of «Подробнее» names no mistake (the bot plays
 * perfectly, so anything less is a bug) — unless every part dropped frames, and then the card says so.
 */
function checkResults(page: Page, results: ResultSeen[]): (kind: Screen) => Promise<void> {
  return async (kind) => {
    if (kind !== 'result') return;
    const r = await readResult(page);
    results.push(r);
    if (r.verdict === 'none') {
      expect(r.lines, `${r.exercise}: a card without a verdict says why`).toContain(NOTHING_COUNTED);
      return;
    }
    const row = PERFECT_ROWS[r.exercise];
    expect(row, `a perfect row for ${r.exercise}`).toBeDefined();
    expect(r.details.filter((d) => row?.test(d) === true), `${r.exercise}: ${r.details.join(' | ')}`).toHaveLength(1);
  };
}

/** The exercise of every rule screen the bot passes (`data-exercise`, §8.14). */
function collectRules(page: Page, exercises: string[]): (kind: Screen) => Promise<void> {
  return async (kind) => {
    if (kind === 'instruction') exercises.push((await page.locator('[data-screen="instruction"]').getAttribute('data-exercise')) ?? '');
  };
}

/**
 * A whole diagnostic: the six 0.1.0 segments, then Помехоустойчивость, Струп, Переключение правил and the span protocol.
 * Its number series is a form v2 (F12): under the e2e scale items 1–3, arith, a letter series and a digit sum, so the bot
 * answers a letter item in every run (T-R68).
 */
async function runDiagnostic(page: Page): Promise<void> {
  await startDiagnostic(page);
  const rules: string[] = [];
  const first = await playSession(page, { onScreen: collectRules(page, rules), stopAt: 'series', timeoutMs: 300_000 });
  expect(await playSeries(page)).toEqual(['number', 'letter', 'number']);
  const rest = await playSession(page, { onScreen: collectRules(page, rules), timeoutMs: 300_000 });
  // A diagnostic shows no result card (§7.10): its parts follow one another, its results come at the end.
  expect([...first, ...rest]).not.toContain('result');
  await screenIs(page, 'done');
  await expect(page.getByRole('heading', { name: 'Сессия завершена' })).toBeVisible();
  const results = page.getByRole('table', { name: 'Результаты диагностики' });
  await expect(results.locator('tbody tr')).toHaveCount(12);
  // Every indicator has a value: the diagnostic covered all ten modules, each condition with enough RTs.
  await expect(results).not.toContainText('нет данных');
  await expect(page.getByText(/^Индекс: \d+/)).toBeVisible();
  expect(new Set(rules)).toEqual(new Set(['pzmr', 'szmr', 'gonogo', 'rdo', 'gorbov', 'numseries', 'pomeh', 'stroop', 'taskswitch', 'memory']));
}

/** Waits until the reaction bot has seen at least `n` stimuli. */
async function waitForStimuli(page: Page, n: number): Promise<void> {
  await page.waitForFunction((count) => (window.__bot?.stimuli.length ?? 0) >= count, n);
}

/**
 * The reaction block on screen listens to Escape: its canvas is up and two frames have passed, so its effects (the
 * Escape listener of the view, the session's own listener a task later) have run. The first stimulus comes no sooner
 * than its ISI after that (at least 500 ms in every block played here).
 */
async function reactionListening(page: Page): Promise<void> {
  await expect(page.locator('.reaction canvas')).toBeVisible();
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => { requestAnimationFrame(() => { r(); }); })));
}

test('full training session at scale 0.02: one result per exercise, none for the warm-up, the end of the card right after the last result; Home then shows the card done', async ({ page }) => {
  await openApp(page, E2E_URL);
  // The first day is a check day: the check is put off, the card is a training (§6.5).
  await startTraining(page);
  const results: ResultSeen[] = [];
  const rules: string[] = [];
  const screens = await playSession(page, {
    onScreen: async (kind) => {
      await checkResults(page, results)(kind);
      await collectRules(page, rules)(kind);
    },
  });
  // No wellbeing form (§10.6): the end of the card comes right after the last result.
  expect(screens.filter((k) => k !== 'none').slice(-2)).toEqual(['result', 'done']);
  // Number series left the card «Реакция и внимание» (§6.3): a training has no series screen.
  expect(screens).not.toContain('series');
  // The first day's plan («База», no history): the ПЗМР warm-up, СЗМР and Go/No-Go, Память as the short one; no finisher.
  expect([...new Set(rules)]).toEqual(['pzmr', 'szmr', 'gonogo', 'memory']);
  // One result per exercise after its last part; the warm-up has none (§7.2, §12.4).
  expect(results.map((r) => r.exercise)).toEqual(['szmr', 'gonogo', 'memory']);
  expect(results.map((r) => r.title)).toEqual(['Реакция с выбором', 'Нажать или удержаться', 'Память']);
  // The first exercise after the warm-up names it in «Подробнее» (§7.6); the others do not.
  expect(results[0]?.details.some((d) => d.startsWith('Разминка сегодня: '))).toBe(true);
  expect(results.slice(1).some((r) => r.details.some((d) => d.startsWith('Разминка')))).toBe(false);
  // The end of the card (§7.9): its name and date, the minutes, the warm-up first, then a row per result.
  await screenIs(page, 'done');
  const done = page.locator('[data-screen="done"]');
  await expect(done.locator('.card-done-who')).toHaveText(/^Реакция и внимание · \d{1,2} [а-я]+$/);
  await expect(done.getByRole('heading', { level: 2 })).toHaveText(/^Готово · \d+ минут[аы]?$/);
  const rows = done.getByRole('list', { name: 'Результаты' }).getByRole('listitem');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toHaveText(/^Разминка /);
  const verdicts = results.map((r) => (r.verdict === 'none' ? 'Без оценки' : 'Первый результат'));
  // The name and the verdict stand in two columns (§7.9): read as their text, one space between them.
  expect((await rows.allTextContents()).slice(1)).toEqual(results.map((r, i) => `${r.title} ${verdicts[i] ?? ''}`));
  // Card 1 was not done when this one started: the end says so (§7.9).
  await expect(done.getByText('Ещё не сделано: „Счёт и логика“ — можно в любое время.')).toBeVisible();
  await primary(page);
  await screenIs(page, 'home');
  // The card is done, with the line of its results; card 1 is still to do, expanded; one day is no series yet (§8.2, §7.9).
  await expect(dayCard(page, 'reaction')).toHaveAttribute('data-state', 'done');
  await expect(dayCard(page, 'reaction').locator('.done')).toHaveText(/^Сделано/);
  await expect(dayCard(page, 'logic')).toHaveAttribute('data-state', 'todo');
  await expect(dayCard(page, 'logic').locator('[data-action="primary"]')).toBeVisible();
  await expect(page.getByText('На сегодня всё. До завтра.')).toHaveCount(0);
  await expect(page.getByText(/^Тренируешься/)).toHaveCount(0);
});

test('9 days before the test Home shows the line of the taper; the card is shorter', async ({ page }) => {
  const TAPER = 'Последние дни перед тестом: тренировки короче. Тренируйся утром и высыпайся.';
  await openApp(page, E2E_URL);
  await expect(page.getByRole('link', { name: 'Указать дату теста' })).toBeVisible();
  await expect(page.getByText(TAPER)).toHaveCount(0);

  await goTo(page, 'settings');
  await page.getByLabel('Дата теста').fill(await pageDate(page, 9));
  await goTo(page, 'home');
  await expect(page.getByText('До теста 9 дней')).toBeVisible();
  await expect(page.getByText(TAPER)).toBeVisible();
  // The taper card: 1 + 3 + 3 + 2 minutes (§6.3).
  await postponeCheck(page);
  await expect(dayCard(page, 'reaction').locator('.part-head span')).toHaveText('около 9 минут');

  // Clearing the date brings the usual card back at once.
  await goTo(page, 'settings');
  await page.getByRole('button', { name: 'Убрать дату' }).click();
  await goTo(page, 'home');
  await expect(page.getByText(TAPER)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Указать дату теста' })).toBeVisible();
  await expect(dayCard(page, 'reaction').locator('.part-head span')).toHaveText('около 15 минут');
});

test('on day 21 the session starts with a long series; its result compares with the earlier one and names the best', async ({ page }) => {
  await openApp(page, E2E_URL);
  // Four trainings 20, 16, 12 and 8 days ago, each with a run: ПЗМР (mean 250), СЗМР, Go/No-Go, РДО. Today is day 21
  // and the fifth run is ПЗМР again.
  const run = (module: ModuleId, mean: number): Partial<BlockRow> => ({
    module,
    flags: ['test_format'],
    summaryJson: JSON.stringify({ testFormat: { mean, sd: 30, errors: 1, falseStarts: 0, thirds: [mean, mean, mean] } }),
  });
  const text = await historyBundle(page, {
    sessions: [
      { daysAgo: 20, blocks: [run('pzmr', 250)] },
      { daysAgo: 16, blocks: [run('szmr', 400)] },
      { daysAgo: 12, blocks: [run('gonogo', 330)] },
      { daysAgo: 8, blocks: [run('rdo', 20)] },
    ],
  });
  await restoreBundle(page, text);
  // No check in this history: put off, the card is a training, and its first exercise the long series (§8.2). Card 1,
  // still to do, is the expanded one: card 2 names its exercises in one line.
  await postponeCheck(page);
  await expect(dayCard(page, 'reaction').locator('.part p')).toHaveText(/^Длинная серия: простая реакция · /);
  await startCard(page);
  // The session opens with the run: its instruction (the long series is a badge, §8.4), then its block and its result.
  await playSession(page, { stopAt: 'instruction' });
  const instruction = page.locator('[data-screen="instruction"]');
  await expect(instruction).toHaveAttribute('data-exercise', 'pzmr');
  await expect(instruction.getByRole('list', { name: 'Значки' })).toContainText(/^Длинная серия: \d+ сигнал(а|ов)? подряд, как на отборе\. Первые 5 — пробные\.$/);
  await playSession(page, { stopAt: 'result' });
  const result = await readResult(page);
  expect(result).toMatchObject({ exercise: 'pzmr', title: 'Длинная серия: простая реакция' });
  // The run moves no difficulty (§7.7, flag 6): on the card or, under a flag about dropped frames, in «Подробнее».
  const longRun = /^Это длинная серия: \d+ сигнал(а|ов)? подряд, как на отборе\. На сложность она не влияет\.$/;
  expect([...result.lines, ...result.details].some((t) => longRun.test(t))).toBe(true);
  // At scale 0.02 all scored trials can drop their onset frames: then the run has no number, and the card no verdict.
  if (result.verdict !== 'none') {
    expect(result.lines).toContainEqual(expect.stringMatching(/^\d+ мс · обычно 250 мс$/));
    expect(result.details).toContainEqual(expect.stringMatching(/^Лучшая длинная серия: \d+ мс \(\d{1,2} [а-я]+( \d{4})?\)$/));
  }
  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'home');
});

/** The export `text` with every date and time moved `days` days back: the same history, as if it were that much older. */
function olderBy(text: string, days: number): string {
  return text.replace(/"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)"/g, (_, iso: string) => JSON.stringify(new Date(Date.parse(iso) - days * 86_400_000).toISOString()));
}

test('a check writes results, Home shows the card done; two weeks later the next one is compared with it', async ({ page, browser }) => {
  // Two whole checks of ten segments each.
  test.setTimeout(480_000);
  await openApp(page, E2E_URL);
  // First check = the baseline.
  await runDiagnostic(page);
  await expect(page.getByText('Первая диагностика — сравнивать пока не с чем')).toBeVisible();
  await primary(page);
  await screenIs(page, 'home');
  // The check made the card of the day done (§6.6); card 1 is left today.
  await expect(dayCard(page, 'reaction')).toHaveAttribute('data-state', 'done');
  await expect(dayCard(page, 'reaction')).toContainText('Проверка');
  await expect(dayCard(page, 'reaction').locator('.done')).toHaveText(/^Сделано/);
  await expect(dayCard(page, 'logic')).toHaveAttribute('data-state', 'todo');
  await expect(page.getByText('На сегодня всё. До завтра.')).toHaveCount(0);

  // Fifteen days later (the same history, moved back, in a fresh page): the check is due again, and the second one is
  // compared with the first.
  const later = await freshPage(browser);
  await restoreBundle(later.page, olderBy(await exportedFile(page), 15));
  await expect(dayCard(later.page, 'reaction')).toContainText('Раз в две недели: те же упражнения, чтобы увидеть, что изменилось.');
  await runDiagnostic(later.page);
  const next = later.page;
  await expect(next.getByRole('columnheader', { name: /^Прошлая \(№1, \d\d\.\d\d\.\d{4}\)$/ })).toBeVisible();
  // Columns: Показатель, Результат, Прошлая, Изменение, Ориентир, Перезапуск. Both checks have every value, so every row
  // has a change (Δ = 0 in the shown rounding reads «без изменений», A-R3).
  const rows = next.getByRole('table', { name: 'Результаты диагностики' }).locator('tbody tr');
  await expect(rows).toHaveCount(12);
  for (const row of await rows.all()) {
    const change = row.locator('td').nth(3);
    // A unit follows its number after a no-break space (A-R22): \s matches it.
    await expect(change).toHaveText(/^(без изменений|[+−][\d,]+(\s(мс|с|%))?, (лучше|хуже))$/);
    // A change reads at a glance: never broken over two lines.
    expect(await lineCount(change), await change.innerText()).toBe(1);
  }
  await expect(next.getByText(/^Индекс: \d+ \(прошлый — \d+\)$/)).toBeVisible();
  // At 1280×800 the six columns fit the screen: neither the results nor the session scroll sideways (A-R24), and
  // no header or cell wraps past two lines (in a 760 px column the labels, «Прошлая (№…)» and the norms take three).
  // Nobody pressed Escape: «Перезапуск» is «—» in every row (F11).
  for (const row of await rows.all()) await expect(row.locator('td').last()).toHaveText('—');
  await expectFitsWidth(next.locator('[data-screen="done"]'), '«Сессия завершена»');
  await expectFitsWidth(next.locator('.session'), '.session');
  for (const cell of await next.getByRole('table', { name: 'Результаты диагностики' }).locator('th, td').all()) {
    expect(await lineCount(cell), await cell.innerText()).toBeLessThanOrEqual(2);
  }
  // The table from its header row: «На главную» has the focus, which scrolls the screen to the bottom.
  await next.getByRole('table', { name: 'Результаты диагностики' }).evaluate((el) => { el.scrollIntoView({ block: 'start' }); });
  await shot(next, 'done-diagnostic-compare');
  await primary(next);
  await screenIs(next, 'home');
  await expect(dayCard(next, 'reaction')).toHaveAttribute('data-state', 'done');

  // The readiness index of the two checks is in «Подробнее» of «Результаты»: the 0.3.0 Progress screen (U-R38).
  await goTo(next, 'results');
  await openProgress(next);
  const readiness = next.locator('.readiness');
  await expect(readiness).toBeVisible();
  for (const ability of ['Реакция', 'Внимание', 'Переключение', 'Память', 'Логика']) {
    const value = readiness.locator('div').filter({ has: next.getByText(ability, { exact: true }) }).locator('dd');
    await expect(value, ability).toHaveText(/^\d+$/);
  }
  await expect(next.getByText(/^Общий индекс: \d+$/)).toBeVisible();
  await later.close();
  expect(later.errors, 'console errors of the later page').toEqual([]);
});

test('free «Поймай момент» twice: the second result compares with the first', async ({ page }) => {
  // Two whole free sessions of РДО.
  test.setTimeout(360_000);
  await openApp(page, E2E_URL);
  const results: ResultSeen[] = [];
  for (let session = 0; session < 2; session++) {
    await startExercise(page, 'rdo');
    const screens = await playSession(page, { onScreen: checkResults(page, results) });
    // A free exercise has no end screen: «Готово» on its result returns to «Упражнения» (§7.9).
    expect(screens).not.toContain('done');
    expect(screens.at(-1)).toBe('exercises');
    const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
    expect(kinds).toEqual(['rdo:timed']);
  }
  expect(results.map((r) => [r.exercise, r.title])).toEqual([
    ['rdo', 'Поймай момент'],
    ['rdo', 'Поймай момент'],
  ]);
  const [first, second] = results;
  // The first result has nothing to compare with; the second compares with it when the first had a number (headless
  // Chromium can drop frames, and then a session counts nothing).
  if (first?.verdict !== 'none') expect(first?.verdict).toBe('first');
  if (first?.verdict !== 'none' && second?.verdict !== 'none') {
    expect(['better', 'usual', 'worse']).toContain(second?.verdict);
    expect(second?.lines).toContainEqual(expect.stringMatching(/^В среднем мимо на \d+ мс · обычно \d+ мс$/));
  }
});

test('free training of Струп: its result has every press right', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'stroop');
  const results: ResultSeen[] = [];
  await playSession(page, { onScreen: checkResults(page, results) });
  expect(results.map((r) => r.title)).toEqual(['Цвет и слово']);
  const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
  expect(kinds).toEqual(['stroop:press']);
  await screenIs(page, 'exercises');
});

test('free training of Переключение правил: its result has every press right', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'taskswitch');
  const results: ResultSeen[] = [];
  await playSession(page, { onScreen: checkResults(page, results) });
  expect(results.map((r) => r.title)).toEqual(['Смена правил']);
  const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
  expect(kinds).toEqual(['taskswitch:press']);
  await screenIs(page, 'exercises');
});

test('free training of Помехоустойчивость: its result has every press right', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'pomeh');
  const results: ResultSeen[] = [];
  await playSession(page, { onScreen: checkResults(page, results) });
  expect(results.map((r) => r.title)).toEqual(['Реакция при помехах']);
  const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
  expect(kinds).toEqual(['pomeh:press']);
  await screenIs(page, 'exercises');
});

test('free training of Память: four parts, the four modes in turn, each reproduced exactly', async ({ page }) => {
  // Four parts of memory: digits, positions, the 3×3 card after its lesson, letters.
  test.setTimeout(420_000);
  // Scale 0.9: 5 minutes × 0.9 = round(3.6) = 4 parts of 75 s (§6.4), at 9 rows each (round(10 × 0.9)). From an empty
  // history the mode cycle starts at digits (U-R27).
  await openApp(page, '/?e2e=1&scale=0.9');
  await startExercise(page, 'memory');
  const results: ResultSeen[] = [];
  const instructions: { text: string; part: string | null }[] = [];
  const counters = new Set<string>();
  const check = checkResults(page, results);
  const screens = await playSession(page, {
    timeoutMs: 380_000,
    onScreen: async (kind) => {
      if (kind === 'instruction') {
        const instruction = page.locator('[data-screen="instruction"]');
        await expect(instruction).toHaveAttribute('data-exercise', 'memory');
        const part = instruction.locator('.instruction-part');
        instructions.push({ text: await instruction.innerText(), part: (await part.count()) > 0 ? await part.innerText() : null });
      }
      if (kind === 'lesson') await expect(page.getByRole('heading', { name: 'Как запоминать карточку 3×3.' })).toBeVisible();
      if (kind === 'memory') {
        // The first row of the part: its counter names the rows of the part.
        const counter = page.locator('.memory-response .muted');
        await expect(counter).toHaveText(/^Проба 1 из \d+$/, { timeout: 30_000 });
        counters.add(await counter.innerText());
      }
      await check(kind);
    },
  });
  expect(screens.filter((s) => s === 'memory')).toHaveLength(4);
  // Each part plays the next mode: its rule, with «Часть k из 4», instead of the rest (§8.4, §7.8).
  expect(screens).not.toContain('rest');
  expect(instructions.map((i) => i.part)).toEqual([null, 'Часть 2 из 4', 'Часть 3 из 4', 'Часть 4 из 4']);
  expect(instructions[0]?.text).toContain('4 части, около 5 минут');
  const modes = ['Запомни цифры', 'Клетки загораются', 'На карточке', 'Запомни буквы'];
  modes.forEach((mode, i) => {
    expect(instructions[i]?.text, mode).toContain(mode);
  });
  expect(instructions[2]?.text).toContain('Стратегия: читай строки как трёхзначные числа.');
  // The lesson comes once, right before the card's rule (F13).
  expect(screens.filter((s) => s === 'lesson')).toHaveLength(1);
  expect(screens[screens.indexOf('lesson') + 1]).toBe('instruction');
  // Every part plays 9 rows under this scale.
  expect([...counters]).toEqual(['Проба 1 из 9']);
  // One result after the last part: every position right, every row exact, a mode per row of «Подробнее» (§7.6).
  expect(results.map((r) => [r.exercise, r.title, r.verdict])).toEqual([['memory', 'Память', 'first']]);
  expect(results[0]?.lines).toContain('Запомнил 100 %');
  expect(results[0]?.details).toEqual(expect.arrayContaining(['Рядов без единой ошибки: 36 из 36', 'Цифры: 100 %', 'Клетки: 100 %', 'Карточка 3×3: 100 %', 'Буквы: 100 %']));
  // «Готово» on the last result of a free exercise returns to «Упражнения» (§7.9).
  expect(screens).not.toContain('done');
  await screenIs(page, 'exercises');
  // Every part reproduced exactly: the stored parts, from the export (a part has no card of its own).
  const bundle = JSON.parse(await exportedFile(page)) as { blocks: Pick<BlockRow, 'module' | 'score' | 'summaryJson'>[] };
  const parts = bundle.blocks.filter((b) => b.module === 'memory');
  expect(parts.map((b) => (JSON.parse(b.summaryJson) as { mode?: unknown }).mode)).toEqual(['digits', 'positions', 'card3x3', 'letters']);
  expect(parts.map((b) => b.score)).toEqual([1, 1, 1, 1]);
});

test('free «Красно-чёрная таблица»: three tasks on one table, a rule before each, no rest between them', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'gorbov');
  const tasks: string[] = [];
  const tables: string[] = [];
  const parts: (string | null)[] = [];
  const results: ResultSeen[] = [];
  const screens = await playSession(page, {
    onScreen: async (kind) => {
      await checkResults(page, results)(kind);
      if (kind === 'instruction') {
        const instruction = page.locator('[data-screen="instruction"]');
        await expect(instruction).toHaveAttribute('data-exercise', 'gorbov');
        await expect(instruction.locator('h2')).toContainText('3 части');
        const part = instruction.locator('.instruction-part');
        parts.push((await part.count()) > 0 ? await part.innerText() : null);
      }
      if (kind === 'table') {
        const grid = page.locator('.table-grid');
        tasks.push((await grid.getAttribute('data-task')) ?? '');
        // The cells in screen order: one table for the three tasks (F10).
        const cells = await grid.locator('.table-cell').evaluateAll((els) => els.map((el) => `${el.getAttribute('data-value') ?? ''}${el.getAttribute('data-color') ?? ''}`));
        tables.push(cells.join(' '));
      }
    },
  });
  expect(tasks).toEqual(['black_up', 'red_down', 'alternate']);
  expect(new Set(tables).size).toBe(1);
  expect(parts).toEqual([null, 'Часть 2 из 3', 'Часть 3 из 3']);
  expect(screens.filter((s) => s === 'instruction')).toHaveLength(3);
  expect(screens).not.toContain('rest');
  // Then one result of the three tasks: the time of the task with alternation (§7.2), the two others in «Подробнее».
  expect(results.map((r) => [r.exercise, r.title])).toEqual([['gorbov', 'Красно-чёрная таблица']]);
  expect(results[0]?.lines).toContainEqual(expect.stringMatching(/^Чередование цветов: \d+,\d с$/));
  expect(results[0]?.details).toEqual(expect.arrayContaining([expect.stringMatching(/^Чёрные по порядку: /), expect.stringMatching(/^Красные в обратном порядке: /)]));
  // No word about a fourth table: the per-block summary that promised one is gone (U-R14).
  expect([...(results[0]?.lines ?? []), ...(results[0]?.details ?? [])].join(' ')).not.toMatch(/таблиц[аеуы]? (будет|следующ)|Перемешивание|Лимит времени/);
  await screenIs(page, 'exercises');
});

test('number series: a skipped item counts as wrong', async ({ page }) => {
  // A set of «Числовые ряды» from «Упражнения» (§8.10): under the e2e scale 3 tasks. Space skips the first («Пропущено»,
  // the feedback with the right answer); the bot answers the other two.
  await openApp(page, E2E_URL);
  await startExercise(page, 'numseries');
  await playSession(page, { stopAt: 'taskset' });
  const set = page.locator('[data-screen="taskset"]');
  await expect(set.locator('h2')).toHaveText('Числовые ряды · задание 1 из 3');
  await pressUntil(page, ' ', async () => (await set.getAttribute('data-phase')) === 'feedback');
  await expect(set.locator('.fb-live')).toHaveText('Пропущено');
  await expect(set.locator('.ans .ask')).toHaveText(['Твой ответ', 'Верный ответ']);
  await primary(page);
  await expect(set.locator('h2')).toHaveText('Числовые ряды · задание 2 из 3');
  await playSession(page, { stopAt: 'result' });
  const result = await readResult(page);
  expect(result).toMatchObject({ exercise: 'numseries', title: 'Числовые ряды' });
  expect(result.lines).toContain('Верно 2 из 3');
  expect(result.details).toEqual(expect.arrayContaining(['Верно: 2 из 3', 'Пропустил: 1', 'Не успел: 0']));
  // A free set is one segment: «Готово» on its result ends the session and returns to «Упражнения» (§7.9).
  await expect(page.locator('[data-screen="result"] [data-action="primary"]')).toHaveAccessibleName('Готово (Enter)');
  await playSession(page);
  await screenIs(page, 'exercises');
});

test('settings layout pult changes key hints to arrows', async ({ page }) => {
  await openApp(page, E2E_URL);
  await goTo(page, 'settings');
  await page.getByRole('group', { name: 'Кнопки' }).getByRole('button', { name: 'Стрелки и цифры' }).click();
  await expect(page.getByRole('button', { name: 'Стрелки и цифры' })).toHaveAttribute('aria-pressed', 'true');
  await goTo(page, 'home');
  await startTraining(page);
  await playSession(page, { stopAt: 'instruction' });
  await expect(page.locator('[data-screen="instruction"]').getByRole('list', { name: 'Клавиши' })).toHaveText('↓');
  await expect(page.locator('[data-screen="instruction"]')).not.toContainText('Пробел');
  // The bot presses the block's expected key: ArrowDown. The warm-up has no result: the first one is «Реакция с
  // выбором», and it names the warm-up's hits (§7.6).
  const results: ResultSeen[] = [];
  await playSession(page, { stopAt: 'result', onScreen: checkResults(page, results) });
  const result = await readResult(page);
  expect(result.exercise).toBe('szmr');
  expect(result.details).toContainEqual(expect.stringMatching(/^Разминка сегодня: \d+ мс$/));
  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'home');
});

test('on a remote-control day the bot presses the arrows', async ({ page }) => {
  await openApp(page, E2E_URL);
  // A training yesterday with a block of the card «Реакция и внимание»: today is the second training day, the remote
  // control's for a keyboard user (F9, T-R64, §6.6).
  await restoreBundle(page, await historyBundle(page, { sessions: [{ daysAgo: 1, blocks: [{}] }] }));
  // Home names no keys of the day (§8.2): the rule of the exercise does.
  await expect(page.getByText(/раскладка/)).toHaveCount(0);
  await startExercise(page, 'pzmr');
  await playSession(page, { stopAt: 'instruction' });
  const instruction = page.locator('[data-screen="instruction"]');
  // The first rule of a reaction exercise on the keys of the day has the badge (§8.4).
  await expect(instruction.getByRole('list', { name: 'Значки' })).toHaveText('Сегодня кнопки: стрелки и цифры');
  await expect(instruction.getByRole('list', { name: 'Клавиши' })).toHaveText('↓');
  // The bot presses the block's expected key: ArrowDown; every press right on the result.
  const results: ResultSeen[] = [];
  await playSession(page, { stopAt: 'result', onScreen: checkResults(page, results) });
  expect(results.map((r) => r.exercise)).toEqual(['pzmr']);
  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'exercises');
});

test('focus loss mid-block shows repeat message', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startTraining(page);
  await playSession(page, { stopAt: 'reaction' });
  await waitForStimuli(page, 1);
  await cancelPendingPresses(page);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('[data-screen="notice"]')).toHaveAttribute('data-reason', 'focus');
  await expect(page.getByRole('heading', { name: 'Блок прерван' })).toBeVisible();
  await expect(page.getByText('Окно потеряло фокус. Блок будет повторён.')).toBeVisible();
  await primary(page);
  // A fresh block is played to the end: the warm-up's one part, then the rule of the next exercise (no result for it).
  const screens = await playSession(page, { stopAt: 'instruction' });
  expect(screens).not.toContain('result');
  await expect(page.locator('[data-screen="instruction"]')).toHaveAttribute('data-exercise', 'szmr');
});

test('escape pauses and the pause menu resumes or ends the session', async ({ page }) => {
  // Scale 0.3: the warm-up block has 5 signals, so one signal shown is still 20 % (free) and two are 40 % (counted).
  await openApp(page, '/?e2e=1&scale=0.3');
  await startTraining(page);
  await playSession(page, { stopAt: 'instruction' });
  await pauseWithEscape(page);
  await expect(page.getByText('Сохранённые результаты не пропадут.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeVisible();
  await primary(page);
  await screenIs(page, 'instruction');

  // Escape before the first signal: the block starts again for free (F11).
  await primary(page);
  await reactionListening(page);
  await pauseWithEscape(page);
  expect(await page.evaluate(() => window.__bot?.stimuli.length)).toBe(0);
  await expect(page.getByText('Блок прерван в начале — не засчитан.')).toBeVisible();
  await expect(page.getByText('Сохранённые результаты не пропадут.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить блок заново' })).toBeVisible();
  await primary(page);

  // Escape after two of the five signals: the block counts as 0; a warm-up keeps its level. At this scale the warm-up is
  // one part (2 minutes × 0.3 = 36 s, §6.4): the part counted as 0 takes its number, the warm-up has no result, and the
  // next exercise follows; its two parts have the rest between them, then its result.
  await waitForStimuli(page, 2);
  await cancelPendingPresses(page);
  await pauseWithEscape(page);
  await expect(page.getByText(/^Блок прерван на \d+\s% — засчитан как 0, уровень не меняется\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeVisible();
  await primary(page);
  const results: ResultSeen[] = [];
  const screens = await playSession(page, { stopAt: 'result', onScreen: checkResults(page, results) });
  expect(results.map((r) => r.exercise)).toEqual(['szmr']);
  expect(screens).toContain('rest');

  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'home');
  // Left on the way, the card is started: «Продолжить», without the warm-up it played (Review Focus 4). Card 1, still
  // to do, is the expanded one: card 2 is its one line.
  await expect(dayCard(page, 'reaction')).toHaveAttribute('data-state', 'started');
  await expect(dayCard(page, 'reaction').locator('[data-action]')).toHaveText(/^Продолжить/);
  await expect(dayCard(page, 'reaction').locator('.part p')).toHaveText(/^\S/);
  await expect(dayCard(page, 'reaction').locator('.part p')).not.toHaveText(/Разминка/);

  // «Продолжить» plays the rest of the card; its end names the whole day, the warm-up and «Реакция с выбором» before the
  // break included (§7.9, U-R41). The warm-up counted as 0 has no hit to rate: «Без оценки».
  await startCard(page);
  await playSession(page, { timeoutMs: 240_000 });
  await screenIs(page, 'done');
  const rows = page.locator('[data-screen="done"]').getByRole('list', { name: 'Результаты' }).getByRole('listitem');
  await expect(rows.first()).toHaveText(/^Разминка Без оценки$/);
  await expect(rows.nth(1)).toHaveText(/^Реакция с выбором /);
  expect(await rows.count()).toBeGreaterThan(2);
  await primary(page);
  await screenIs(page, 'home');
  await expect(dayCard(page, 'reaction')).toHaveAttribute('data-state', 'done');
});

test('in a diagnostic the second Esc is ignored and the results say «да»', async ({ page }) => {
  // A whole diagnostic of ten segments.
  test.setTimeout(360_000);
  await openApp(page, E2E_URL);
  await startDiagnostic(page);
  // The first ПЗМР block: Escape after a signal restarts the task, once, with the notice (F11).
  await playSession(page, { stopAt: 'reaction' });
  await waitForStimuli(page, 1);
  await cancelPendingPresses(page);
  // One press: the running block's own listener takes it; a second one would open «Пауза» over the notice.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-screen="notice"]')).toHaveAttribute('data-reason', 'restart');
  await expect(page.getByRole('heading', { name: 'Повтор блока' })).toBeVisible();
  await expect(page.getByText('Блок перезапущен. В диагностике это можно сделать один раз за задание.')).toBeVisible();
  await primary(page);
  // The second Escape in the same task: the block goes on, and the hint says why.
  await reactionListening(page);
  await escapeUntil(page, page.getByText('Перезапуск уже использован — доведи задание до конца.'));
  await expect(page.locator('[data-screen="pause"]')).toHaveCount(0);
  // The task is played to its end; the next one is «Реакция с выбором».
  const rules: string[] = [];
  await playSession(page, { onScreen: collectRules(page, rules), timeoutMs: 300_000 });
  expect(rules[0]).toBe('szmr');
  const rows = page.getByRole('table', { name: 'Результаты диагностики' }).locator('tbody tr');
  await expect(rows).toHaveCount(12);
  await expect(page.getByRole('columnheader', { name: 'Перезапуск' })).toBeVisible();
  const restarts = await Promise.all((await rows.all()).map((row) => row.locator('td').last().innerText()));
  expect(restarts).toEqual(['да', ...Array<string>(11).fill('—')]);
});

test('progress shows charts after a diagnostic', async ({ page }) => {
  await openApp(page, E2E_URL);
  await goTo(page, 'results');
  await openProgress(page);
  await expect(page.getByText('Сессий пока нет')).toBeVisible();
  await goTo(page, 'home');

  await runDiagnostic(page);
  await primary(page);
  await goTo(page, 'results');
  // The check is a row of «Проверки»; it opens «Подробнее», where the old «Прогресс» shows it (U-R38).
  const checks = page.locator('[data-screen="results"] [data-check]');
  await expect(checks).toHaveCount(1);
  await expect(checks).toHaveText(/^Проверка 1 · \d+ [а-я]+$/u);
  await checks.click();
  await openProgress(page);
  const diagnostics = page.getByRole('region', { name: 'Контрольные диагностики' });
  await expect(diagnostics.locator('.chart-card').first()).toBeVisible();
  const cards = await diagnostics.locator('.chart-card').all();
  expect(cards.length).toBeGreaterThan(0);
  // Every chart has the diagnostic's point(s): no indicator is missing.
  for (const card of cards) {
    await expect(card.locator('.chart-empty')).toHaveCount(0);
    expect(await card.locator('.chart-point').count()).toBeGreaterThan(0);
  }
  await expect(page.getByRole('table', { name: 'История сессий' }).locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('.readiness')).toBeVisible();
  // A diagnostic trains nothing: every module of «Оценка по модулям» is still untrained.
  const assessment = page.getByRole('table', { name: 'Оценка по модулям' });
  await expect(assessment.locator('tbody tr')).toHaveCount(11);
  await expect(assessment.getByText('ещё не тренировался')).toHaveCount(11);
  // The right-aligned column keeps each cell on one line, text ones too.
  for (const cell of await assessment.locator('tbody td.num').all()) {
    expect(await lineCount(cell), await cell.innerText()).toBe(1);
  }
  // …and the table fits its section at 1280×800 (A-R24).
  await expectFitsWidth(page.getByRole('region', { name: 'Оценка по модулям' }), '«Оценка по модулям»');
});

// ---------- the sets of «Счёт и логика» from «Упражнения» (task I2b2) ----------

test.describe('a set of «Счёт и логика» from «Упражнения»', () => {
  /** Every screen of the session the bot passes is in the notebook, and none is the computer check (§8.9, §9.1). */
  function inTheNotebook(page: Page, screens: Screen[]): (kind: Screen) => Promise<void> {
    return async (kind) => {
      screens.push(kind);
      await expect(page.locator('html'), kind).toHaveAttribute('data-world', 'paper');
    };
  }

  test('«Устный счёт»: the rule, the set, one result on the result page; «Готово» returns to «Упражнения»', async ({ page }) => {
    await openApp(page, E2E_URL);
    await startExercise(page, 'mental');
    const screens: Screen[] = [];
    const watch = inTheNotebook(page, screens);
    const seen = await playSession(page, {
      stopAt: 'result',
      onScreen: async (kind) => {
        await watch(kind);
        if (kind === 'instruction') {
          await expect(page.locator('[data-screen="instruction"]')).toHaveAttribute('data-exercise', 'mental');
          await expect(page.locator('[data-screen="instruction"] h2')).toHaveText('Устный счёт · 3 задания');
        }
      },
    });
    expect(screens).toEqual(['instruction', 'taskset', 'result']);
    // Nothing between the click and the rule: no computer check before a set.
    expect(seen).not.toContain('checking');
    expect(seen).not.toContain('warn');
    const card = page.locator('.session [data-screen="result"]');
    await expect(card).toHaveClass(/\bpage\b/);
    const result = await readResult(page);
    expect(result).toMatchObject({ exercise: 'mental', title: 'Устный счёт', verdict: 'first' });
    expect(result.lines).toEqual(expect.arrayContaining(['Первый результат', 'Верно 3 из 3', 'Все ответы верные.']));
    expect(result.details).toContain('Верно: 3 из 3');
    await playSession(page);
    await screenIs(page, 'exercises');
    // The card says it was done today.
    await expect(page.locator('[data-exercise="mental"]')).toContainText('сегодня');
  });

  test('«Слова» on the small banks: options by their keys, a result card', async ({ page }) => {
    await openApp(page, E2E_URL);
    await startExercise(page, 'words');
    await playSession(page, { stopAt: 'taskset' });
    const kinds = await playTaskSet(page);
    expect(kinds).toHaveLength(3);
    expect(kinds.every((k) => k === 'choice')).toBe(true);
    await playSession(page, { stopAt: 'result' });
    const result = await readResult(page);
    expect(result).toMatchObject({ exercise: 'words', title: 'Слова' });
    expect(result.lines).toContain('Верно 3 из 3');
    await playSession(page);
    await screenIs(page, 'exercises');
  });

  test('«Счёт на бумаге» with mistakes: the feedback shows the written work, the result counts them', async ({ page }) => {
    await openApp(page, E2E_URL);
    await startExercise(page, 'written');
    await playSession(page, { stopAt: 'taskset' });
    // Three kinds in a set of three (§4.4); only mixed numbers have no written work, so one of the first two shows it.
    const columns: number[] = [];
    await playTaskSet(page, {
      wrongAt: [1, 2],
      onFeedback: async (place) => {
        const set = page.locator('[data-screen="taskset"]');
        await expect(set.locator('.fb-live')).toHaveText('Неверно');
        await expect(set.locator('.ans .ask')).toHaveText(['Твой ответ', 'Верный ответ']);
        if ((await page.getByRole('img', { name: /^Запись в столбик: / }).count()) > 0) columns.push(place);
      },
    });
    expect(columns.length).toBeGreaterThan(0);
    await playSession(page, { stopAt: 'result' });
    const result = await readResult(page);
    expect(result.lines).toContain('Верно 1 из 3');
    await playSession(page);
    await screenIs(page, 'exercises');
  });
});

// ---------- the mistakes of a set and «Задание с ошибкой?» (task I4a; spec §8.8, §3.9) ----------

test('a set with mistakes: «Ошибки (2)» opens them, the link flags a task from the keyboard, Esc comes back to the same result; «Настройки» counts the flag', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'words');
  await playSession(page, { stopAt: 'taskset' });
  // Task 1 answered wrong, task 3 skipped.
  await playTaskSet(page, { wrongAt: [1], skipAt: [3] });
  await playSession(page, { stopAt: 'result' });
  const card = page.locator('.session [data-screen="result"]');
  const open = card.locator('[data-action="secondary"]');
  await expect(open).toHaveText('Ошибки (2)');
  // The result with its second button and «Подробнее» folded fits 1280 × 720 (§8.8).
  await page.setViewportSize({ width: 1280, height: 720 });
  await expectFitsViewport(page, 'the result of a set with «Ошибки (2)»');
  await page.setViewportSize({ width: 1280, height: 800 });

  await open.click();
  const mistakes = page.locator('.session [data-screen="mistakes"]');
  await expect(mistakes.locator('h1')).toHaveText('Ошибки (2)');
  await expect(mistakes.locator('.who')).toHaveText('Слова');
  await expect(mistakes.locator('.err-n')).toHaveText(['Задание 1', 'Задание 3']);
  await expect(mistakes.locator('.err').nth(1).locator('.given')).toHaveText('—');
  await expect(mistakes.locator('.err-ans').first()).toContainText('Твой ответ:');
  await expect(mistakes.locator('.err-ans').first()).toContainText('Верный ответ:');

  // Tab reaches the first link; its Enter flags the task and the screen stays (U-R41).
  await expect(mistakes.locator('h1')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(mistakes.locator('.err').first().getByRole('button', { name: 'Задание с ошибкой?' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(mistakes.locator('.err').first().locator('.flag')).toHaveText('Отмечено. Это задание больше не появится.');
  await screenIs(page, 'mistakes');

  // Esc goes back to the same result, never to the pause.
  await pressUntil(page, 'Escape', () => card.isVisible());
  await expect(page.locator('[data-screen="pause"]')).toHaveCount(0);
  await expect(open).toHaveText('Ошибки (2)');
  // Opened again, the flag is still there; «Назад» comes back too.
  await open.click();
  await expect(mistakes.locator('.err').first().locator('.flag')).toHaveText('Отмечено. Это задание больше не появится.');
  await mistakes.locator('[data-action="primary"]').click();
  await expect(card).toBeVisible();

  await playSession(page);
  await screenIs(page, 'exercises');
  await goTo(page, 'settings');
  await page.locator('[data-screen="settings"] details > summary').click();
  await expect(page.getByText('Отмеченные задания: 1')).toBeVisible();
});

// ---------- «Как на тесте» (task I5b; spec §5.3, §5.5, §5.7, §8.2, §8.8, §8.9, §7.11) ----------

/** Card 1 finished with sets on the last two days: «Как на тесте» is due today (§5.7); Home shows it. */
async function mockDay(page: Page): Promise<void> {
  await restoreBundle(page, await historyBundle(page, { sessions: [{ daysAgo: 2, kind: 'logic' }, { daysAgo: 1, kind: 'logic' }] }));
  await expect(dayCard(page, 'logic').locator('h2')).toHaveText('Как на тесте');
}

/** Presses `key` until the screen `id` is up: a screen listens from the task after it is drawn (useKeyDown). */
async function pressUntilScreen(page: Page, key: string, id: string): Promise<void> {
  const target = page.locator(`[data-screen="${id}"]`);
  await pressUntil(page, key, () => target.isVisible());
}

test('«Как на тесте» on its day with the keys only: the card, the start screen, twelve tasks — a skipped one comes back —, the result, the mistakes, «Сегодня»', async ({ page }) => {
  await openApp(page, E2E_URL);
  await mockDay(page);
  const logic = dayCard(page, 'logic');
  await expect(logic).toHaveAttribute('data-state', 'todo');
  await expect(logic.locator('.part-head span')).toHaveText('около 20\u00a0минут');
  await expect(logic.locator('li')).toHaveText(['50 заданий за 15 минут, как на настоящем тесте.', 'Потом — разбор ошибок.']);
  await expect(logic.locator('[data-postpone]')).toHaveText('Не сегодня — обычная тренировка');

  // Enter on «Сегодня» opens the start screen of the test: no computer check, the paper world (§8.9).
  await pressUntilScreen(page, 'Enter', 'intro');
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');
  const intro = page.locator('.session [data-screen="intro"]');
  await expect(intro.locator('li')).toHaveText([
    '12 заданий · 1 минута · без подсказок по ходу.',
    'Приготовь бумагу и ручку. Калькулятор не нужен.',
    'Отвечай в любом порядке: Пробел пропускает задание, к нему можно вернуться.',
    'Баллы дают только за верные ответы, за ошибки не снимают.',
  ]);
  await pressUntilScreen(page, 'Enter', 'mock');
  const test = page.locator('.session [data-screen="mock"]');
  await expect(test.locator('.strip-cell')).toHaveCount(12);
  await expect(test).toHaveAttribute('data-item', '1');
  await expect(test.locator('.mock-time')).toHaveText(/^Осталось 0[01]:\d\d$/u);
  // The clock runs from the first task on.
  await expect.poll(() => test.getAttribute('data-left-ms').then(Number)).toBeLessThan(59_500);
  // Space skips task 1: it gets its dot and the next task comes.
  await pressUntil(page, ' ', () => test.getAttribute('data-item').then((i) => i === '2'));
  await expect(test.locator('.strip-cell').first()).toHaveAttribute('data-state', 'skipped');
  // The rest by Enter, task 5 wrong; Enter brings task 1 back round; the last answer asks «Закончить?», its Enter ends it.
  const kinds = await playMock(page, { wrongAt: [5], finish: 'keys' });
  expect(kinds).toHaveLength(12);
  expect(new Set(kinds)).toEqual(new Set(['number', 'choice', 'pick2']));

  // The result (§5.5): the score without a past one, the level, the scale, the lines, two or three tips, the figures.
  const result = page.locator('.session [data-screen="mock-result"]');
  await expect(result.locator('.keyline')).toHaveText('11 из 12');
  await expect(result.locator('.verdict')).toHaveText('Высокий');
  await expect(result.getByRole('img', { name: 'Уровень: высокий, 11 баллов. Цель — 25 и больше.' })).toBeVisible();
  expect(await result.locator('.dash li').count()).toBeGreaterThanOrEqual(2);
  expect(await result.locator('.dash li').count()).toBeLessThanOrEqual(3);
  await expect(result.locator('.figures')).toHaveText('В настоящем тесте есть 4 задания с фигурами. Здесь вместо них 2 задания на внимание и 2 ряда.');
  await expect(result.locator('.btn-row .dim')).toHaveText('1 неверный');
  await expect(result.locator('[data-action="primary"]')).toHaveText(/^Разобрать ошибки/u);
  await expect(page.locator('html')).toHaveAttribute('data-world', 'paper');

  // «Разобрать ошибки» (Enter): task 5, its main button «На главную»; Esc goes back to the result, Enter home.
  await pressUntilScreen(page, 'Enter', 'mistakes');
  const mistakes = page.locator('.session [data-screen="mistakes"]');
  await expect(mistakes.locator('.err-n')).toHaveText(['Задание 5']);
  await expect(mistakes.locator('[data-action="primary"]')).toHaveText(/^На главную/u);
  await pressUntilScreen(page, 'Escape', 'mock-result');
  await pressUntilScreen(page, 'Enter', 'mistakes');
  await pressUntilScreen(page, 'Enter', 'home');

  // The card is done with the line of the score; section 1 of «Результаты» has the test; the sets are untouched.
  await expect(logic).toHaveAttribute('data-state', 'done');
  await expect(logic.locator('.done')).toHaveText('Сделано · 11 из 12 · уровень высокий');
  await goTo(page, 'results');
  const section = page.getByRole('region', { name: 'Как на тесте' });
  await expect(section.locator('.mock-last')).toHaveText('Последний раз: 11 из 12 — уровень высокий (сегодня)');
  await expect(section.getByRole('img', { name: 'Баллы 1 теста: 11. Цель — 25 и больше.' })).toBeVisible();
  const sets = page.getByRole('region', { name: 'Счёт и логика' });
  for (const r of await sets.locator('button[data-exercise]').all()) expect((await r.locator('span').allInnerTexts()).slice(1).map((t) => t.trim())).toEqual(['ещё не тренировал', '']);

  // Again from «Упражнения»: the next test compares with this one; without a mistake «На главную» goes to «Сегодня».
  await goTo(page, 'exercises');
  await page.locator('[data-exercise="mock"]').click();
  await playSession(page, { stopAt: 'mock-result' });
  await expect(result.locator('.keyline')).toHaveText('12 из 12 · в прошлый раз 11');
  await expect(result.locator('[data-action="primary"]')).toHaveText(/^На главную/u);
  await primary(page);
  await screenIs(page, 'home');
});

test('«Прервать»: Esc asks, «Прервать» leaves and nothing is stored, the card stays to do; «Не сегодня» gives the usual sets', async ({ page }) => {
  await openApp(page, E2E_URL);
  await mockDay(page);
  await pressUntilScreen(page, 'Enter', 'intro');
  await pressUntilScreen(page, 'Enter', 'mock');
  const test = page.locator('.session [data-screen="mock"]');
  const ask = test.getByRole('alertdialog');
  await pressUntil(page, 'Escape', () => ask.isVisible());
  await expect(ask).toContainText('Прервать? Результат не сохранится. Время идёт.');
  await expect(page.locator('[data-screen="pause"]')).toHaveCount(0);
  await expect(ask.locator('[data-action="primary"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(ask.locator('[data-action="secondary"]')).toHaveText('Прервать');
  await page.keyboard.press('Enter');
  await screenIs(page, 'home');
  const logic = dayCard(page, 'logic');
  await expect(logic).toHaveAttribute('data-state', 'todo');
  await expect(logic.locator('h2')).toHaveText('Как на тесте');
  await goTo(page, 'results');
  await expect(page.getByRole('region', { name: 'Как на тесте' })).toContainText('Первый тест — на третий день тренировок.');
  await goTo(page, 'home');
  // «Не сегодня — обычная тренировка»: today the sets.
  await logic.locator('[data-postpone]').click();
  await expect(logic.locator('h2')).toHaveText('Счёт и логика');
  await expect(logic.locator('[data-postpone]')).toHaveCount(0);
});
