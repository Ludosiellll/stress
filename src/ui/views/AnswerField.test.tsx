import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NBSP } from '../../engine/text';
import type { AnswerSpec } from '../../modules/tasks/types';
import AnswerField from './AnswerField';

const number = (unitLabel: string | null): AnswerSpec => ({
  kind: 'number',
  value: { n: 4, d: 1 },
  forms: ['integer', 'decimal', 'fraction', 'mixed'],
  reduced: false,
  display: 'integer',
  places: null,
  unitLabel,
});
const LETTER: AnswerSpec = { kind: 'letter', position: 7 };

const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Ответ' });

function type(value: string): void {
  fireEvent.change(field(), { target: { value } });
}

describe('AnswerField', () => {
  it('«Ответ», the field and its unit right after it, as printed (Р5); the field has the focus', () => {
    const { container } = render(<AnswerField spec={number('руб.')} hint={null} disabled={false} onSubmit={vi.fn()} />);
    const row = container.querySelector('.answer');
    expect([...(row?.children ?? [])].map((el) => [el.tagName.toLowerCase(), el.textContent])).toEqual([
      ['label', 'Ответ'],
      ['input', ''],
      ['span', 'руб.'],
    ]);
    expect(document.activeElement).toBe(field());
  });

  it('stops typing at 32 characters, the length of a stored answer (U-R44 a)', () => {
    render(<AnswerField spec={number(null)} hint={null} disabled={false} onSubmit={vi.fn()} />);
    expect(field().maxLength).toBe(32);
  });

  it('opens with the answer given before, when there is one (a task of the test opened again, §5.3)', () => {
    const onSubmit = vi.fn();
    render(<AnswerField spec={number('ч')} hint={null} disabled={false} onSubmit={onSubmit} initial="12,5" />);
    expect(field().value).toBe('12,5');
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('12,5');
  });

  it('no unit: nothing after the field', () => {
    const { container } = render(<AnswerField spec={number(null)} hint={null} disabled={false} onSubmit={vi.fn()} />);
    expect(container.querySelector('.unit')).toBeNull();
  });

  it('Enter gives what was typed, as typed; a repeat does not', () => {
    const onSubmit = vi.fn();
    render(<AnswerField spec={number('ч')} hint={null} disabled={false} onSubmit={onSubmit} />);
    type(' 1 3/4');
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter', repeat: true });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith(' 1 3/4');
  });

  it('with «%» as the unit a percent sign at the end may be typed', () => {
    const onSubmit = vi.fn();
    render(<AnswerField spec={number('%')} hint={null} disabled={false} onSubmit={onSubmit} />);
    type('12,5 %');
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('12,5 %');
    expect(screen.getByText('%').className).toBe('unit');
  });

  it('the hint stands under the field, in a row that is always there and is read out when it changes', () => {
    const { container, rerender } = render(<AnswerField spec={number(null)} hint={null} disabled={false} onSubmit={vi.fn()} />);
    const row = container.querySelector('.sheet-hint');
    expect(row?.textContent).toBe('');
    expect(row?.getAttribute('aria-live')).toBe('polite');
    rerender(<AnswerField spec={number(null)} hint="Сократи дробь до конца." disabled={false} onSubmit={vi.fn()} />);
    expect(container.querySelector('.sheet-hint')?.textContent).toBe('Сократи дробь до конца.');
    expect(container.querySelector('.answer')?.nextElementSibling).toBe(container.querySelector('.sheet-hint'));
    expect(field().getAttribute('aria-describedby')).toBe(container.querySelector('.sheet-hint')?.id);
  });

  it('a mixed number in a hint keeps together', () => {
    const { container } = render(<AnswerField spec={number(null)} hint="Выдели целую часть, например 1 3/4." disabled={false} onSubmit={vi.fn()} />);
    expect(container.querySelector('.sheet-hint')?.textContent).toBe(`Выдели целую часть, например 1${NBSP}3/4.`);
  });

  it('a letter: the key of the letter on any keyboard writes it, in capitals', () => {
    const onSubmit = vi.fn();
    render(<AnswerField spec={LETTER} hint={null} disabled={false} onSubmit={onSubmit} />);
    fireEvent.keyDown(field(), { key: 'f', code: 'KeyA' });
    expect(field().value).toBe('Ф');
    fireEvent.keyDown(field(), { key: 'ж', code: 'Semicolon' });
    expect(field().value).toBe('Ж');
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('Ж');
  });

  it('disabled: locked, Enter gives nothing', () => {
    const onSubmit = vi.fn();
    render(<AnswerField spec={number(null)} hint={null} disabled onSubmit={onSubmit} />);
    expect(field().disabled).toBe(true);
    fireEvent.keyDown(field(), { key: 'Enter', code: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
