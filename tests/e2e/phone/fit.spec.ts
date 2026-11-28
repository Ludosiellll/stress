import type { Page } from '@playwright/test';
import { patternOwner, type LogicExerciseId, type PatternId } from '../../../src/engine/types';
import { TRAINING_FAMILIES } from '../../../src/modules/numseries/families';
import { generateItem } from '../../../src/modules/numseries/generate';
import { seriesTask } from '../../../src/modules/numseries/tasks';
import { patternsOf } from '../../../src/modules/tasks/registry';
import { generateTask } from '../../../src/modules/tasks/select';
import type { TaskItem } from '../../../src/modules/tasks/types';
import { bankTaskFrom } from '../../../src/modules/verbal/build';
import { BANK_OF, FULL_BANKS, bankPatternOf } from '../../../src/modules/verbal/source';
import { findForbidden } from '../../../src/session/wording/glossary';
import { keysFor } from '../../../src/ui/keypad';
import { wrongNumber } from '../bot';
import { shot } from '../fixtures';
import { expect, test } from './fixtures';

/**
 * What fits the phone (phone spec §8 «Места касания», «Вмещается», «Ширина»; plan Review Focus 4). The longest task of
 * every kind (a search over the seeds of every generator and every record of the banks, with the longest of the gallery
 * of task I2b1): at 390 × 844 neither the page nor the sheet scrolls; at 360 × 640 the page does not, the header, the
 * keypad (the options, the row «0…N») and the buttons are in the window. The feedback with the widest written work
 * (w_div, stage 4) never scrolls sideways. On these screens and on the pause, the result, the mistakes and the end of the
 * card, every control is at least 44 × 44 and wholly in the window above a bottom inset of 24 px (emulated), no key badge
 * shows but the numbers of the options, and no word of the glossary.
 */

test.describe.configure({ timeout: 300_000 });

/** The bottom inset of a phone with a gesture bar, as the WebView would report it (env(safe-area-inset-bottom)). */
const INSET = 24;
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 360, height: 640 };

/** How much a task puts on the sheet: its text, its lines, its options, its pairs. */
function sheetLength(task: TaskItem): number {
  const p = task.prompt;
  switch (p.kind) {
    case 'text':
      return p.text.length + p.lines.join(' ').length;
    case 'series':
      return p.terms.join(', ').length;
    case 'choice':
      return p.stem.length + p.context.join(' ').length + p.options.join(' ').length;
    case 'pick2':
      return p.stem.length + p.options.join(' ').length;
    case 'pairs':
      return p.stem.length + 100 * p.rows.length + Math.max(...p.rows.flat().map((s) => s.length));
  }
}

interface Probe {
  id: string;
  task: TaskItem;
}

const SEEDS = Array.from({ length: 15 }, (_, i) => i + 1);

/** The candidates of a kind: a generator at its lowest and highest D and 15 seeds; every record of a bank. */
function candidates(pattern: PatternId): Probe[] {
  const def = patternsOf(patternOwner(pattern) as LogicExerciseId).find((d) => d.id === pattern);
  if (def?.source === 'bank') {
    const records: readonly { id: number }[] = FULL_BANKS[BANK_OF[bankPatternOf(pattern)]];
    return records.map((r) => ({ id: `${pattern}:${String(r.id)}:1000`, task: bankTaskFrom(FULL_BANKS, pattern, r.id, r.id) }));
  }
  if (def === undefined) {
    const family = TRAINING_FAMILIES.find((f) => f === pattern);
    if (family === undefined) return [];
    return [800, 1400].flatMap((d) => SEEDS.map((s) => ({ id: `${family}:${String(s)}:${String(d)}`, task: seriesTask(generateItem(family, d, s), d) })));
  }
  return [def.dMin, def.dMax].flatMap((d) => SEEDS.map((s) => ({ id: `${pattern}:${String(s)}:${String(d)}`, task: generateTask(pattern, s, d) })));
}

const longest = (probes: readonly Probe[]): Probe => probes.reduce((a, b) => (sheetLength(b.task) > sheetLength(a.task) ? b : a));

