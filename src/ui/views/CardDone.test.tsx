import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CardDoneView } from '../../session/wording/cardDone';
import { nextTask } from '../../testing/domFakes';
import CardDone from './CardDone';

/** The end of «Реакция и внимание» as cardDoneView writes it (§7.9). */
const VIEW: CardDoneView = {
  who: 'Реакция и внимание · 27 ноября',
  title: 'Готово · 15 минут',
  world: 'device',
  rows: [
    { name: 'Разминка', verdict: 'Как обычно' },
    { name: 'Реакция с выбором', verdict: 'Лучше обычного' },
    { name: 'Нажать или удержаться', verdict: 'Слабее обычного' },
    { name: 'Память', verdict: 'Первый результат' },
  ],
  tip: 'Нажать или удержаться. Сегодня медленнее обычного. Так бывает — работай спокойно и точно.',
  otherCardLine: 'Ещё не сделано: „Счёт и логика“ — можно в любое время.',
};

describe('CardDone', () => {
  it('draws the line above, the heading, one row per result in two columns, the tip, «На главную» and the other card', () => {
    const { container } = render(<CardDone view={VIEW} onHome={vi.fn()} />);
    expect(container.querySelector('.card-done-who')?.textContent).toBe('Реакция и внимание · 27 ноября');
    expect(screen.getByRole('heading', { name: 'Готово · 15 минут' })).toBeTruthy();
    const rows = within(screen.getByRole('list', { name: 'Результаты' })).getAllByRole('listitem');
    expect(rows.map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ['Разминка', 'Как обычно'],
      ['Реакция с выбором', 'Лучше обычного'],
      ['Нажать или удержаться', 'Слабее обычного'],
      ['Память', 'Первый результат'],
    ]);
    expect(screen.getByText(VIEW.tip)).toBeTruthy();
    // The line about the other card stands under the button.
    const home = screen.getByRole('button', { name: 'На главную (Enter)' });
    const other = screen.getByText(VIEW.otherCardLine ?? '');
    expect(home.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no line about the other card once it is done', () => {
    const { container } = render(<CardDone view={{ ...VIEW, otherCardLine: null }} onHome={vi.fn()} />);
    expect(container.textContent).not.toContain('Ещё не сделано');
  });

  it('carries the e2e hooks: data-screen="done" on the root, «На главную» the main action (spec §8.14)', () => {
    const { container } = render(<CardDone view={VIEW} onHome={vi.fn()} />);
    expect(container.firstElementChild?.getAttribute('data-screen')).toBe('done');
    const home = screen.getByRole('button', { name: 'На главную (Enter)' });
    expect(home.getAttribute('data-action')).toBe('primary');
    expect(home.querySelector('kbd')?.textContent).toBe('Enter');
  });

  it('opens with the focus on the heading: the rows are read first, Tab reaches the button', () => {
    render(<CardDone view={VIEW} onHome={vi.fn()} />);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Готово · 15 минут' }));
  });

  it('two columns on the device panel: the name on the left, the verdict on the right (mockup frame 7, spec §7.9)', () => {
    const { container } = render(<CardDone view={VIEW} onHome={vi.fn()} />);
    expect(container.firstElementChild?.classList.contains('panel')).toBe(true);
    const rows = within(screen.getByRole('list', { name: 'Результаты' })).getAllByRole('listitem');
    expect(rows.map((r) => r.lastElementChild?.className)).toEqual(Array(4).fill('day-verdict'));
    expect(rows.map((r) => r.textContent)).toEqual(['Разминка Как обычно', 'Реакция с выбором Лучше обычного', 'Нажать или удержаться Слабее обычного', 'Память Первый результат']);
  });

  it('in the notebook the end of the card stands on the result page, the verdicts on the right (mockup frame 7)', () => {
    const view: CardDoneView = {
      ...VIEW,
      who: 'Счёт и логика · 27 ноября',
      world: 'paper',
      rows: [
        { name: 'Устный счёт', verdict: 'Лучше обычного' },
        { name: 'Задачи', verdict: 'Слабее обычного' },
      ],
    };
    const { container } = render(<CardDone view={view} onHome={vi.fn()} />);
    const page = container.firstElementChild;
    expect(page?.classList.contains('page')).toBe(true);
    expect(page?.classList.contains('panel')).toBe(false);
    expect(page?.getAttribute('data-screen')).toBe('done');
    const rows = within(screen.getByRole('list', { name: 'Результаты' })).getAllByRole('listitem');
    expect(rows.map((r) => [...r.children].map((c) => [c.className, c.textContent]))).toEqual([
      [
        ['', 'Устный счёт'],
        ['day-verdict', 'Лучше обычного'],
      ],
      [
        ['', 'Задачи'],
        ['day-verdict', 'Слабее обычного'],
      ],
    ]);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Готово · 15 минут' }));
  });

  it('Enter goes home once; repeats and the key that opened the screen do not; so does the button', async () => {
    const onHome = vi.fn();
    render(<CardDone view={VIEW} onHome={onHome} />);
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    await nextTask();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', repeat: true });
    expect(onHome).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onHome).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'На главную (Enter)' }));
    expect(onHome).toHaveBeenCalledTimes(2);
    expect(fireEvent.keyDown(screen.getByRole('button', { name: 'На главную (Enter)' }), { key: 'Enter', code: 'Enter', repeat: true })).toBe(false);
  });
});
