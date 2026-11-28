import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import KeyCaps from './KeyCaps';

const COLOURS = [
  { key: 'F', meaning: 'красный круг' },
  { key: 'J', meaning: 'зелёный круг' },
];

const items = (): HTMLElement[] => within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem');

describe('KeyCaps (spec §8.4, §9.5; mockup frame 11)', () => {
  it('with meanings: a line per key, «{клавиша} — {значение}», the dash an element of its own', () => {
    render(<KeyCaps keys={COLOURS} note={null} />);
    const lines = items();
    expect(lines.map((li) => li.textContent)).toEqual(['F — красный круг', 'J — зелёный круг']);
    expect(lines.map((li) => [...li.children].map((c) => [c.tagName, c.textContent]))).toEqual([
      [['KBD', 'F'], ['I', '—'], ['SPAN', 'красный круг']],
      [['KBD', 'J'], ['I', '—'], ['SPAN', 'зелёный круг']],
    ]);
    expect(screen.getByRole('list', { name: 'Клавиши' }).classList.contains('is-row')).toBe(false);
  });

  it('without meanings: the keys alone, in one row', () => {
    render(<KeyCaps keys={[{ key: '←', meaning: null }, { key: '→', meaning: null }]} note={null} />);
    expect(items().map((li) => li.textContent)).toEqual(['←', '→']);
    expect(screen.getByRole('list', { name: 'Клавиши' }).classList.contains('is-row')).toBe(true);
    expect(document.querySelector('i')).toBeNull();
  });

  it('one key without a meaning among keys with one: every key keeps its line, the dash only where there is a meaning', () => {
    render(<KeyCaps keys={[COLOURS[0] ?? { key: '', meaning: null }, { key: 'J', meaning: null }]} note={null} />);
    expect(items().map((li) => li.textContent)).toEqual(['F — красный круг', 'J']);
    expect(screen.getByRole('list', { name: 'Клавиши' }).classList.contains('is-row')).toBe(false);
  });

  it('four keys with meanings: two columns; five or six: three, so six keys fit the window', () => {
    const keys = (n: number): { key: string; meaning: string }[] => ['S', 'D', 'F', 'J', 'K', 'L'].slice(0, n).map((key) => ({ key, meaning: 'круг' }));
    const layout = (n: number): string => {
      const { unmount } = render(<KeyCaps keys={keys(n)} note={null} />);
      const list = screen.getByRole('list', { name: 'Клавиши' });
      const name = ['is-two', 'is-three'].find((c) => list.classList.contains(c)) ?? 'one';
      unmount();
      return name;
    };
    expect([3, 4, 5, 6].map(layout)).toEqual(['one', 'is-two', 'is-three', 'is-three']);
  });

  it('a word on a key («Пробел», «левая кнопка») gets the wide cap', () => {
    render(<KeyCaps keys={[{ key: 'Пробел', meaning: null }, { key: 'F', meaning: null }]} note={null} />);
    expect(items().map((li) => li.querySelector('kbd')?.classList.contains('is-word'))).toEqual([true, false]);
  });

  it('the note: a line under the keys; alone when the keys are described by it', () => {
    const { unmount } = render(<KeyCaps keys={COLOURS} note="Мышь" />);
    const note = screen.getByText('Мышь');
    expect(screen.getByRole('list', { name: 'Клавиши' }).compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    const alone = render(<KeyCaps keys={[]} note="Цифры, Backspace, Enter" />);
    expect(screen.queryByRole('list')).toBeNull();
    expect(alone.container.textContent).toBe('Цифры, Backspace, Enter');
  });

  it('no keys and no note: nothing', () => {
    const { container } = render(<KeyCaps keys={[]} note={null} />);
    expect(container.innerHTML).toBe('');
  });
});