/** The longest task of each kind of the sets, by how it is answered on the phone. */
function longestTasks(): Array<{ kind: string; probe: Probe }> {
  const of = (exercise: LogicExerciseId, keep: (t: TaskItem) => boolean = () => true): Probe =>
    longest(
      patternsOf(exercise)
        .flatMap((d) => candidates(d.id))
        .filter((p) => keep(p.task)),
    );
  const series = TRAINING_FAMILIES.flatMap((f) => candidates(f));
  const gallery = (id: string): Probe => {
    const [pattern = '', seed = '', d = ''] = id.split(':');
    return { id, task: generateTask(pattern as PatternId, Number(seed), Number(d)) };
  };
  return [
    { kind: 'mental', probe: of('mental') },
    { kind: 'written', probe: of('written') },
    { kind: 'percent', probe: of('percent') },
    { kind: 'problems', probe: of('problems') },
    { kind: 'series', probe: longest([...series.filter((p) => p.task.answer.kind === 'number'), ...candidates('s_replace')]) },
    { kind: 'series-letters', probe: longest(series.filter((p) => p.task.answer.kind === 'letter')) },
    { kind: 'words', probe: of('words') },
    { kind: 'proverbs-one', probe: of('proverbs', (t) => t.prompt.kind === 'choice') },
    { kind: 'proverbs-two', probe: of('proverbs', (t) => t.prompt.kind === 'pick2') },
    { kind: 'inference', probe: longest([of('inference'), gallery('l_cat:485:1050')]) },
    { kind: 'pairs-numbers', probe: of('details', (t) => t.pattern === 'd_numbers') },
    { kind: 'pairs-names', probe: longest([of('details', (t) => t.pattern === 'd_names'), gallery('d_names:1:1300')]) },
  ];
}

/** The page of the address with the inset of a gesture bar emulated (the WebView's env(safe-area-inset-bottom)). */
async function open(page: Page, probe: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: INSET } });
  await page.goto(`/?e2e=1&profile=mobile&probe=${probe}`);
  await expect(page.locator('.session [data-screen]')).toBeVisible();
  const inset = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.height = 'env(safe-area-inset-bottom, 0px)';
    document.body.append(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return h;
  });
  expect(inset, 'the emulated bottom inset').toBe(INSET);
}

interface Scrolls {
  page: { v: boolean; h: boolean };
  sheet: boolean | null;
}

/** Whether the page (the document or the session window) and the sheet scroll. */
function scrolls(page: Page): Promise<Scrolls> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const session = document.querySelector('.session');
    const sheet = document.querySelector('.taskset .sheet');
    const over = (el: Element | null, axis: 'v' | 'h'): boolean =>
      el !== null && (axis === 'v' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1);
    return {
      page: {
        v: doc.scrollHeight > window.innerHeight + 1 || over(session, 'v'),
        h: doc.scrollWidth > window.innerWidth + 1 || over(session, 'h') || over(document.querySelector('.ph-body'), 'h'),
      },
      sheet: sheet === null ? null : over(sheet, 'v'),
    };
  });
}

/**
 * Every control of the session (button, option, link, field) at least 44 × 44 and wholly in the window above the inset,
 * not hidden by anything: as it stands (`still`, a task, where nothing scrolls) or once scrolled to (a page that scrolls).
 */
async function expectTouchTargets(page: Page, what: string, still: boolean): Promise<void> {
  const controls = page.locator('.session').locator('button, [role="radio"], [role="checkbox"], a, input');
  const count = await controls.count();
  expect(count, `${what}: controls`).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const control = controls.nth(i);
    if (!(await control.isVisible())) continue;
    // A page that scrolls: the control in the middle of it, as a finger scrolls it there (not under the buttons at the bottom).
    if (!still) await control.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
    });
    const box = await control.evaluate((el, inset) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      // Inside every box that clips it (the sheet, the page): not cut off by a scroll.
      let clipped = false;
      for (let p = el.parentElement; p !== null; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowY === 'visible' && s.overflowX === 'visible') continue;
        const c = p.getBoundingClientRect();
        if (r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5) clipped = true;
      }
      return {
        name: (el.getAttribute('aria-label') ?? el.textContent).trim(),
        w: r.width,
        h: r.height,
        inWindow: r.top >= -0.5 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5 && r.bottom <= window.innerHeight - inset + 0.5,
        onTop: top !== null && (top === el || el.contains(top)),
        clipped,
      };
    }, INSET);
    const label = `${what}: «${box.name}»`;
    expect.soft(box.w, `${label} is ${String(box.w)} px wide`).toBeGreaterThanOrEqual(43.5);
    expect.soft(box.h, `${label} is ${String(box.h)} px high`).toBeGreaterThanOrEqual(43.5);
    expect.soft(box.inWindow, `${label} is in the window above the bottom inset`).toBe(true);
    expect.soft(box.clipped, `${label} is not cut off by a scroll`).toBe(false);
    expect.soft(box.onTop, `${label} is not covered`).toBe(true);
  }
}

