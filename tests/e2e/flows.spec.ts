import type { Page } from '@playwright/test';
import type { BlockRow } from '../../src/data/rows';
import type { ModuleId } from '../../src/engine/types';
import { cancelPendingPresses, exportedFile, historyBundle, openApp, pageDate, playSeries, playSession, restoreBundle, type Screen } from './bot';
import {
  action,
  E2E_URL,
  escapeUntil,
  expect,
  expectFitsWidth,
  goTo,
  lineCount,
  pauseWithEscape,
  primary,
  screenIs,
  shot,
  startDiagnostic,
  startExercise,
  test,
} from './fixtures';

// Whole sessions at scale 0.02 still take tens of seconds each.
test.describe.configure({ timeout: 240_000 });

/** Every block summary the bot reaches says 100 %: the bot plays perfectly, so anything less is a bug. */
function checkSummaries(page: Page, titles: string[]): (kind: Screen) => Promise<void> {
  return async (kind) => {
    if (kind !== 'summary') return;
    const summary = page.locator('[data-screen="summary"]');
    titles.push(await summary.locator('h2').innerText());
    await expect(summary.getByText(/^Успешно: \d+ %$/)).toHaveText('Успешно: 100 %');
  };
}

/**
 * A whole diagnostic: the six 0.1.0 segments, then Помехоустойчивость, Струп, Переключение правил and the span protocol.
 * Its number series is a form v2 (F12): under the e2e scale items 1–3, arith, a letter series and a digit sum, so the bot
 * answers a letter item in every run (T-R68).
 */
