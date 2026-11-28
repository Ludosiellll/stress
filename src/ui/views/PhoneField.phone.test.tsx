import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AnswerSpec } from '../../modules/tasks/types';
import PhoneField from './PhoneField';

/**
 * The answer field of the phone (phone spec §4.8): a number is written on the keypad, so the field opens no system
 * keyboard (`inputmode="none"`); a letter opens it (`inputmode="text"`, capitals, «Готово»); the unit after the field,
 * the row of the hint under it; Enter (an outer keyboard, the system one's «Готово») gives the text.
 */

const KM: AnswerSpec = { kind: 'number', value: { n: 16, d: 1 }, forms: ['integer'], reduced: false, display: 'integer', places: null, unitLabel: 'км/ч' };
const PLAIN: AnswerSpec = { ...KM, unitLabel: null };
const LETTER: AnswerSpec = { kind: 'letter', position: 7 };

function show(spec: AnswerSpec, o: { value?: string; hint?: string | null; disabled?: boolean } = {}) {
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  render(<PhoneField spec={spec} value={o.value ?? ''} hint={o.hint ?? null} disabled={o.disabled ?? false} onChange={onChange} onSubmit={onSubmit} />);
  return { onChange, onSubmit, field: screen.getByRole<HTMLInputElement>('textbox', { name: 'Ответ' }) };
}

describe('PhoneField (phone spec §4.8)', () => {
  it('a number: input.field, inputmode none, the unit right after it, focused', () => {
    const { field } = show(KM, { value: '16' });
    expect(field.classList.contains('field')).toBe(true);
    expect(field.getAttribute('inputmode')).toBe('none');
    expect(field.value).toBe('16');
    expect(field.nextElementSibling?.textContent).toBe('км/ч');
    expect(field.nextElementSibling?.className).toBe('unit');
    expect(document.activeElement).toBe(field);
  });

  it('a number without a unit: nothing after the field', () => {
    const { field } = show(PLAIN);
    expect(field.nextElementSibling).toBeNull();
  });

  it('a letter: inputmode text, capitals, «done» on the system keyboard', () => {
    const { field } = show(LETTER);
    expect(field.getAttribute('inputmode')).toBe('text');
    expect(field.getAttribute('autocapitalize')).toBe('characters');
    expect(field.getAttribute('enterkeyhint')).toBe('done');
  });

  it('typing (an outer keyboard, the system one) gives the text, cut to 32 signs', () => {
    const { field, onChange } = show(LETTER);
    fireEvent.change(field, { target: { value: 'ж' } });
    expect(onChange).toHaveBeenLastCalledWith('ж');
    fireEvent.change(field, { target: { value: '1'.repeat(40) } });
    expect(onChange).toHaveBeenLastCalledWith('1'.repeat(32));
    expect(field.maxLength).toBe(32);
  });

  it('Enter gives the text as it is, once; a held Enter does not repeat; switched off it gives nothing', () => {
    const { field, onSubmit } = show(KM, { value: '2 1/3' });
    fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(field, { key: 'Enter', code: 'Enter', repeat: true });
    expect(onSubmit.mock.calls).toEqual([['2 1/3']]);
  });

  it('switched off (the answer is being checked, «Верно»): read only, Enter does nothing', () => {
    const { field, onSubmit } = show(KM, { value: '16', disabled: true });
    expect(field.readOnly).toBe(true);
    fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('the row of the hint is always there, the hint in it', () => {
    show(KM);
    const hint = document.querySelector('.sheet-hint');
    expect(hint?.textContent).toBe('');
    expect(hint?.getAttribute('aria-live')).toBe('polite');
    document.body.innerHTML = '';
    show(KM, { hint: 'Введи число. Примеры: 12 · −3 · 2,5 · 2/5 · 1 3/4' });
    expect(document.querySelector('.sheet-hint')?.textContent).toBe('Введи число. Примеры: 12 · −3 · 2,5 · 2/5 · 1 3/4');
  });
});
