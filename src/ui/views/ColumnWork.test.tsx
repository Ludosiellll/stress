import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { longDivision, longMultiplication, type ColumnLayout } from '../../modules/arith/column';
import ColumnWork from './ColumnWork';

const CELL = 24;
const num = (el: Element, attr: string): number => Number(el.getAttribute(attr));

function draw(layout: ColumnLayout) {
  const { container } = render(<ColumnWork layout={layout} />);
  const figure = container.querySelector('figure.column-work');
  const svg = container.querySelector('svg');
  if (figure === null || svg === null) throw new Error('no figure');
  return { container, figure, svg, texts: [...svg.querySelectorAll('text')] };
}

/** 200 : 13 to hundredths: a corner, five rules, signs, a comma in the quotient, a note. */
const DIVISION = longDivision({ digits: 200, scale: 0 }, { digits: 13, scale: 0 }, { places: 2 });
/** 7,36 × 14: two rules, «×» and «+», commas in a factor and in the total, a note. */
const MULTIPLICATION = longMultiplication({ digits: 736, scale: 2 }, { digits: 14, scale: 0 });

describe('ColumnWork', () => {
  it('one <figure class="column-work">: an SVG of cols × rows cells of 24 px that scales with its container', () => {
    const { container, figure, svg } = draw(DIVISION);
    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild).toBe(figure);
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${String(DIVISION.cols * CELL)} ${String(DIVISION.rows * CELL)}`);
    expect([num(svg, 'width'), num(svg, 'height')]).toEqual([DIVISION.cols * CELL, DIVISION.rows * CELL]);
    expect(svg.style.maxWidth).toBe('100%');
    expect(svg.style.height).toBe('auto');
  });

  it('one <text> per cell, in its cell, the character as is', () => {
    for (const layout of [DIVISION, MULTIPLICATION]) {
      const { texts } = draw(layout);
      expect(texts).toHaveLength(layout.cells.length);
      layout.cells.forEach((c, i) => {
        const t = texts[i];
        expect(t?.textContent).toBe(c.ch);
        expect(num(t ?? document.body, 'x')).toBe(c.col * CELL + CELL / 2);
      });
    }
  });

  it('a sign cell is drawn 12 px higher than a digit of its row: between its row and the row above', () => {
    for (const layout of [DIVISION, MULTIPLICATION]) {
      const { texts } = draw(layout);
      const y = (row: number, raised: boolean) => {
        const i = layout.cells.findIndex((c) => c.row === row && (c.role === 'sign') === raised);
        return num(texts[i] ?? document.body, 'y');
      };
      const signs = layout.cells.filter((c) => c.role === 'sign');
      expect(signs.length).toBeGreaterThan(1);
      for (const s of signs) expect(y(s.row, false) - y(s.row, true)).toBe(12);
      // Digits of a row share one baseline inside their cell.
      for (const [i, c] of layout.cells.entries()) {
        if (c.role !== 'sign') expect(num(texts[i] ?? document.body, 'y') - c.row * CELL).toBe(y(0, false));
      }
    }
  });

  it('one line per rule along the lower border of its row, one more for the corner; 2 px', () => {
    const { svg } = draw(DIVISION);
    const lines = [...svg.querySelectorAll('line')];
    expect(lines).toHaveLength(DIVISION.rules.length + 1);
    const corner = DIVISION.corner ?? { col: -1, rowFrom: -1, rowTo: -1 };
    const vertical = lines.filter((l) => l.getAttribute('x1') === l.getAttribute('x2'));
    expect(vertical).toHaveLength(1);
    const v = vertical[0] ?? document.body;
    expect([num(v, 'x1'), num(v, 'y1'), num(v, 'y2')]).toEqual([corner.col * CELL - 1, corner.rowFrom * CELL, (corner.rowTo + 1) * CELL]);
    const horizontal = lines.filter((l) => l !== v).map((l) => [num(l, 'x1'), num(l, 'x2'), num(l, 'y1'), num(l, 'y2')]);
    expect(horizontal).toEqual(DIVISION.rules.map((r) => [r.colFrom * CELL, (r.colTo + 1) * CELL, (r.row + 1) * CELL - 1, (r.row + 1) * CELL - 1]));
    for (const l of lines) expect(l.closest('[stroke-width]')?.getAttribute('stroke-width')).toBe('2');
    // No corner in a multiplication.
    expect(draw(MULTIPLICATION).svg.querySelectorAll('line')).toHaveLength(MULTIPLICATION.rules.length);
  });

  it('a comma at the lower right corner of each cell that carries one', () => {
    for (const layout of [DIVISION, MULTIPLICATION]) {
      const { svg } = draw(layout);
      const commas = [...svg.querySelectorAll('path.column-comma')];
      const withComma = layout.cells.filter((c) => c.comma);
      expect(withComma.length).toBeGreaterThan(0);
      expect(commas).toHaveLength(withComma.length);
      commas.forEach((p, i) => {
        const c = withComma[i] ?? { row: -1, col: -1 };
        expect(p.getAttribute('data-cell')).toBe(`${String(c.row)}:${String(c.col)}`);
        const [x, y] = (p.getAttribute('d') ?? '').replace(/^M\s*/, '').split(/[\s,]+/).map(Number);
        expect(Math.abs((x ?? 0) - (c.col + 1) * CELL)).toBeLessThan(2);
        expect((y ?? 0) - c.row * CELL).toBeGreaterThan(CELL / 2);
        expect((y ?? 0) - c.row * CELL).toBeLessThan(CELL);
      });
    }
  });

  it('role="img" named by the kind of the layout; the drawing is in the mono font with even figures, in the colour of the text', () => {
    draw(DIVISION);
    expect(screen.getByRole('img', { name: 'Запись в столбик: деление' })).toBeTruthy();
    const { svg, figure } = draw(MULTIPLICATION);
    expect(screen.getByRole('img', { name: 'Запись в столбик: умножение' })).toBe(svg);
    const font = svg.querySelector('g[text-anchor="middle"]');
    expect(font?.getAttribute('style')).toContain('var(--font-mono');
    expect(font?.getAttribute('style')).toContain('font-variant-numeric: tabular-nums');
    expect(font?.getAttribute('fill')).toBe('currentColor');
    expect(figure.getAttribute('style')).toContain('var(--text, #18243C)');
  });

  it('the notes are paragraphs after the drawing; no notes, no paragraphs', () => {
    const { figure } = draw(DIVISION);
    const paragraphs = [...figure.querySelectorAll(':scope > p')];
    expect(paragraphs.map((p) => p.textContent)).toEqual(['Следующая цифра — 4: округляем до сотых — 15,38.']);
    expect(figure.querySelector(':scope > svg + p')).toBe(paragraphs[0]);
    const both = longDivision({ digits: 2, scale: 0 }, { digits: 3, scale: 1 }, { places: 2 });
    expect([...draw(both).figure.querySelectorAll(':scope > p')].map((p) => p.textContent)).toEqual(both.notes);
    const none = longMultiplication({ digits: 406, scale: 0 }, { digits: 37, scale: 0 });
    expect(draw(none).figure.querySelectorAll('p')).toHaveLength(0);
  });
});
