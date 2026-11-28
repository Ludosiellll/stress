import type { Page } from '@playwright/test';
import { exportedFile, openApp, playSession, restoreBundle, type Screen, type Visit } from './bot';
import { dayCard, E2E_URL, expect, expectWorld, postponeCheck, primary, screenIs, shot, test } from './fixtures';

/**
 * A day as a learner has it (spec §12.5, E1 and E2 as one scenario, ruling U-R49): «Счёт и логика» set by set, then
 * «Реакция и внимание» part by part, and «Сегодня» with nothing left. The bot plays every task and signal right.
 */

/** What a result card shows (§7.1), read when the bot reaches it; texts with plain spaces. */
interface ResultSeen {
  exercise: string;
  verdict: string;
  title: string;
  lines: string[];
  details: string[];
}

async function readResult(page: Page): Promise<ResultSeen> {
  return page.locator('.session [data-screen="result"]').evaluate((el) => {
    const plain = (t: string | null | undefined): string => (t ?? '').replace(/\s+/g, ' ').trim();
    return {
      exercise: el.getAttribute('data-exercise') ?? '',
      verdict: el.getAttribute('data-verdict') ?? '',
      title: plain(el.querySelector('h2')?.textContent),
      lines: [...el.querySelectorAll(':scope > p')].map((p) => plain(p.textContent)),
      details: [...el.querySelectorAll('[aria-label="Подробнее"] li')].map((li) => plain(li.textContent)),
    };
  });
}

/** The visits of a session without the moments between two of its screens and its loading line. */
function shown(visits: readonly Visit[]): Visit[] {
  return visits.filter((v) => v.screen !== 'none' && v.screen !== 'loading' && v.screen !== 'checking');
}

/** A block screen: one part of an exercise is played on it (§6.4). */
const BLOCK_SCREENS: readonly Screen[] = ['reaction', 'table', 'memory'];

/**
 * The parts each exercise played: the block screens of the visits, each counted for the exercise of the rule or the rest
 * before it (a block screen has no `data-exercise`).
 */
function partsPlayed(visits: readonly Visit[]): Map<string, number> {
  const parts = new Map<string, number>();
  let current: string | null = null;
  for (const v of visits) {
    if (v.exercise !== null) current = v.exercise;
    else if (BLOCK_SCREENS.includes(v.screen) && current !== null) parts.set(current, (parts.get(current) ?? 0) + 1);
  }
  return parts;
}

/** Presses Enter on «Сегодня» until the session is up: the page listens from the task after it is drawn (useKeyDown). */
async function enterUntilSession(page: Page): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Enter');
    await expect(page.locator('.session')).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