/** No key badge but the numbers of the options; no word of the glossary in the text of the screen. */
async function expectPlainScreen(page: Page, what: string): Promise<void> {
  const badges = await page.locator('.session kbd:visible').count();
  expect(badges, `${what}: only the numbers of the options`).toBe(await page.locator('.session .choices kbd:visible').count());
  // The text a reader sees: what is shown, without the module's own rule and the alias (`data-lint="off"`).
  const text = await page.evaluate(() => {
    const root = document.querySelector('.session');
    if (root === null) return '';
    const parts: string[] = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
      const el = node.parentElement;
      if (el === null || el.closest('[data-lint="off"]') !== null || !el.checkVisibility()) continue;
      parts.push(node.textContent ?? '');
    }
    return parts.join(' ');
  });
  expect(findForbidden(text), `${what}: ${text}`).toEqual([]);
  expect(text, what).not.toMatch(/Enter|Пробел|Esc/u);
}

/** The question of a task with statements («Логические выводы») is in sight on the sheet, above the options (review A3 m1). */
async function expectQuestionInSight(page: Page, what: string): Promise<void> {
  const at = await page.evaluate(() => {
    const sheet = document.querySelector('.taskset .sheet');
    const question = sheet?.querySelector('.prompt > .context + .task');
    const options = sheet?.querySelector('.choices');
    if (sheet == null || question == null || options == null) return null;
    const s = sheet.getBoundingClientRect();
    const q = question.getBoundingClientRect();
    return { inSheet: q.top >= s.top - 0.5 && q.bottom <= s.top + sheet.clientHeight + 0.5, aboveOptions: q.bottom <= options.getBoundingClientRect().top + 0.5 };
  });
  expect.soft(at, `${what}: the question in sight, above the options`).toEqual({ inSheet: true, aboveOptions: true });
}

test('the longest task of every kind: no scroll at 390 × 844, everything at hand at 360 × 640', async ({ page }) => {
  const tasks = longestTasks();
  for (const { kind, probe } of tasks) {
    await page.setViewportSize(PHONE);
    await open(page, `task:${probe.id}`);
    await expect(page.locator('[data-screen="taskset"][data-phase="task"]')).toBeVisible();
    const what = `${kind} (${probe.id})`;
    expect.soft(await scrolls(page), `${what} at 390 × 844`).toEqual({ page: { v: false, h: false }, sheet: false });
    await expectTouchTargets(page, `${what} at 390 × 844`, true);
    await expectPlainScreen(page, what);
    if (kind === 'problems') await shot(page, 'phone-a-task-number-390');

    await page.setViewportSize(SMALL);
    const small = await scrolls(page);
    expect.soft(small.page, `${what} at 360 × 640: the page does not scroll`).toEqual({ v: false, h: false });
    await expectTouchTargets(page, `${what} at 360 × 640`, true);
    if (kind === 'problems') await shot(page, 'phone-a-task-long-640-360');
    if (kind === 'inference') {
      await expectQuestionInSight(page, `${what} at 360 × 640`);
      await shot(page, 'phone-a-task-syllogism-360');
      await page.setViewportSize(PHONE);
      await expectQuestionInSight(page, `${what} at 390 × 844`);
    }
  }
});

test('the hint covers nothing: the sheet gives it the room, the keys and the buttons stay where they were (review A3 m2)', async ({ page }) => {
  const tasks = longestTasks().filter((t) => t.kind === 'problems' || t.kind === 'inference' || t.kind === 'pairs-names');
  for (const { kind, probe } of tasks) {
    for (const size of [PHONE, SMALL]) {
      await page.setViewportSize(size);
      await open(page, `task:${probe.id}`);
      const root = page.locator('[data-screen="taskset"][data-phase="task"]');
      const answer = root.locator('[data-action="primary"]');
      const before = await answer.boundingBox();
      // «Ответить» with nothing given: the hint of the field, or «Выбери вариант.».
      await answer.tap();
      const hint = root.locator('.ph-dock .sheet-hint');
      await expect(hint).not.toBeEmpty();
      const what = `${kind} (${probe.id}) at ${String(size.width)} × ${String(size.height)} with its hint`;
      const at = await page.evaluate(() => {
        const sheet = document.querySelector('.taskset .sheet')?.getBoundingClientRect();
        const line = document.querySelector('.ph-dock .sheet-hint')?.getBoundingClientRect();
        return sheet === undefined || line === undefined ? null : { below: line.top >= sheet.bottom - 0.5 };
      });
      expect.soft(at, `${what}: the hint is under the sheet, over nothing`).toEqual({ below: true });
      expect.soft(await answer.boundingBox(), `${what}: «Ответить» did not move`).toEqual(before);
      expect.soft((await scrolls(page)).page, `${what}: the page does not scroll`).toEqual({ v: false, h: false });
      await expectTouchTargets(page, what, true);
      if (kind === 'inference' && size === SMALL) await shot(page, 'phone-a-task-hint-360');
    }
  }
});