async function runDiagnostic(page: Page): Promise<void> {
  await startDiagnostic(page);
  const titles: string[] = [];
  await playSession(page, { onScreen: checkSummaries(page, titles), stopAt: 'series', timeoutMs: 300_000 });
  expect(await playSeries(page)).toEqual(['number', 'letter', 'number']);
  await playSession(page, { onScreen: checkSummaries(page, titles), timeoutMs: 300_000 });
  await screenIs(page, 'done');
  await expect(page.getByRole('heading', { name: 'Сессия завершена' })).toBeVisible();
  const results = page.getByRole('table', { name: 'Результаты диагностики' });
  await expect(results.locator('tbody tr')).toHaveCount(12);
  // Every indicator has a value: the diagnostic covered all ten modules, each condition with enough RTs.
  await expect(results).not.toContainText('нет данных');
  await expect(page.getByText(/^Индекс: \d+/)).toBeVisible();
  expect(titles.length).toBeGreaterThanOrEqual(10);
  for (const module of ['Помехоустойчивость', 'Струп', 'Переключение правил', 'Память']) {
    expect(titles, `a ${module} block was played`).toContain(module);
  }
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

test('full training session at scale 0.02 reaches done and wellbeing', async ({ page }) => {
  await openApp(page, E2E_URL);
  await expect(page.getByText('Серия: 0 дн.')).toBeVisible();
  await primary(page);
  const titles: string[] = [];
  const screens = await playSession(page, { onScreen: checkSummaries(page, titles) });
  expect(screens).toContain('wellbeing');
  expect(screens.indexOf('wellbeing')).toBeLessThan(screens.lastIndexOf('done'));
  // Number series left the card «Реакция и внимание» (§6.3): a training has no series screen.
  expect(screens).not.toContain('series');
  await screenIs(page, 'done');
  await expect(page.getByRole('heading', { name: 'Сессия завершена' })).toBeVisible();
  // The first day's plan («База», no history): the ПЗМР warm-up, СЗМР and Go/No-Go, Память as the short one; no finisher.
  const lines = page.getByRole('list', { name: 'Итог по модулям' }).getByRole('listitem');
  await expect(lines).toHaveCount(4);
  await expect(lines.first()).toContainText('ПЗМР: блоков');
  for (const module of ['ПЗМР', 'Сложная реакция (СЗМР)', 'Go/No-Go', 'Память']) {
    expect(titles.some((t) => t.includes(module)), `a ${module} block was played`).toBe(true);
  }
  expect(titles.some((t) => t.includes('Числовые ряды')), 'no number-series block').toBe(false);
  await primary(page);
  await screenIs(page, 'home');
  await expect(page.getByText('Серия: 1 дн.')).toBeVisible();
});

test('a test date in 20 days shows the overload phase on Home', async ({ page }) => {
  await openApp(page, E2E_URL);
  await expect(page.getByText('Фаза: база')).toBeVisible();
  await expect(page.getByText('День 1 из 14: калибровка уровней и стартовая диагностика.')).toBeVisible();

  await goTo(page, 'settings');
  await page.getByLabel('Дата теста').fill(await pageDate(page, 20));
  await goTo(page, 'home');
  await expect(page.getByText('Фаза: перегрузка')).toBeVisible();
  await expect(page.getByText('До теста 20 дн.: модули реакции по 6 мин.')).toBeVisible();
  // The reason counts the days, so there is no second countdown under the plan.
  await expect(page.getByText(/До теста/)).toHaveCount(1);
  // No module has 3 blocks yet, so there is no finisher; the main exercises are 6 minutes long, the short one 3 (§6.3).
  await expect(page.getByRole('list', { name: 'План на сегодня' }).getByRole('listitem')).toHaveText([
    'ПЗМР — 2 мин',
    'Сложная реакция (СЗМР) — 6 мин',
    'Go/No-Go — 6 мин',
    'Память — 3 мин',
  ]);

  // Clearing the date brings the first days' phase back at once.
  await goTo(page, 'settings');
  await page.getByRole('button', { name: 'Очистить' }).click();
  await goTo(page, 'home');
  await expect(page.getByText('Фаза: база')).toBeVisible();
  await expect(page.getByText(/До теста/)).toHaveCount(0);
});

test('on day 21 the session starts with a test-format run that shows the personal best', async ({ page }) => {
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
  const plan = page.getByRole('list', { name: 'План на сегодня' }).getByRole('listitem');
  await expect(plan.first()).toHaveText('Прогон в формате теста: ПЗМР, 50 сигналов (около 2 мин)');
  await primary(page);
  // The session opens with the run: its instruction (the long series is a badge, §8.4), then its block and its summary.
  await playSession(page, { stopAt: 'instruction' });
  const instruction = page.locator('[data-screen="instruction"]');
  await expect(instruction).toHaveAttribute('data-exercise', 'pzmr');
  await expect(instruction.getByRole('list', { name: 'Значки' })).toContainText(/^Длинная серия: \d+ сигнал(а|ов)? подряд, как на отборе\. Первые 5 — пробные\.$/);
  const titles: string[] = [];
  await playSession(page, { stopAt: 'summary', onScreen: checkSummaries(page, titles) });
  const summary = page.locator('[data-screen="summary"]');
  await expect(summary.locator('h2')).toHaveText('Прогон в формате теста · ПЗМР');
  const lines = summary.getByRole('list', { name: 'Показатели' }).getByRole('listitem');
  // A unit follows its number after a no-break space (A-R22): \s matches it.
  // At scale 0.02 all scored trials can drop their onset frames: then there is no clean hit and the mean is a dash.
  await expect(lines.first()).toHaveText(/^Среднее (\d+\sмс|—) \(лучшее 250\) · SD /);
  await expect(summary.getByText('Прогон в формате теста: на сохранённый уровень не влияет')).toBeVisible();
  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'home');
});

