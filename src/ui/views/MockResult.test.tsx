import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashString } from '../../engine/rng';
import { buildMock } from '../../modules/mock/compose';
import type { TaskItem } from '../../modules/tasks/types';
import { setActiveBanks } from '../../modules/verbal/source';
import { mockResult } from '../../session/mockResult';
import { FIGURES_NOTE, NOT_SAVED_LINE, mockResultView, type MockResultView } from '../../session/wording/mock';
import { mockAnswers, type MockKind } from '../../testing/sessionPlayers';
import { FIXTURE_BANKS } from '../../../tests/fixtures/banks';
import MockResult from './MockResult';

let TASKS: TaskItem[] = [];
beforeAll(() => {
  setActiveBanks(FIXTURE_BANKS);
  TASKS = buildMock(hashString('mock:1'), { lastShown: () => new Map(), flagged: [] });
});
afterAll(() => {
  setActiveBanks(null);
});
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const AT = new Date(2026, 10, 27, 12, 0).toISOString();

/** A real result: `kinds` per task, 12 minutes 34 seconds used. */
function view(kinds: (i: number) => MockKind, previous: { score: number; at: string } | null = null, notSaved = false): MockResultView {
  return mockResultView(mockResult({ items: TASKS, answers: mockAnswers(TASKS, kinds), usedMs: 754_000, limitMs: 900_000, previous, at: AT }), { notSaved });
}
/** 27 right, 14 wrong, 9 without an answer. */
const USUAL = (i: number): MockKind => (i < 27 ? 'right' : i < 41 ? 'wrong' : 'none');

function show(v: MockResultView, withMistakes = true) {
  const onMistakes = vi.fn();
  const onHome = vi.fn();
  const { container } = render(<MockResult view={v} {...(withMistakes ? { onMistakes } : {})} onHome={onHome} />);
  act(() => {
    vi.advanceTimersByTime(0);
  });
  return { onMistakes, onHome, root: () => container.querySelector('[data-screen="mock-result"]') as HTMLElement };
}
const enter = (target: Window | Element = window): void => {
  act(() => {
    fireEvent.keyDown(target, { key: 'Enter', code: 'Enter' });
  });
};

describe('MockResult (spec §5.5; mockup frame 6)', () => {
  it('on the result page: the title, the level in the red pen, «27 из 50 · в прошлый раз 24» with the past softer, the scale', () => {
    const s = show(view(USUAL, { score: 24, at: '2026-11-20T10:00:00' }));
    expect(s.root().classList.contains('page')).toBe(true);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Как на тесте · 27 ноября');
    expect(s.root().querySelector('.verdict')?.textContent).toBe('Выше среднего');
    const key = s.root().querySelector('.keyline');
    expect(key?.textContent).toBe('27 из 50 · в прошлый раз 24');
    expect(key?.querySelector('span')?.textContent).toBe('· в прошлый раз 24');
    expect(screen.getByRole('img', { name: 'Уровень: выше среднего, 27 баллов. Цель — 25 и больше.' })).toBeTruthy();
    expect(s.root().querySelector('.goal-short')).toBeNull();
  });

  it('the first test: the number alone; below the goal «До цели не хватает {k}.» under the scale', () => {
    const s = show(view((i) => (i < 22 ? 'right' : 'wrong')));
    expect(s.root().querySelector('.keyline')?.textContent).toBe('22 из 50');
    expect(s.root().querySelector('.goal-short')?.textContent).toBe('До цели не хватает 3.');
  });

  it('the lines by kind of task as «подпись — текст»; the even line without a label', () => {
    const v = view(USUAL);
    const s = show(v);
    const pairs = [...s.root().querySelectorAll('.pair dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(pairs).toEqual(v.typeRows.filter((r) => r.label !== null).map((r) => [r.label, r.text]));
    expect(pairs.length).toBeGreaterThan(0);
    const even = view((i) => (i % 2 === 0 ? 'right' : 'wrong'));
    const { container } = render(<MockResult view={{ ...even, typeRows: [{ label: null, text: 'Результат ровный по всем видам заданий.' }] }} onHome={vi.fn()} />);
    expect(container.querySelector('.pair-plain')?.textContent).toBe('Результат ровный по всем видам заданий.');
  });

  it('«Советы на следующий раз» and the tips as a list', () => {
    const v = view(USUAL);
    const s = show(v);
    expect(screen.getByRole('heading', { name: 'Советы на следующий раз' })).toBeTruthy();
    expect([...s.root().querySelectorAll('.dash li')].map((li) => li.textContent)).toEqual(v.tips);
  });

  it('the main button «Разобрать ошибки» (Enter), the line next to it, the figures under it; Enter and a click open the mistakes', () => {
    const s = show(view(USUAL));
    const main = screen.getByRole('button', { name: 'Разобрать ошибки (Enter)' });
    expect(main.dataset.action).toBe('primary');
    expect(document.activeElement).toBe(main);
    expect(s.root().querySelector('.btn-row .dim')?.textContent).toBe('14 неверных, 9 без ответа');
    expect(s.root().querySelector('.figures')?.textContent).toBe(FIGURES_NOTE);
    enter();
    expect(s.onMistakes).toHaveBeenCalledTimes(1);
    fireEvent.click(main);
    expect(s.onMistakes).toHaveBeenCalledTimes(2);
    expect(s.onHome).not.toHaveBeenCalled();
  });

  it('no mistakes: «На главную» (Enter) and no line next to it', () => {
    const s = show(view(() => 'right'));
    expect(screen.queryByRole('button', { name: /Разобрать ошибки/u })).toBeNull();
    expect(screen.getByRole('button', { name: 'На главную (Enter)' }).dataset.action).toBe('primary');
    expect(s.root().querySelector('.btn-row .dim')).toBeNull();
    enter();
    expect(s.onHome).toHaveBeenCalledTimes(1);
  });

  it('a screen that cannot show the mistakes: «На главную» all the same', () => {
    const s = show(view(USUAL), false);
    expect(screen.getByRole('button', { name: 'На главную (Enter)' })).toBeTruthy();
    enter();
    expect(s.onHome).toHaveBeenCalledTimes(1);
  });

  it('«Подробнее» is folded, its rows inside; Enter on it opens it and leaves the page', () => {
    const v = view(USUAL, { score: 24, at: '2026-11-20T10:00:00' });
    const s = show(v);
    const more = s.root().querySelector('details');
    expect(more?.open).toBe(false);
    expect(more?.querySelector('summary')?.textContent).toBe('Подробнеепо видам заданий, время, прошлый раз');
    expect([...(more?.querySelectorAll('.kv') ?? [])].map((li) => li.textContent)).toEqual(v.details.map((d) => `${d.label}: ${d.value}`));
    enter(more?.querySelector('summary') as HTMLElement);
    expect(s.onMistakes).not.toHaveBeenCalled();
  });

  it('a result that was not saved says so above the button', () => {
    const s = show(view(USUAL, null, true));
    const line = screen.getByText(NOT_SAVED_LINE);
    expect(NOT_SAVED_LINE).toBe('Результат не сохранён: в «Результатах» его не будет.');
    expect(line.compareDocumentPosition(s.root().querySelector('.btn-row') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const saved = show(view(USUAL));
    expect(saved.root().textContent).not.toContain(NOT_SAVED_LINE);
  });
});