test('a day with both cards: «Счёт и логика» set by set in the notebook, then «Реакция и внимание» part by part on the device; nothing left today', async ({ page }) => {
  // Card 1 at scale 0.02, card 2 at scale 0.3 (several parts per exercise): about five minutes of play.
  test.setTimeout(480_000);

  // ---------- E1: card 1 «Счёт и логика», scale 0.02 ----------
  await openApp(page, E2E_URL);
  const logic = dayCard(page, 'logic');
  const reaction = dayCard(page, 'reaction');
  // The first day is a check day: put off, card 2 is a training (§6.5); card 1 is the first to do, expanded.
  await postponeCheck(page);
  await expect(logic).toHaveAttribute('data-state', 'todo');
  await expect(logic.locator('[data-action="primary"]')).toBeVisible();
  const planned = await logic.locator('li b').allInnerTexts();
  expect(planned).toHaveLength(4);
  expect(planned[0]).toBe('Устный счёт');

  // Enter on the page starts card 1. Every screen of its session is in the notebook (§9.1).
  await enterUntilSession(page);
  const results: ResultSeen[] = [];
  const sets = await playSession(page, {
    onScreen: async (kind) => {
      await expectWorld(page, 'paper', kind);
      if (kind === 'result') results.push(await readResult(page));
    },
  });
  // Rule → set → result for each of the four exercises, in the order of the card; no lesson screen in this release
  // (U-R49), no computer check, no rest; then the end of the card.
  const exercises = shown(sets.visits).filter((v) => v.screen === 'instruction').map((v) => v.exercise ?? '');
  expect(exercises).toHaveLength(4);
  expect(exercises[0]).toBe('mental');
  expect(shown(sets.visits).map((v) => `${v.screen}:${v.exercise ?? ''}`)).toEqual([
    ...exercises.flatMap((e) => [`instruction:${e}`, 'taskset:', `result:${e}`]),
    'done:',
  ]);
  // One result per exercise, each a first result with every task right (the bot answers right).
  expect(results.map((r) => r.exercise)).toEqual(exercises);
  expect(results.map((r) => r.title)).toEqual(planned);
  for (const r of results) {
    expect(r.verdict, r.title).toBe('first');
    expect(r.lines, r.title).toContainEqual(expect.stringMatching(/^Верно (\d+) из \1$/));
  }
  // The end of the card (§7.9): «Счёт и логика · {date}», «Готово · …», a row per exercise, card 2 still to do.
  await screenIs(page, 'done');
  const done1 = page.locator('[data-screen="done"]');
  await expect(done1.locator('.card-done-who')).toHaveText(/^Счёт и логика · \d{1,2} [а-я]+$/);
  await expect(done1.getByRole('heading', { level: 2 })).toHaveText(/^Готово · \d+ минут[аы]?$/);
  await expect(done1.getByRole('list', { name: 'Результаты' }).getByRole('listitem')).toHaveText(planned.map((t) => `${t} Первый результат`));
  await expect(done1.getByText('Ещё не сделано: „Реакция и внимание“ — можно в любое время.')).toBeVisible();
  await primary(page);
  await screenIs(page, 'home');
  // «Сегодня»: card 1 done with the line of its results, card 2 expanded and the one Enter starts (§8.2).
  await expect(logic).toHaveAttribute('data-state', 'done');
  await expect(logic.locator('.done')).toHaveText(/^Сделано/);
  await expect(reaction).toHaveAttribute('data-state', 'todo');
  await expect(reaction.locator('[data-action]')).toHaveAttribute('data-action', 'primary');
  await expect(page.getByText('На сегодня всё. До завтра.')).toHaveCount(0);

  // ---------- E2: card 2 «Реакция и внимание», scale 0.3 ----------
  // The same day under another scale: the history is carried over in a copy of the data (the web build keeps it in memory).
  const day = await exportedFile(page);
  await openApp(page, '/?e2e=1&scale=0.3');
  await restoreBundle(page, day);
  await postponeCheck(page);
  await expect(logic).toHaveAttribute('data-state', 'done');
  await expect(reaction.locator('[data-action]')).toHaveAttribute('data-action', 'primary');
  await expect(reaction.locator('li b').first()).toHaveText('Разминка');
  await shot(page, 'home-one-done');

  // Enter on the page starts card 2 (the click on «Сегодня» left no focus on the bar, U-R31). Every screen of its session
  // is on the device (§9.1).
  await enterUntilSession(page);
  const cardResults: ResultSeen[] = [];
  /** The number of parts each rule screen announces («… · 2 части, около 4 минут»), by exercise; 1 without the line. */
  const announced = new Map<string, number>();
  const rests: { exercise: string; part: number; parts: number; label: string }[] = [];
  const training = await playSession(page, {
    timeoutMs: 400_000,
    onScreen: async (kind) => {
      await expectWorld(page, 'device', kind);
      if (kind === 'instruction') {
        const rule = page.locator('.session [data-screen="instruction"]');
        const exercise = (await rule.getAttribute('data-exercise')) ?? '';
        const count = /· (\d+) част/u.exec(await rule.locator('h2').innerText());
        if (!announced.has(exercise)) announced.set(exercise, count === null ? 1 : Number(count[1]));
      }
      if (kind === 'rest') {
        const rest = page.locator('.session [data-screen="rest"]');
        rests.push({
          exercise: (await rest.getAttribute('data-exercise')) ?? '',
          part: Number(await rest.getAttribute('data-part')),
          parts: Number(await rest.getAttribute('data-parts')),
          label: await rest.locator('h2').innerText(),
        });
      }
      if (kind === 'result') cardResults.push(await readResult(page));
    },
  });
  const visits = shown(training.visits);
  const order = [...new Set(visits.flatMap((v) => (v.exercise === null ? [] : [v.exercise])))];
  const [warmup, ...rest] = order;
  // The card opens with the warm-up, which has no result card (§7.2); then one result per exercise, right after its
  // last part, in the order the exercises came.
  expect(warmup).toBe('pzmr');
  expect(cardResults.map((r) => r.exercise)).toEqual(rest);
  for (const r of cardResults) {
    const at = visits.findIndex((v) => v.screen === 'result' && v.exercise === r.exercise);
    expect(BLOCK_SCREENS, `${r.exercise}: its result follows its last part`).toContain(visits[at - 1]?.screen);
  }
  // Each exercise plays exactly the parts its first rule announced; every rest between two of them says «Часть k из n»
  // with n the same number (`data-parts`), the first one «Часть 2 из n».
  const parts = partsPlayed(visits);
  expect(Object.fromEntries(parts)).toEqual(Object.fromEntries(announced));
  for (const r of rests) {
    expect(r.parts, `${r.exercise}: data-parts`).toBe(announced.get(r.exercise));
    expect(r.label).toBe(`Часть ${String(r.part)} из ${String(r.parts)}`);
  }
  const firstRests = order.flatMap((e) => rests.filter((r) => r.exercise === e).slice(0, 1));
  expect(firstRests.length, 'at scale 0.3 an exercise plays several parts with a rest between them').toBeGreaterThan(0);
  for (const r of firstRests) expect(r.label).toBe(`Часть 2 из ${String(announced.get(r.exercise))}`);
  // The end of the card (§7.9): the warm-up first, then a row per result; card 1 done, so no line about the other card.
  await screenIs(page, 'done');
  const done2 = page.locator('[data-screen="done"]');
  await expect(done2.locator('.card-done-who')).toHaveText(/^Реакция и внимание · \d{1,2} [а-я]+$/);
  await expect(done2.getByRole('heading', { level: 2 })).toHaveText(/^Готово · \d+ минут[аы]?$/);
  const rows = done2.getByRole('list', { name: 'Результаты' }).getByRole('listitem');
  await expect(rows).toHaveCount(1 + cardResults.length);
  await expect(rows.first()).toHaveText(/^Разминка /);
  const names = (await rows.allTextContents()).slice(1);
  cardResults.forEach((r, i) => {
    expect(names[i], 'a row per result, in order').toMatch(new RegExp(`^${r.title} `, 'u'));
  });
  await expect(done2.getByText(/^Ещё не сделано/)).toHaveCount(0);
  await primary(page);

  // «Сегодня»: both cards done, nothing left today (§8.2).
  await screenIs(page, 'home');
  await expect(logic).toHaveAttribute('data-state', 'done');
  await expect(reaction).toHaveAttribute('data-state', 'done');
  await expect(page.getByText('На сегодня всё. До завтра.')).toBeVisible();
  await shot(page, 'home-all-done');
});
