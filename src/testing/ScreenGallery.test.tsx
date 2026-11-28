import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { findForbidden } from '../session/wording/glossary';
import ScreenGallery, { GALLERY } from './ScreenGallery';

afterEach(() => {
  cleanup();
});

/** The text of the screen a lint reads: everything but the module's own rule and the alias (`data-lint="off"`). */
function linted(): string {
  const root = document.querySelector('.session');
  if (root === null) return '';
  const copy = root.cloneNode(true) as Element;
  for (const off of copy.querySelectorAll('[data-lint="off"]')) off.remove();
  return copy.textContent;
}

describe('ScreenGallery (`?e2e=1&probe=gallery:{name}`)', () => {
  it.each(Object.keys(GALLERY))('%s: one session screen, in the device world, in plain words', (name) => {
    render(<ScreenGallery name={name} />);
    const roots = document.querySelectorAll('.session.app-chrome > [data-screen]');
    expect(roots).toHaveLength(1);
    expect(document.documentElement.dataset.world).toBe('device');
    expect(findForbidden(linted())).toEqual([]);
  });

  it('the entries the screenshots of task U5a need', () => {
    expect(Object.keys(GALLERY)).toEqual(
      expect.arrayContaining([
        'result-device-better',
        'result-device-worse-flag',
        'result-device-details',
        'result-long-run',
        'instruction-device-badges',
        'instruction-part-label',
        'card-done-device',
      ]),
    );
  });

  it('their states: the verdicts, two badges, the part label, a long rule with six keys, every verdict at the end of the card', () => {
    const verdictOf = (name: string): string | null | undefined => {
      render(<ScreenGallery name={name} />);
      const v = document.querySelector('[data-screen="result"]')?.getAttribute('data-verdict');
      cleanup();
      return v;
    };
    expect(['result-device-better', 'result-device-worse-flag', 'result-device-details', 'result-long-run'].map(verdictOf)).toEqual(['better', 'worse', 'usual', 'usual']);

    render(<ScreenGallery name="result-device-worse-flag" />);
    expect(document.querySelector('.panel .flag')?.textContent).toBe('В одной из частей компьютер притормозил — она в результат не вошла.');
    cleanup();

    render(<ScreenGallery name="instruction-device-badges" />);
    expect(within(screen.getByRole('list', { name: 'Значки' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Усиленное', 'Со звуком — надень наушники']);
    cleanup();

    render(<ScreenGallery name="instruction-part-label" />);
    expect(document.querySelector('.instruction-part')?.textContent).toBe('Часть 3 из 7');
    cleanup();

    render(<ScreenGallery name="instruction-long-rule" />);
    expect(document.querySelector('.dev-rule')?.classList.contains('is-long')).toBe(true);
    expect(within(screen.getByRole('list', { name: 'Клавиши' })).getAllByRole('listitem')).toHaveLength(6);
    cleanup();

    render(<ScreenGallery name="card-done-device" />);
    expect([...document.querySelectorAll('.day-verdict')].map((v) => v.textContent)).toEqual(['Как обычно', 'Лучше обычного', 'Слабее обычного', 'Первый результат']);
  });

  it('an unknown name says so', () => {
    render(<ScreenGallery name="nothing-like-it" />);
    expect(screen.getByRole('alert').textContent).toBe('Нет такого экрана в галерее: nothing-like-it');
  });
});