test('diagnostic run writes results and home shows readiness', async ({ page }) => {
  // Two whole diagnostics of ten segments each.
  test.setTimeout(480_000);
  await openApp(page, E2E_URL);
  await expect(page.getByText('Пройди диагностику, чтобы увидеть индекс')).toBeVisible();
  // First diagnostic = the baseline; the second is scored against it.
  await runDiagnostic(page);
  await expect(page.getByText('Первая диагностика — сравнивать пока не с чем')).toBeVisible();
  await primary(page);
  await screenIs(page, 'home');
  await runDiagnostic(page);
  // The second one is compared with the first.
  await expect(page.getByRole('columnheader', { name: /^Прошлая \(№1, \d\d\.\d\d\.\d{4}\)$/ })).toBeVisible();
  // Columns: Показатель, Результат, Прошлая, Изменение, Ориентир, Перезапуск. Both diagnostics have every value, so
  // every row has a change (Δ = 0 in the shown rounding reads «без изменений», A-R3).
  const rows = page.getByRole('table', { name: 'Результаты диагностики' }).locator('tbody tr');
  await expect(rows).toHaveCount(12);
  for (const row of await rows.all()) {
    const change = row.locator('td').nth(3);
    // A unit follows its number after a no-break space (A-R22): \s matches it.
    await expect(change).toHaveText(/^(без изменений|[+−][\d,]+(\s(мс|с|%))?, (лучше|хуже))$/);
    // A change reads at a glance: never broken over two lines.
    expect(await lineCount(change), await change.innerText()).toBe(1);
  }
  await expect(page.getByText(/^Индекс: \d+ \(прошлый — \d+\)$/)).toBeVisible();
  // At 1280×800 the six columns fit the screen: neither the results nor the session scroll sideways (A-R24), and
  // no header or cell wraps past two lines (in a 760 px column the labels, «Прошлая (№…)» and the norms take three).
  // Nobody pressed Escape: «Перезапуск» is «—» in every row (F11).
  for (const row of await rows.all()) await expect(row.locator('td').last()).toHaveText('—');
  await expectFitsWidth(page.locator('[data-screen="done"]'), '«Сессия завершена»');
  await expectFitsWidth(page.locator('.session'), '.session');
  for (const cell of await page.getByRole('table', { name: 'Результаты диагностики' }).locator('th, td').all()) {
    expect(await lineCount(cell), await cell.innerText()).toBeLessThanOrEqual(2);
  }
  // The table from its header row: «На главную» has the focus, which scrolls the screen to the bottom.
  await page.getByRole('table', { name: 'Результаты диагностики' }).evaluate((el) => { el.scrollIntoView({ block: 'start' }); });
  await shot(page, 'done-diagnostic-compare');
  await primary(page);
  await screenIs(page, 'home');

  const readiness = page.locator('.readiness');
  await expect(readiness).toBeVisible();
  for (const ability of ['Реакция', 'Внимание', 'Переключение', 'Память', 'Логика']) {
    const value = readiness.locator('div').filter({ has: page.getByText(ability, { exact: true }) }).locator('dd');
    await expect(value, ability).toHaveText(/^\d+$/);
  }
  await expect(page.getByText(/^Общий индекс: \d+$/)).toBeVisible();
  await expect(page.getByText('Пора пройти контрольную диагностику')).toHaveCount(0);
});

