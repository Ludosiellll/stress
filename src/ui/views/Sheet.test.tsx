import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NBSP } from '../../engine/text';
import SolutionSteps from './SolutionSteps';
import Sheet from './Sheet';
import TimeBar from './TimeBar';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Sheet', () => {
  it('holds its children on the squared surface; extra classes after «sheet»', () => {
    const { container } = render(
      <Sheet className="is-task">
        <p>Ответ</p>
      </Sheet>,
    );
    expect(container.firstElementChild?.className).toBe('sheet is-task');
    expect(container.textContent).toBe('Ответ');
  });

  it('pads a block of text to a whole number of cells (spec §9.5): 1 line of 32 px → 48, 3 lines → 96, 4 → 144', () => {
    const heights = new Map([
      ['one', 32],
      ['three', 96],
      ['four', 128],
    ]);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return heights.get(this.dataset.h ?? '') ?? 0;
    });
    const { container } = render(
      <Sheet>
        <p className="task snap" data-h="one" />
        <p className="task snap" data-h="three" />
        <p className="task snap" data-h="four" />
        <p className="ask" data-h="one" />
      </Sheet>,
    );
    expect([...container.querySelectorAll('p')].map((p) => p.style.minHeight)).toEqual(['48px', '96px', '144px', '']);
  });
});

describe('TimeBar', () => {
  it('the bar shows the share left and is hidden from reading; the seconds are text', () => {
    const { container } = render(<TimeBar leftMs={30_000} limitMs={40_000} />);
    const bar = container.querySelector('.time-bar');
    expect(bar?.getAttribute('aria-hidden')).toBe('true');
    expect(bar?.querySelector('i')?.style.width).toBe('75%');
    expect(container.querySelector('.time-left')?.textContent).toBe(`Осталось: 30${NBSP}с`);
  });

  it('stays calm to the end: no colour, no class, no animation changes with the time (§9.7 p. 4)', () => {
    const { container, rerender } = render(<TimeBar leftMs={39_000} limitMs={40_000} />);
    const before = container.innerHTML.replace(/width: [\d.]+%/u, '').replace(/Осталось: \d+/u, '');
    rerender(<TimeBar leftMs={900} limitMs={40_000} />);
    const after = container.innerHTML.replace(/width: [\d.]+%/u, '').replace(/Осталось: \d+/u, '');
    expect(after).toBe(before);
    expect(container.querySelector('.time-left')?.textContent).toBe(`Осталось: 1${NBSP}с`);
    rerender(<TimeBar leftMs={-5} limitMs={40_000} />);
    expect(container.querySelector('.time-bar i')?.getAttribute('style')).toBe('width: 0%;');
  });
});

describe('SolutionSteps', () => {
  it('«Решение» and the steps as a numbered list, mixed numbers kept together', () => {
    const { container } = render(<SolutionSteps lines={['1 1/3 = 4/3.', '20 : 4/3 = 20 × 3/4 = 15.']} />);
    expect(container.querySelector('h3')?.textContent).toBe('Решение');
    expect([...container.querySelectorAll('ol.steps > li')].map((li) => li.textContent)).toEqual([`1${NBSP}1/3 = 4/3.`, '20 : 4/3 = 20 × 3/4 = 15.']);
  });

  it('no lines: nothing', () => {
    const { container } = render(<SolutionSteps lines={[]} />);
    expect(container.innerHTML).toBe('');
  });
});