test('the feedback with the widest written work (w_div, stage 4): the page never scrolls sideways', async ({ page }) => {
  const stage4 = [1400, 1450, 1500].flatMap((d) =>
    Array.from({ length: 30 }, (_, i) => ({ id: `w_div:${String(i + 1)}:${String(d)}`, task: generateTask('w_div', i + 1, d) })).filter((p) => p.task.params['stage'] === 4),
  );
  const cols = (p: Probe): number => p.task.column?.cols ?? 0;
  const widest = stage4.reduce((a, b) => (cols(b) > cols(a) ? b : a));
  expect(cols(widest), `the widest written work of w_div at stage 4: ${widest.id}`).toBeGreaterThanOrEqual(8);
  for (const size of [PHONE, SMALL]) {
    await page.setViewportSize(size);
    await open(page, `task:${widest.id}`);
    const root = page.locator('[data-screen="taskset"]');
    const answer = (await root.getAttribute('data-e2e-answer')) ?? '';
    for (const key of keysFor(wrongNumber(answer))) await root.locator(`.keypad [data-key="${key}"]`).tap();
    await root.locator('[data-action="primary"]').tap();
    await expect(root).toHaveAttribute('data-phase', 'feedback');
    await expect(root.locator('.sheet-side .column-work')).toBeVisible();
    const what = `the written work of ${widest.id} at ${String(size.width)} × ${String(size.height)}`;
    expect((await scrolls(page)).page.h, `${what}: no scroll sideways`).toBe(false);
    // «Дальше» stays at the bottom while the page scrolls.
    await expectTouchTargets(page, what, true);
    await expectPlainScreen(page, what);
  }
});

test('the pause, the result, the mistakes, the end of the card: every control at hand, no key, plain words', async ({ page }) => {
  for (const name of ['phone-pause', 'phone-result', 'phone-mistakes', 'phone-mistakes-column', 'phone-card-done']) {
    for (const size of [PHONE, SMALL]) {
      await page.setViewportSize(size);
      await open(page, `gallery:${name}`);
      const what = `${name} at ${String(size.width)} × ${String(size.height)}`;
      expect((await scrolls(page)).page.h, `${what}: no scroll sideways`).toBe(false);
      // The main buttons stand at the bottom without a scroll.
      for (const main of await page.locator('.session [data-action="primary"], .session [data-action="secondary"], .session [data-action="exit"]').all()) {
        const r = await main.boundingBox();
        expect(r !== null && r.y >= 0 && r.y + r.height <= size.height - INSET + 0.5, `${what}: its main buttons in the window`).toBe(true);
      }
      await expectTouchTargets(page, what, false);
      await expectPlainScreen(page, what);
    }
  }
});

test('a letter: with the system keyboard open (the page resized), the field stays in the window', async ({ page }) => {
  const letters = longest(TRAINING_FAMILIES.flatMap((f) => candidates(f)).filter((p) => p.task.answer.kind === 'letter'));
  await page.setViewportSize(PHONE);
  await open(page, `task:${letters.id}`);
  const field = page.getByRole('textbox', { name: 'Ответ' });
  await expect(field).toHaveAttribute('inputmode', 'text');
  await expect(page.getByText('Ответ — русская буква. Алфавит без Ё.')).toBeVisible();
  // The keyboard takes the lower half of the screen; the app is resized above it (adjustResize, phone spec §8).
  await page.setViewportSize({ width: 390, height: 420 });
  const box = await field.boundingBox();
  expect(box !== null && box.y >= 0 && box.y + box.height <= 420, 'the field above the keyboard').toBe(true);
  await expect(page.locator('[data-screen="taskset"] [data-action="primary"]')).toBeInViewport();
  expect((await scrolls(page)).page).toEqual({ v: false, h: false });
});