test('free training of rdo shows the assessment and compares with the previous session', async ({ page }) => {
  // Two whole free sessions of РДО.
  test.setTimeout(360_000);
  await openApp(page, E2E_URL);
  /**
   * Every block summary of both sessions in order: its «Оценка» lines, the speed it played (F14: the history is kept
   * by speed) and whether it was marked «Замер ненадёжен» (headless Chromium can drop frames; such a block stays out
   * of the history).
   */
  const blocks: { session: number; lines: string[]; speed: string; unreliable: boolean }[] = [];
  for (let session = 0; session < 2; session++) {
    await startExercise(page, 'rdo');
    const titles: string[] = [];
    const summaries = checkSummaries(page, titles);
    const screens = await playSession(page, {
      onScreen: async (kind) => {
        await summaries(kind);
        if (kind !== 'summary') return;
        const lines = await page.getByRole('list', { name: 'Оценка' }).getByRole('listitem').allInnerTexts();
        const metrics = await page.getByRole('list', { name: 'Показатели' }).getByRole('listitem').allInnerTexts();
        const speed = metrics.map((l) => /^Скорость: оборот за ([\d,]+)\sс · /.exec(l)?.[1]).find((v) => v !== undefined);
        expect(speed, 'the speed line').toMatch(/^(1,5|2|3|4)$/);
        const unreliable = (await page.locator('[data-screen="summary"] .warning').filter({ hasText: /^Замер ненадёжен/ }).count()) > 0;
        blocks.push({ session, lines, speed: speed ?? '', unreliable });
      },
    });
    expect(blocks.filter((b) => b.session === session).length, `session ${String(session + 1)}: block summaries`).toBeGreaterThan(0);
    expect(screens).not.toContain('wellbeing');
    expect(titles.length).toBeGreaterThan(0);
    expect(new Set(titles)).toEqual(new Set(['Реакция на движущийся объект']));
    const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
    expect(kinds).toEqual(['rdo:timed']);
    await expect(page.getByRole('list', { name: 'Итог по модулям' })).toContainText('Реакция на движущийся объект: блоков');
    await primary(page);
    await screenIs(page, 'exercises');
  }
  // The very first РДО block: step 1 at the start level, no history yet. Only a block that enters the history
  // promises a comparison (FW4).
  const [first] = blocks;
  expect(first?.lines[0]).toMatch(/^Ступень 1 из 5\+ — начальная \(уровень [\d,]+; формат теста — 10\)$/);
  expect(first?.lines.at(-1)).toBe(first?.unreliable === true ? 'Первый такой блок' : 'Первый такой блок — будет с чем сравнивать');
  // Every later block, the second session's included, is compared with the reliable blocks before it at its speed.
  blocks.forEach((b, i) => {
    const kept = blocks.slice(0, i).some((x) => !x.unreliable && x.speed === b.speed);
    const history = kept ? /^Раньше в этом блоке: прошлый раз \d+\sмс \(ур\. [\d,]+\) · лучший \d+\sмс/ : /^Первый такой блок/;
    expect(b.lines.at(-1), `block ${String(i + 1)} (session ${String(b.session + 1)})`).toMatch(history);
  });
});

test('free training of Струп reaches a summary with 100 %', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'stroop');
  const titles: string[] = [];
  const screens = await playSession(page, { onScreen: checkSummaries(page, titles) });
  expect(screens).toContain('summary');
  expect(new Set(titles)).toEqual(new Set(['Струп']));
  const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
  expect(kinds).toEqual(['stroop:press']);
  await expect(page.getByRole('list', { name: 'Итог по модулям' })).toContainText('Струп: блоков');
});

test('free training of Переключение правил reaches 100 %', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'taskswitch');
  const titles: string[] = [];
  const screens = await playSession(page, { onScreen: checkSummaries(page, titles) });
  expect(screens).toContain('summary');
  expect(new Set(titles)).toEqual(new Set(['Переключение правил']));
  const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
  expect(kinds).toEqual(['taskswitch:press']);
  await expect(page.getByRole('list', { name: 'Итог по модулям' })).toContainText('Переключение правил: блоков');
});

test('free training of Помехоустойчивость reaches 100 %', async ({ page }) => {
  await openApp(page, E2E_URL);
  await startExercise(page, 'pomeh');
  const titles: string[] = [];
  const screens = await playSession(page, { onScreen: checkSummaries(page, titles) });
  expect(screens).toContain('summary');
  expect(new Set(titles)).toEqual(new Set(['Помехоустойчивость']));
  const kinds = await page.evaluate(() => [...new Set(window.__bot?.stimuli.map((s) => `${s.module}:${s.kind}`))]);
  expect(kinds).toEqual(['pomeh:press']);
  await expect(page.getByRole('list', { name: 'Итог по модулям' })).toContainText('Помехоустойчивость: блоков');
});

