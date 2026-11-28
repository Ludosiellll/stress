import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { nextTask } from '../../testing/domFakes';
import Rest from './Rest';

describe('Rest', () => {
  it('names the next part and says one line about the one just finished', () => {
    render(<Rest exercise="szmr" part={2} of={7} line="Ошибок: 3. Точность важнее скорости." busy={false} onContinue={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Часть 2 из 7' })).toBeTruthy();
    expect(screen.getByText('Ошибок: 3. Точность важнее скорости.')).toBeTruthy();
  });

  it('without a line: only the heading and the button', () => {
    const { container } = render(<Rest exercise="pzmr" part={3} of={3} line={null} busy={false} onContinue={vi.fn()} />);
    expect(container.querySelectorAll('p')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Часть 3 из 3' })).toBeTruthy();
  });

  it('carries the e2e hooks: data-screen, data-exercise, data-part and data-parts on the root, «Дальше» the main action (spec §8.14)', () => {
    const { container } = render(<Rest exercise="memory" part={2} of={5} line={null} busy={false} onContinue={vi.fn()} />);
    const root = container.firstElementChild;
    expect([root?.getAttribute('data-screen'), root?.getAttribute('data-exercise')]).toEqual(['rest', 'memory']);
    expect([root?.getAttribute('data-part'), root?.getAttribute('data-parts')]).toEqual(['2', '5']);
    const next = screen.getByRole('button', { name: 'Дальше (Enter)' });
    expect(next.getAttribute('data-action')).toBe('primary');
    expect(next.querySelector('kbd')?.textContent).toBe('Enter');
    expect(document.activeElement).toBe(next);
  });

  it('Enter goes on once; repeats, the key that opened the screen and a busy screen do not', async () => {
    const onContinue = vi.fn();
    const { rerender } = render(<Rest exercise="pzmr" part={2} of={3} line={null} busy={false} onContinue={onContinue} />);
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    await nextTask();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', repeat: true });
    fireEvent.keyDown(window, { key: 'Space', code: 'Space' });
    expect(onContinue).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onContinue).toHaveBeenCalledTimes(1);
    rerender(<Rest exercise="pzmr" part={2} of={3} line={null} busy onContinue={onContinue} />);
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Дальше (Enter)' }).disabled).toBe(true);
  });

  it('the button goes on too; a held Enter on it does not press it again', () => {
    const onContinue = vi.fn();
    render(<Rest exercise="pzmr" part={2} of={3} line={null} busy={false} onContinue={onContinue} />);
    const next = screen.getByRole('button', { name: 'Дальше (Enter)' });
    fireEvent.click(next);
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(next, { key: 'Enter', code: 'Enter', repeat: true })).toBe(false);
  });
});
