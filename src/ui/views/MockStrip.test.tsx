import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MockCell } from '../../session/wording/mock';
import MockStrip from './MockStrip';

const cellsOf = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.strip-cell')];
const fifty = (f: (i: number) => MockCell = () => 'blank'): MockCell[] => Array.from({ length: 50 }, (_, i) => f(i));

describe('MockStrip (spec §5.3, §9.5, §9.7 p. 7)', () => {
  it('fifty numbered cells in two rows of 25; twelve under the e2e scale in one row', () => {
    const { unmount } = render(<MockStrip cells={fifty()} current={0} onGo={vi.fn()} />);
    expect(cellsOf().map((c) => c.textContent)).toEqual(Array.from({ length: 50 }, (_, i) => String(i + 1)));
    const rows = [...document.querySelectorAll('.strip-row')];
    expect(rows.map((r) => r.querySelectorAll('.strip-cell').length)).toEqual([25, 25]);
    unmount();
    render(<MockStrip cells={Array.from({ length: 12 }, (): MockCell => 'blank')} current={0} onGo={vi.fn()} />);
    expect([...document.querySelectorAll('.strip-row')].map((r) => r.querySelectorAll('.strip-cell').length)).toEqual([12]);
  });

  it('a cell is empty, dotted, filled or ringed: by its shape, named for a screen reader', () => {
    render(<MockStrip cells={fifty((i) => (i === 1 ? 'skipped' : i === 2 ? 'answered' : 'blank'))} current={3} onGo={vi.fn()} />);
    const [first, second, third, fourth] = cellsOf();
    expect([first, second, third, fourth].map((c) => c?.dataset.state)).toEqual(['blank', 'skipped', 'answered', 'blank']);
    expect(second?.querySelector('.strip-dot')).not.toBeNull();
    expect(first?.querySelector('.strip-dot')).toBeNull();
    expect(third?.querySelector('.strip-dot')).toBeNull();
    expect(fourth?.getAttribute('aria-current')).toBe('step');
    expect(cellsOf().filter((c) => c.getAttribute('aria-current') !== null)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Задание 2: пропущено, вернуться' })).toBe(second);
    expect(screen.getByRole('button', { name: 'Задание 3: есть ответ' })).toBe(third);
    expect(screen.getByRole('button', { name: 'Задание 1: не открывалось' })).toBe(first);
    expect(screen.getByRole('list', { name: 'Задания теста' })).toBeTruthy();
  });

  it('a click on a cell goes to its task; Tab passes the strip by (the keys ↑ ↓ move between tasks)', () => {
    const onGo = vi.fn();
    render(<MockStrip cells={fifty()} current={0} onGo={onGo} />);
    fireEvent.click(cellsOf()[29] as HTMLButtonElement);
    expect(onGo).toHaveBeenCalledWith(29);
    expect(cellsOf().every((c) => c.tabIndex === -1)).toBe(true);
  });

  it('a pointer click leaves no focus on the cell: the keys stay with the task', () => {
    render(<MockStrip cells={fifty()} current={0} onGo={vi.fn()} />);
    const cell = cellsOf()[4] as HTMLButtonElement;
    cell.focus();
    fireEvent.click(cell, { detail: 1 });
    expect(document.activeElement).not.toBe(cell);
  });
});