test('free training of Память: four parts, the four modes in turn, each reproduced exactly', async ({ page }) => {
  // Four parts of memory: digits, positions, the 3×3 card after its lesson, letters.
  test.setTimeout(420_000);
  // Scale 0.9: 5 minutes × 0.9 = round(3.6) = 4 parts of 75 s (§6.4), at 9 rows each (round(10 × 0.9)). From an empty
  // history the mode cycle starts at digits (U-R27).
  await openApp(page, '/?e2e=1&scale=0.9');
  await startExercise(page, 'memory');
  const titles: string[] = [];
  const instructions: { text: string; part: string | null }[] = [];
  const counters = new Set<string>();
  const summaries = checkSummaries(page, titles);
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
      await summaries(kind);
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
  // The summary after the last part is 100 %; the end screen counts the four parts.
  expect(titles).toEqual(['Память']);
  await expect(page.getByRole('list', { name: 'Итог по модулям' }).getByRole('listitem')).toHaveText([/^Память: блоков 4, уровень /]);
  // A free exercise returns to «Упражнения».
  await primary(page);
  await screenIs(page, 'exercises');
  // Every part reproduced exactly: the stored parts, from the export (a part has no summary of its own any more).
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
  const screens = await playSession(page, {
    onScreen: async (kind) => {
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
  // Then done: «Сессия завершена» with the three parts.
  await screenIs(page, 'done');
  await expect(page.getByRole('list', { name: 'Итог по модулям' }).getByRole('listitem')).toHaveText([/^Красно-чёрные таблицы Горбова: блоков 3/]);
});

test('number series: a skipped item counts as wrong', async ({ page }) => {
  // The e2e scale: 3 items a block. Space skips the first; the bot answers the other two.
  await openApp(page, E2E_URL);
  await startExercise(page, 'numseries');
  await playSession(page, { stopAt: 'series' });
  const counter = page.locator('.series .muted').first();
  await expect(counter).toHaveText('Задача 1 из 3');
  const input = page.getByRole('textbox', { name: 'Ответ' });
  // The field is disabled while the session is busy: a press then would be lost (retries are 0).
  await expect(input).toBeEnabled();
  await input.press('Space');
  await expect(counter).toHaveText('Задача 2 из 3');
  await playSession(page, { stopAt: 'summary' });
  await expect(page.locator('[data-screen="summary"]')).toContainText(/Верно 2 из 3 · пропущено 1 · среднее время \d+,\d\sс/);
  // A free number-series exercise is one block (§6.3): the session ends after it.
  await playSession(page);
  await screenIs(page, 'done');
  await expect(page.getByRole('list', { name: 'Итог по модулям' }).getByRole('listitem')).toHaveText(['Числовые ряды: блоков 1']);
});

test('settings layout pult changes key hints to arrows', async ({ page }) => {
  await openApp(page, E2E_URL);
  await goTo(page, 'settings');
  await page.getByRole('radio', { name: 'Пульт (стрелки и цифры)' }).check();
  await goTo(page, 'home');
  await primary(page);
  await playSession(page, { stopAt: 'instruction' });
  await expect(page.locator('[data-screen="instruction"]').getByRole('list', { name: 'Клавиши' })).toHaveText('↓');
  await expect(page.locator('[data-screen="instruction"]')).not.toContainText('Пробел');
  // The bot presses the block's expected key: ArrowDown.
  const titles: string[] = [];
  await playSession(page, { stopAt: 'summary', onScreen: checkSummaries(page, titles) });
  expect(titles).toEqual(['ПЗМР']);
  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'home');
});

test('on a remote-control day the bot presses the arrows', async ({ page }) => {
  await openApp(page, E2E_URL);
  // A training yesterday with a block of the card «Реакция и внимание»: today is the second training day, the remote
  // control's for a keyboard user (F9, T-R64, §6.6).
  await restoreBundle(page, await historyBundle(page, { sessions: [{ daysAgo: 1, blocks: [{}] }] }));
  await expect(page.getByText('Сегодня раскладка: пульт (стрелки и цифры). Основная — клавиатура.')).toBeVisible();
  await startExercise(page, 'pzmr');
  await playSession(page, { stopAt: 'instruction' });
  const instruction = page.locator('[data-screen="instruction"]');
  // The first rule of a reaction exercise on the keys of the day has the badge (§8.4).
  await expect(instruction.getByRole('list', { name: 'Значки' })).toHaveText('Сегодня кнопки: стрелки и цифры');
  await expect(instruction.getByRole('list', { name: 'Клавиши' })).toHaveText('↓');
  // The bot presses the block's expected key: ArrowDown.
  const titles: string[] = [];
  await playSession(page, { stopAt: 'summary', onScreen: checkSummaries(page, titles) });
  expect(titles).toEqual(['ПЗМР']);
  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'exercises');
});

test('focus loss mid-block shows repeat message', async ({ page }) => {
  await openApp(page, E2E_URL);
  await primary(page);
  await playSession(page, { stopAt: 'reaction' });
  await waitForStimuli(page, 1);
  await cancelPendingPresses(page);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('[data-screen="notice"]')).toHaveAttribute('data-reason', 'focus');
  await expect(page.getByRole('heading', { name: 'Блок прерван' })).toBeVisible();
  await expect(page.getByText('Окно потеряло фокус. Блок будет повторён.')).toBeVisible();
  await primary(page);
  // A fresh block is played to the end.
  const titles: string[] = [];
  await playSession(page, { stopAt: 'summary', onScreen: checkSummaries(page, titles) });
  expect(titles).toEqual(['ПЗМР']);
});

