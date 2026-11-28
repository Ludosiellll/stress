import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CountRow from './CountRow';

/** The answer of «Внимание к деталям» on the phone (phone spec §4.7, M-R17, D10): a row of buttons «0»…«N», the chosen one ringed. */

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('[data-count]')];

describe('CountRow (phone spec §4.7)', () => {
  it('N pairs: N + 1 buttons «0»…«N», data-count, the chosen one pressed', () => {
    render(<CountRow pairs={6} chosen={4} disabled={false} onChoose={vi.fn()} />);
    expect(buttons().map((b) => b.textContent)).toEqual(['0', '1', '2', '3', '4', '5', '6']);
    expect(buttons().map((b) => b.dataset.count)).toEqual(['0', '1', '2', '3', '4', '5', '6']);
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false', 'true', 'false', 'false']);
    expect(document.querySelector('.count-row')?.getAttribute('data-n')).toBe('7');
  });

  it('a tap gives its number; nothing chosen: none pressed', () => {
    const onChoose = vi.fn();
    render(<CountRow pairs={8} chosen={null} disabled={false} onChoose={onChoose} />);
    expect(buttons()).toHaveLength(9);
    expect(buttons().some((b) => b.getAttribute('aria-pressed') === 'true')).toBe(false);
    fireEvent.click(buttons()[8] as HTMLButtonElement);
    fireEvent.click(buttons()[0] as HTMLButtonElement);
    expect(onChoose.mock.calls).toEqual([[8], [0]]);
  });

  it('an outer keyboard: a digit up to N chooses it; a larger one, or one with Ctrl, does not', () => {
    const onChoose = vi.fn();
    render(<CountRow pairs={5} chosen={null} disabled={false} onChoose={onChoose} />);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    fireEvent.keyDown(window, { key: '3', code: 'Digit3' });
    fireEvent.keyDown(window, { key: '7', code: 'Digit7' });
    fireEvent.keyDown(window, { key: '2', code: 'Digit2', ctrlKey: true });
    expect(onChoose.mock.calls).toEqual([[3]]);
  });

  it('switched off: every button off, no key chooses', () => {
    const onChoose = vi.fn();
    render(<CountRow pairs={4} chosen={2} disabled onChoose={onChoose} />);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(buttons().every((b) => b.disabled)).toBe(true);
    fireEvent.keyDown(window, { key: '1', code: 'Digit1' });
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('a press never takes the focus', () => {
    render(<CountRow pairs={4} chosen={null} disabled={false} onChoose={vi.fn()} />);
    expect(fireEvent.mouseDown(buttons()[1] as HTMLButtonElement)).toBe(false);
  });
});
