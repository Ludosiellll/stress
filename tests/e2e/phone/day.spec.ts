import type { Page } from '@playwright/test';
import { shot } from '../fixtures';
import { expect, openPhone, stubWakeLock, test, wake } from './fixtures';
import { playSetByTouch, tapAnswer } from './touch';

/**
 * The day on the phone by touch (phone spec §4.6–§4.11, §9 «наборы»; mockup frames a-rule … a-result): the card
 * «Счёт и логика» from «Сегодня», its four sets answered with the keypad, the system keyboard, the options and the row
 * «0…N», each rule and result passed with its button, to the end of the card and the card done. The frames of the set
 * are shot on the set probe (`probe=task:…`), so each shows the task of its frame.
 */

test.describe.configure({ timeout: 240_000 });

/** A screenshot in the phone window (390 × 844) and in the small one (360 × 640). */
async function shots(page: Page, name: string): Promise<void> {
  await shot(page, name);
  await page.setViewportSize({ width: 360, height: 640 });
  await shot(page, `${name}-360`);
  await page.setViewportSize({ width: 390, height: 844 });
}

/** The session screen that came up and was not handled yet: its `data-screen` and `data-exercise`; marks it handled. */
async function nextScreen(page: Page): Promise<{ id: string; exercise: string | null }> {
  const handle = await page.waitForFunction(() => {
    const root = document.querySelector('.session [data-screen]');
    if (root === null || root.hasAttribute('data-touched')) return null;
    const id = root.getAttribute('data-screen') ?? '';
    // A set is handled by its own player, which waits for its buttons; the others are marked once taken.
    if (id !== 'taskset') root.setAttribute('data-touched', '');
    return { id, exercise: root.getAttribute('data-exercise') };
  });
  return (await handle.jsonValue()) as { id: string; exercise: string | null };
}

/** No key badge on screen but the numbers of the options; no line of keys. */
async function expectNoKeys(page: Page, what: string): Promise<void> {
  await expect(page.locator('.session kbd:visible'), `${what}: only the numbers of the options`).toHaveCount(await page.locator('.session .choices kbd:visible').count());
  await expect(page.locator('.session .keys-line:visible, .session .keycaps:visible, .session .dev-esc:visible'), what).toHaveCount(0);
}

test('the card «Счёт и логика» by touch: four sets, each rule and result, to «Готово» and the card done', async ({ page }) => {
  await stubWakeLock(page);
  await openPhone(page);
  await page.locator('[data-part="logic"] [data-action="primary"]').tap();

  const rules: string[] = [];
  const sets: string[][] = [];
  let results = 0;
  for (let done = false; !done; ) {
    const { id, exercise } = await nextScreen(page);
    const session = page.locator('.session');
    switch (id) {
      case 'instruction':
        rules.push(exercise ?? '');
        await expectNoKeys(page, `the rule of ${exercise ?? ''}`);
        await expect(session.getByText('„Пропустить“ засчитывается как ошибка.')).toBeVisible();
        if (exercise === 'percent') {
          await expect(session.locator('.rule-keys li')).toHaveCount(3);
          await shots(page, 'phone-a-rule');
        }
        await session.locator('[data-action="primary"]').tap();
        break;
      case 'lesson':
        await session.locator('[data-action="primary"]').tap();
        break;
      case 'taskset':
        // The screen is held while the set is on screen (0.5.1): asked when the set comes, let go before the next one.
        await expect.poll(async () => (await wake(page)).requests, { message: 'the screen is held from the first task of the set' }).toBe(sets.length + 1);
        expect((await wake(page)).releases).toBe(sets.length);
        sets.push(
          await playSetByTouch(page, {
            onTask: async () => {
              await expectNoKeys(page, 'a task');
              await expect(session.locator('[data-action="pause"]')).toBeVisible();
            },
          }),
        );
        break;
      case 'result':
        results++;
        await expectNoKeys(page, 'a result');
        if (results === 1) await shots(page, 'phone-a-result');
        await session.locator('[data-screen="result"] [data-action="primary"]').tap();
        break;
      case 'done':
        await expect(session.locator('[data-screen="done"] h2')).toHaveText(/^Готово · /u);
        await expectNoKeys(page, 'the end of the card');
        await session.locator('[data-screen="done"] [data-action="primary"]').tap();
        done = true;
        break;
      default:
        throw new Error(`a day by touch: the screen ${id} (${await page.locator('.session').innerText()})`);
    }
  }

  // The phone's card (A2): mental, percent, words, problems — the keypad, the options, the keypad.
  expect(rules).toEqual(['mental', 'percent', 'words', 'problems']);
  expect(sets).toHaveLength(4);
  expect(results).toBe(4);
  expect(sets.flat()).toEqual(expect.arrayContaining(['keypad', 'choice']));
  // Each set held the screen once and let it go when its result came.
  expect(await wake(page)).toEqual({ requests: 4, releases: 4 });
  await expect(page.locator('[data-part="logic"]')).toHaveAttribute('data-state', 'done');
  await expect(page.locator('[data-part="logic"] .done')).toHaveText(/^Сделано/u);
});