test('escape pauses and the pause menu resumes or ends the session', async ({ page }) => {
  // Scale 0.3: the warm-up block has 5 signals, so one signal shown is still 20 % (free) and two are 40 % (counted).
  await openApp(page, '/?e2e=1&scale=0.3');
  await primary(page);
  await playSession(page, { stopAt: 'instruction' });
  await pauseWithEscape(page);
  await expect(page.getByText('Уже сохранённые блоки не пропадут.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeVisible();
  await primary(page);
  await screenIs(page, 'instruction');

  // Escape before the first signal: the block starts again for free (F11).
  await primary(page);
  await reactionListening(page);
  await pauseWithEscape(page);
  expect(await page.evaluate(() => window.__bot?.stimuli.length)).toBe(0);
  await expect(page.getByText('Блок прерван в начале — не засчитан.')).toBeVisible();
  await expect(page.getByText('Уже сохранённые блоки не пропадут.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить блок заново' })).toBeVisible();
  await primary(page);

  // Escape after two of the five signals: the block counts as 0; a warm-up keeps its level. At this scale the warm-up is
  // one part (2 minutes × 0.3 = 36 s, §6.4): the part counted as 0 takes its number, it has no summary, and the next
  // exercise follows; its two parts have the rest between them.
  await waitForStimuli(page, 2);
  await cancelPendingPresses(page);
  await pauseWithEscape(page);
  await expect(page.getByText(/^Блок прерван на \d+\s% — засчитан как 0, уровень не меняется\.$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeVisible();
  await primary(page);
  const titles: string[] = [];
  const screens = await playSession(page, { stopAt: 'summary', onScreen: checkSummaries(page, titles) });
  expect(titles).toEqual(['Сложная реакция (СЗМР)']);
  expect(screens).toContain('rest');

  await pauseWithEscape(page);
  await action(page, 'exit');
  await screenIs(page, 'home');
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
  const titles: string[] = [];
  await playSession(page, { onScreen: checkSummaries(page, titles), timeoutMs: 300_000 });
  expect(titles[0]).toBe('ПЗМР');
  const rows = page.getByRole('table', { name: 'Результаты диагностики' }).locator('tbody tr');
  await expect(rows).toHaveCount(12);
  await expect(page.getByRole('columnheader', { name: 'Перезапуск' })).toBeVisible();
  const restarts = await Promise.all((await rows.all()).map((row) => row.locator('td').last().innerText()));
  expect(restarts).toEqual(['да', ...Array<string>(11).fill('—')]);
});

test('progress shows charts after a diagnostic', async ({ page }) => {
  await openApp(page, E2E_URL);
  await goTo(page, 'results');
  await expect(page.getByText('Сессий пока нет')).toBeVisible();
  await goTo(page, 'home');

  await runDiagnostic(page);
  await primary(page);
  await goTo(page, 'results');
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
