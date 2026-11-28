import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ResultCardView } from '../../session/wording/result';
import { nextTask } from '../../testing/domFakes';
import ResultCard from './ResultCard';

/** A card of «Реакция с выбором» as resultCard writes it (§7.1): every line, a flag and the rows of «Подробнее». */
const VIEW: ResultCardView = {
  title: 'Реакция с выбором',
  world: 'device',
  verdict: 'better',
  verdictText: 'Лучше обычного',
  keyLine: '286 мс · обычно 301 мс',
  tip: '2 раза нажал не ту клавишу. Лучше чуть медленнее, но точно.',
  difficulty: 'Дальше будет чуть сложнее.',
  flag: 'Первые тренировки: сложность подбирается и меняется быстро.',
  details: [
    { label: 'Скорость', value: '286 мс' },
    { label: 'Верных нажатий', value: '57 из 60' },
    { label: '', value: 'Сегодня другие кнопки — первые нажатия обычно медленнее.' },
  ],
  mistakes: [],
};

/** A card of a set with two mistakes (their contents do not matter here). */
const MISTAKE = { prompt: { text: '2 + 2' }, given: '5', right: '4', solution: [], column: null, flagRef: { pattern: 'm_add', seed: 1, targetD: 900, given: '5' } };
const WITH_MISTAKES = { ...VIEW, mistakes: [MISTAKE, MISTAKE] } as unknown as ResultCardView;

/** A card with nothing counted: no number, no tip, no difficulty, no rows. */
const EMPTY: ResultCardView = { ...VIEW, verdict: null, verdictText: 'Без оценки', keyLine: null, tip: null, difficulty: null, flag: null, details: [] };

const card = (over: Partial<Parameters<typeof ResultCard>[0]> = {}): ReturnType<typeof render> =>
  render(<ResultCard exercise="szmr" view={VIEW} primaryLabel="Дальше" busy={false} onContinue={vi.fn()} {...over} />);

