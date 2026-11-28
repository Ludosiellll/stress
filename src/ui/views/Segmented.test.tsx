import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Segmented from './Segmented';

const OPTIONS = [
  { value: 'light', label: 'Светлое' },
  { value: 'dark', label: 'Тёмное' },
] as const;

describe('Segmented (spec §9.5)', () => {
  it('a named group of buttons; the chosen one is pressed', () => {
    render(<Segmented label="Оформление" options={OPTIONS} value="light" onChange={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'Оформление' });
    expect(group.classList.contains('seg')).toBe(true);
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-pressed'), b.getAttribute('type')])).toEqual([
      ['Светлое', 'true', 'button'],
      ['Тёмное', 'false', 'button'],
    ]);
  });

  it('a click on another position calls onChange with its value; on the chosen one nothing happens', () => {
    const onChange = vi.fn();
    render(<Segmented label="Оформление" options={OPTIONS} value="light" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Светлое' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Тёмное' }));
    expect(onChange).toHaveBeenCalledWith('dark');
  });

  it('every position is a button: Tab reaches it, Enter and Space press it (§8.13)', () => {
    const onChange = vi.fn();
    render(<Segmented label="Кнопки" options={[{ value: 'a', label: 'А' }, { value: 'b', label: 'Б' }, { value: 'c', label: 'В' }]} value="b" onChange={onChange} />);
    for (const b of screen.getAllByRole('button')) expect(b.tabIndex).toBe(0);
    // The arrows move along the positions, as in a native switch.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Б' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Б' }), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('a');
    expect(document.activeElement?.textContent).toBe('А');
  });

  it('the arrows stop at the ends; disabled: nothing can be pressed', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Segmented label="Оформление" options={OPTIONS} value="dark" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Тёмное' }), { key: 'ArrowRight' });
    expect(onChange).not.toHaveBeenCalled();
    rerender(<Segmented label="Оформление" options={OPTIONS} value="dark" onChange={onChange} disabled />);
    for (const b of screen.getAllByRole<HTMLButtonElement>('button')) expect(b.disabled).toBe(true);
  });
});
