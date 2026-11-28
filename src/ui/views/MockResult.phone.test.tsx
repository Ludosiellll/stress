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
import { ProfileContext } from '../profile';
import MockResult from './MockResult';

/**
 * The result of the test on the phone (phone spec §4.13; mockup a-mock-result): one column, the scale of five parts with
 * the labels of the frame («до 13» … «30+») and the accessible name of the laptop, the tip of rule 1 with «Пропустить»,
 * the counts by the button, the line about the figures; «Разобрать ошибки» or «На главную».
 */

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

const AT = new Date(2026, 10, 28, 12, 0).toISOString();
/** 27 right, 13 wrong, 10 without an answer (rule 1 holds). */
const USUAL = (i: number): MockKind => (i < 27 ? 'right' : i < 40 ? 'wrong' : 'none');
const ALL_RIGHT = (): MockKind => 'right';

function view(kinds: (i: number) => MockKind, notSaved = false): MockResultView {
  return mockResultView(mockResult({ items: TASKS, answers: mockAnswers(TASKS, kinds), usedMs: 754_000, limitMs: 900_000, previous: { score: 24, at: '2026-11-21T10:00:00' }, at: AT }), {
    notSaved,
    profile: 'mobile',
  });
}

function show(v: MockResultView, phone = true) {
  const onMistakes = vi.fn();
  const onHome = vi.fn();
  const result = <MockResult view={v} onMistakes={onMistakes} onHome={onHome} />;
  const { container } = render(phone ? <ProfileContext.Provider value="mobile">{result}</ProfileContext.Provider> : result);
  act(() => {
    vi.advanceTimersByTime(0);
  });
  return { onMistakes, onHome, root: () => container.querySelector('[data-screen="mock-result"]') as HTMLElement };
}

describe('MockResult on the phone (§4.13)', () => {
  it('the scale: five parts labelled as in the frame, the score in its part, the goal, the accessible name of the laptop', () => {
    const s = show(view(USUAL));
    const scale = screen.getByRole('img', { name: 'Уровень: выше среднего, 27 баллов. Цель — 25 и больше.' });
    expect([...scale.querySelectorAll('.lvl')].map((l) => l.textContent)).toEqual(['до 13', '14–18', '19–24', '2725–29', '30+']);
    expect(scale.querySelector('.lvl.is-on i')?.textContent).toBe('27');
    expect(scale.querySelector('.goal')?.textContent).toBe('цель — 25 и больше');
    expect(s.root().querySelector('.keyline')?.textContent).toBe('27 из 50 · в прошлый раз 24');
  });

  it('the tips: rule 1 names «Пропустить»; «Разобрать ошибки» with the counts by it; the line about the figures', () => {
    const s = show(view(USUAL));
    const tips = [...s.root().querySelectorAll('.dash li')].map((l) => l.textContent);
    expect(tips).toContain('Не задерживайся: если за полминуты решения нет — нажми „Пропустить“ и иди дальше. Вернёшься в конце.');
    const main = s.root().querySelector('[data-action="primary"]') as HTMLButtonElement;
    expect(main.textContent).toContain('Разобрать ошибки');
    expect(main.closest('.btn-row')?.querySelector('.dim')?.textContent).toBe('13 неверных, 10 без ответа');
    expect(s.root().querySelector('.figures')?.textContent).toBe(FIGURES_NOTE);
    fireEvent.click(main);
    expect(s.onMistakes).toHaveBeenCalledTimes(1);
  });

  it('no mistakes: «На главную»; a result not saved says so', () => {
    const s = show(view(ALL_RIGHT, true));
    const main = s.root().querySelector('[data-action="primary"]') as HTMLButtonElement;
    expect(main.textContent).toContain('На главную');
    expect(s.root().textContent).toContain(NOT_SAVED_LINE);
    fireEvent.click(main);
    expect(s.onHome).toHaveBeenCalledTimes(1);
  });

  it('without a provider: the laptop’s scale, the word and the range in each part', () => {
    show(view(USUAL), false);
    const scale = screen.getByRole('img', { name: 'Уровень: выше среднего, 27 баллов. Цель — 25 и больше.' });
    expect(scale.querySelectorAll('.lvl-name')).toHaveLength(5);
    expect(scale.querySelector('.lvl:last-child small')?.textContent).toBe('30 и больше');
  });
});