describe('ResultCard', () => {
  it('draws the card in the order of §7.1: name, verdict, number, tip, difficulty, flag, the button, «Подробнее»', () => {
    const { container } = card();
    expect(screen.getByRole('heading', { name: 'Реакция с выбором' })).toBeTruthy();
    const texts = [...container.querySelectorAll('p')].map((p) => p.textContent);
    expect(texts).toEqual([
      'Лучше обычного',
      '286 мс · обычно 301 мс',
      '2 раза нажал не ту клавишу. Лучше чуть медленнее, но точно.',
      'Дальше будет чуть сложнее.',
      'Первые тренировки: сложность подбирается и меняется быстро.',
    ]);
    const details = container.querySelector('details');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toBe('Подробнее');
    // The button comes before «Подробнее».
    const button = screen.getByRole('button', { name: 'Дальше (Enter)' });
    expect(button.compareDocumentPosition(details as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('«Подробнее»: «подпись: значение» per row, a row without a label is its value alone', () => {
    card();
    const rows = within(screen.getByRole('list', { name: 'Подробнее' })).getAllByRole('listitem');
    expect(rows.map((li) => li.textContent)).toEqual(['Скорость: 286 мс', 'Верных нажатий: 57 из 60', 'Сегодня другие кнопки — первые нажатия обычно медленнее.']);
  });

  it('the number against its «обычно»: the second half an element of its own (drawn in --text-soft); without «обычно» none', () => {
    const { container, unmount } = card();
    const key = container.querySelector('.keyline');
    expect(key?.textContent).toBe('286 мс · обычно 301 мс');
    expect(key?.querySelector('span')?.textContent).toBe('· обычно 301 мс');
    expect(key?.firstChild?.textContent).toBe('286 мс ');
    unmount();
    const first = card({ view: { ...VIEW, keyLine: '286 мс' } });
    expect(first.container.querySelector('.keyline')?.textContent).toBe('286 мс');
    expect(first.container.querySelector('.keyline span')).toBeNull();
  });

  it('everything stands on one panel: the flag on the same card as the number (spec §7.1, mockup frame 13)', () => {
    const { container } = card();
    const panel = container.querySelector('.panel');
    expect(panel).not.toBeNull();
    expect(screen.getByText(VIEW.flag ?? '').closest('.panel')).toBe(panel);
    expect(container.querySelector('.keyline')?.closest('.panel')).toBe(panel);
    expect(container.querySelector('details')?.closest('.panel')).toBe(panel);
  });

  it('a card without a number: the name, «Без оценки», the button; no «Подробнее» without a row', () => {
    const { container } = card({ view: EMPTY });
    expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Без оценки']);
    expect(container.querySelector('details')).toBeNull();
  });

  it('carries the e2e hooks: data-screen, data-exercise and data-verdict on the root (none without a verdict), the main action (spec §8.14)', () => {
    const { container, unmount } = card();
    const root = container.firstElementChild;
    expect([root?.getAttribute('data-screen'), root?.getAttribute('data-exercise'), root?.getAttribute('data-verdict')]).toEqual(['result', 'szmr', 'better']);
    const next = screen.getByRole('button', { name: 'Дальше (Enter)' });
    expect(next.getAttribute('data-action')).toBe('primary');
    expect(next.querySelector('kbd')?.textContent).toBe('Enter');
    expect(document.activeElement).toBe(next);
    unmount();
    const empty = card({ exercise: 'memory', view: EMPTY });
    expect(empty.container.firstElementChild?.getAttribute('data-verdict')).toBe('none');
    expect(empty.container.firstElementChild?.getAttribute('data-exercise')).toBe('memory');
  });

  it('the last result of a free session: «Готово — Enter» (§7.9)', () => {
    card({ primaryLabel: 'Готово' });
    expect(screen.getByRole('button', { name: 'Готово (Enter)' }).textContent).toBe('Готово Enter');
  });

  it('Enter goes on once; repeats, the key that opened the screen and a busy screen do not', async () => {
    const onContinue = vi.fn();
    const { rerender } = card({ onContinue });
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    await nextTask();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', repeat: true });
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(onContinue).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onContinue).toHaveBeenCalledTimes(1);
    rerender(<ResultCard exercise="szmr" view={VIEW} primaryLabel="Дальше" busy onContinue={onContinue} />);
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Дальше (Enter)' }).disabled).toBe(true);
  });

  it('Enter on another button does not press the main one (fromControl)', async () => {
    const onContinue = vi.fn();
    card({ onContinue, view: WITH_MISTAKES, onMistakes: vi.fn() });
    await nextTask();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Ошибки (2)' }), { key: 'Enter', code: 'Enter' });
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('Enter on «Подробнее» opens it, as a browser does, and does not leave the card (fromControl)', async () => {
    const onContinue = vi.fn();
    const { container } = card({ onContinue });
    await nextTask();
    const summary = container.querySelector('summary') as HTMLElement;
    summary.focus();
    // The default of Enter on a focused <summary> toggles its <details>: the card must not take the key.
    expect(fireEvent.keyDown(summary, { key: 'Enter', code: 'Enter' })).toBe(true);
    expect(onContinue).not.toHaveBeenCalled();
    fireEvent.click(summary);
    expect(container.querySelector('details')?.open).toBe(true);
    expect(onContinue).not.toHaveBeenCalled();
    // And closes it the same way.
    expect(fireEvent.keyDown(summary, { key: 'Enter', code: 'Enter' })).toBe(true);
    fireEvent.click(summary);
    expect(container.querySelector('details')?.open).toBe(false);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('the button goes on too; a held Enter on it does not press it again', () => {
    const onContinue = vi.fn();
    card({ onContinue });
    const next = screen.getByRole('button', { name: 'Дальше (Enter)' });
    fireEvent.click(next);
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(next, { key: 'Enter', code: 'Enter', repeat: true })).toBe(false);
  });

  it('in the notebook the card stands on the result page — the margin line, the verdict in the hand —, on the device on the panel (§9.1, §9.4, §9.5)', () => {
    const paper = card({ exercise: 'percent', view: { ...VIEW, title: 'Проценты и дроби', world: 'paper', keyLine: 'Верно 8 из 10 · обычно 7' } });
    const page = paper.container.firstElementChild;
    expect(page?.classList.contains('page')).toBe(true);
    expect(page?.classList.contains('panel')).toBe(false);
    expect(page?.getAttribute('data-screen')).toBe('result');
    expect(paper.container.querySelector('.verdict')?.closest('.page')).toBe(page);
    expect(paper.container.querySelector('.keyline span')?.textContent).toBe('· обычно 7');
    paper.unmount();
    const device = card();
    expect(device.container.firstElementChild?.classList.contains('panel')).toBe(true);
    expect(device.container.querySelector('.page')).toBeNull();
  });

  it('«Ошибки (n)» next to the main button when the card has mistakes and the screen can show them (§7.1, §8.8)', () => {
    const onMistakes = vi.fn();
    const { unmount } = card({ view: WITH_MISTAKES, onMistakes });
    const second = screen.getByRole('button', { name: 'Ошибки (2)' });
    expect(second.getAttribute('data-action')).toBe('secondary');
    fireEvent.click(second);
    expect(onMistakes).toHaveBeenCalledTimes(1);
    unmount();
    // No mistakes, or no way to show them: no button.
    const plain = card({ onMistakes });
    expect(screen.queryByRole('button', { name: /^Ошибки/ })).toBeNull();
    plain.unmount();
    card({ view: WITH_MISTAKES });
    expect(screen.queryByRole('button', { name: /^Ошибки/ })).toBeNull();
  });
});
