import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Keypad from './Keypad';

/** The keypad of a number answer (phone spec §4.8): its four rows, a `data-key` on every key, «Стереть» and its long press. */

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const keyOf = (k: string): HTMLButtonElement => {
  const el = document.querySelector<HTMLButtonElement>(`[data-key="${k}"]`);
  if (el === null) throw new Error(`no key ${k}`);
  return el;
};

describe('Keypad (phone spec §4.8)', () => {
  it('the rows of §4.8, every key a button with data-key; no key badge, no keyboard key name', () => {
    render(<Keypad disabled={false} onKey={vi.fn()} />);
    const rows = [...document.querySelectorAll('.keypad-row')].map((row) => [...row.querySelectorAll('button')].map((b) => b.dataset.key));
    expect(rows).toEqual([
      ['1', '2', '3', '-'],
      ['4', '5', '6', '/'],
      ['7', '8', '9', ' '],
      [',', '0', 'erase'],
    ]);
    expect([...document.querySelectorAll('.keypad button')].map((b) => b.textContent)).toEqual(['1', '2', '3', '−', '4', '5', '6', '/', '7', '8', '9', 'пробел', ',', '0', 'Стереть']);
    expect(screen.getByRole('button', { name: 'минус' })).toBe(keyOf('-'));
    expect(screen.getByRole('button', { name: 'запятая' })).toBe(keyOf(','));
    expect(screen.getByRole('button', { name: 'Стереть' })).toBe(keyOf('erase'));
    expect(document.querySelectorAll('kbd')).toHaveLength(0);
    expect(keyOf('erase').classList.contains('is-wide')).toBe(true);
  });

  it('a tap gives its key', () => {
    const onKey = vi.fn();
    render(<Keypad disabled={false} onKey={onKey} />);
    for (const k of ['7', '/', ' ', '-', ',']) fireEvent.click(keyOf(k));
    expect(onKey.mock.calls.map((c) => c[0] as string)).toEqual(['7', '/', ' ', '-', ',']);
  });

  it('«Стереть»: a short press erases a sign; held 500 ms it clears the field, once, and its click does not erase', () => {
    const onKey = vi.fn();
    render(<Keypad disabled={false} onKey={onKey} />);
    const erase = keyOf('erase');
    fireEvent.pointerDown(erase);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.pointerUp(erase);
    fireEvent.click(erase);
    expect(onKey.mock.calls.map((c) => c[0] as string)).toEqual(['erase']);

    fireEvent.pointerDown(erase);
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(onKey).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onKey.mock.calls.map((c) => c[0] as string)).toEqual(['erase', 'clear']);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.pointerUp(erase);
    fireEvent.click(erase);
    expect(onKey.mock.calls.map((c) => c[0] as string)).toEqual(['erase', 'clear']);

    // A finger that slides off the key does not clear.
    fireEvent.pointerDown(erase);
    fireEvent.pointerLeave(erase);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onKey).toHaveBeenCalledTimes(2);
  });

  it('a long press does not open the menu of the page; a press never takes the focus from the field', () => {
    render(<Keypad disabled={false} onKey={vi.fn()} />);
    expect(fireEvent.contextMenu(keyOf('erase'))).toBe(false);
    expect(fireEvent.mouseDown(keyOf('5'))).toBe(false);
  });

  it('switched off: every key off, a long press clears nothing', () => {
    const onKey = vi.fn();
    render(<Keypad disabled onKey={onKey} />);
    expect([...document.querySelectorAll('.keypad button')].every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.pointerDown(keyOf('erase'));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onKey).not.toHaveBeenCalled();
  });

  it('unmounted while held: the long press never fires', () => {
    const onKey = vi.fn();
    const { unmount } = render(<Keypad disabled={false} onKey={onKey} />);
    fireEvent.pointerDown(keyOf('erase'));
    unmount();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onKey).not.toHaveBeenCalled();
  });
});