/** The set probe on the phone: one task of the address, its answer exposed. */
async function probe(page: Page, task: string): Promise<void> {
  await page.goto(`/?e2e=1&profile=mobile&probe=task:${task}`);
  await expect(page.locator('.session [data-screen="taskset"][data-phase="task"]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-profile', 'mobile');
}

const tapKeys = async (page: Page, keys: readonly string[]): Promise<void> => {
  for (const k of keys) await page.locator(`.keypad [data-key="${k}"]`).tap();
};

test('the frames of a set (a-task-number, a-task-choice, a-task-pick2, a-task-pairs, a-task-pairs-names, a-feedback-correct, the dark ones)', async ({ page }) => {
  // A problem with its unit, two signs typed (frame a-task-number).
  await probe(page, 't_motion:1:1000');
  await expect(page.locator('.answer .unit')).toHaveText('км');
  await tapKeys(page, ['1', '6']);
  await expect(page.getByRole('textbox', { name: 'Ответ' })).toHaveValue('16');
  await shots(page, 'phone-a-task-number');

  // One of five, the second one chosen (a-task-choice); two of five, two marked (a-task-pick2).
  await probe(page, 'v_antonym:3:1000');
  await page.locator('.choices li:nth-child(2)').tap();
  await expect(page.locator('.choices li[aria-checked="true"]')).toHaveCount(1);
  await shots(page, 'phone-a-task-choice');
  await probe(page, 'pr_two:1:1000');
  await page.locator('.choices li:nth-child(1)').tap();
  await page.locator('.choices li:nth-child(3)').tap();
  await expect(page.locator('.choices li[aria-checked="true"]')).toHaveCount(2);
  await shots(page, 'phone-a-task-pick2');

  // Six pairs of numbers, «4» chosen on the row (a-task-pairs); five pairs of names one under the other (a-task-pairs-names).
  await probe(page, 'd_numbers:3:1100');
  await expect(page.locator('[data-count]')).toHaveCount(7);
  await page.locator('[data-count="4"]').tap();
  await expect(page.locator('[data-count="4"]')).toHaveAttribute('aria-pressed', 'true');
  await shots(page, 'phone-a-task-pairs');
  await probe(page, 'd_names:2:1000');
  await expect(page.locator('[data-count]')).toHaveCount(6);
  await shots(page, 'phone-a-task-pairs-names');

  // Right: «Верно» in place of «Ответ», the keys off; the one task of the probe stays on it (a-feedback-correct).
  await probe(page, 't_motion:1:1000');
  await tapAnswer(page);
  await expect(page.locator('.answer .fb-inline')).toHaveText('Верно');
  await expect(page.locator('.keypad [data-key="1"]')).toBeDisabled();
  await shots(page, 'phone-a-feedback-correct');

  // The dark theme: a mixed number typed with «пробел» (a-task-number-dark); the result of a set (a-result-dark).
  await probe(page, 'p_fracmul:4:1200');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await tapKeys(page, ['2', ' ', '1', '/', '3']);
  await expect(page.getByRole('textbox', { name: 'Ответ' })).toHaveValue('2 1/3');
  await shots(page, 'phone-a-task-number-dark');
  await page.goto('/?e2e=1&profile=mobile&probe=gallery:phone-result-dark');
  await expect(page.locator('.session [data-screen="result"]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shots(page, 'phone-a-result-dark');
});
