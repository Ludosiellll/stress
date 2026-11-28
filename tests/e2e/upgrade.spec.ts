import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { openApp, pageDate, playSession, restoreBundle } from './bot';
import { dayCard, E2E_URL, expect, goTo, postponeCheck, primary, screenIs, startCard, test } from './fixtures';

/**
 * The upgrade from 0.3.0 (spec §12.5, E6; Review Focus 1): the pinned export file of release 0.3.0 restored on a clean
 * page, as a learner who moves to 0.4.0 with a month of history does.
 */

test.describe.configure({ timeout: 240_000 });

const FILE = readFileSync('tests/fixtures/export-0.3.0.json', 'utf8');
/** The local day of the file's last training. */
const LAST_DAY = '2026-10-16';

/**
 * The file with every date moved by whole days, so that its last training was `daysAgo` days before the page's today:
 * the same history whatever day the test runs on (the usual of an exercise looks 60 days back, §7.2).
 */
async function recentCopy(page: Page, daysAgo: number): Promise<string> {
  const days = (Date.parse(await pageDate(page, 0)) - Date.parse(LAST_DAY)) / 86_400_000 - daysAgo;
  const move = (ms: number): number => ms + days * 86_400_000;
  return FILE.replace(/"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)"/g, (_, iso: string) => JSON.stringify(new Date(move(Date.parse(iso))).toISOString())).replace(
    /"testDate": "(\d{4}-\d{2}-\d{2})"/,
    (_, date: string) => `"testDate": "${new Date(move(Date.parse(date))).toISOString().slice(0, 10)}"`,
  );
}

/** The exercises of the cards «Реакция и внимание» and «Память» the 0.3.0 file has parts of. */
const OLD_EXERCISES = ['pzmr', 'szmr', 'gonogo', 'pomeh', 'stroop', 'taskswitch', 'rdo', 'gorbov', 'schulte', 'memory'] as const;

test('the upgrade from a 0.3.0 file: two cards on «Сегодня», the old exercises with their numbers in «Результаты», a training whose results know «обычно»', async ({ page }) => {
  await openApp(page, E2E_URL);
  await restoreBundle(page, await recentCopy(page, 2));

  // «Сегодня» with the two cards of 0.4.0, both to do; the check of the file is more than two weeks old, so card 2 offers
  // the next one (§6.5).
  const logic = dayCard(page, 'logic');
  const reaction = dayCard(page, 'reaction');
  await expect(logic).toHaveAttribute('data-state', 'todo');
  await expect(reaction).toHaveAttribute('data-state', 'todo');
  await expect(reaction.locator('[data-postpone]')).toBeVisible();

  // «Результаты»: every old exercise with a number of its own, the check of the file as a row (§7.11).
  await goTo(page, 'results');
  const results = page.locator('[data-screen="results"]');
  for (const exercise of OLD_EXERCISES) {
    const now = results.locator(`button[data-exercise="${exercise}"] span`).nth(1);
    await expect(now, exercise).toHaveText(/\d/u);
  }
  const checks = results.locator('[data-check]');
  await expect(checks).toHaveCount(1);
  await expect(checks).toHaveText(/^Проверка 1 · \d{1,2} [а-я]+$/u);

  // Card 2 as a training: played to its end, its result cards compare with the history of the file (Review Focus 1).
  await goTo(page, 'home');
  await postponeCheck(page);
  await startCard(page);
  const cards: { exercise: string; verdict: string; lines: string[] }[] = [];
  await playSession(page, {
    onScreen: async (kind) => {
      if (kind !== 'result') return;
      cards.push(
        await page.locator('.session [data-screen="result"]').evaluate((el) => ({
          exercise: el.getAttribute('data-exercise') ?? '',
          verdict: el.getAttribute('data-verdict') ?? '',
          lines: [...el.querySelectorAll(':scope > p')].map((p) => p.textContent.replace(/\s+/g, ' ').trim()),
        })),
      );
    },
  });
  expect(cards.length).toBeGreaterThan(0);
  // A long series and a boosted exercise are variants of their own (§7.7, flags 5 and 6): the file has none of them, so
  // theirs is a first result. Headless Chromium can drop frames: a card whose every part did has no number, and so no
  // «обычно» (§7.7, flag 1). Every other card compares today's number with the usual one of the file.
  const variant = /^Это (длинная серия|усиленное упражнение)/u;
  const ordinary = cards.filter((c) => c.verdict !== 'none' && !c.lines.some((l) => variant.test(l)));
  expect(ordinary.length, `an ordinary result with a number: ${JSON.stringify(cards)}`).toBeGreaterThan(0);
  for (const c of ordinary) {
    expect(c.verdict, c.exercise).not.toBe('first');
    expect(c.lines.some((l) => / · обычно /u.test(l)), `${c.exercise}: ${c.lines.join(' | ')}`).toBe(true);
  }
  await screenIs(page, 'done');
  await primary(page);
  await screenIs(page, 'home');
  await expect(reaction).toHaveAttribute('data-state', 'done');
});
