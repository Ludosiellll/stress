import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Details from './Details';

const ROWS = [
  { label: 'Скорость', value: '286 мс' },
  { label: 'Ровность', value: 'ровно' },
  { label: '', value: 'Сегодня другие кнопки — первые нажатия обычно медленнее.' },
];

describe('Details (spec §7.6, §9.5; mockup .more, .kv)', () => {
  it('folded; the summary is the label, with the hint about what is inside', () => {
    const { container } = render(<Details label="Подробнее" hint="время на задание, обычный и лучший результат" rows={ROWS} />);
    const details = container.querySelector('details');
    expect(details?.open).toBe(false);
    expect(details?.classList.contains('more')).toBe(true);
    const summary = details?.querySelector('summary');
    expect(summary?.textContent).toBe('Подробнеевремя на задание, обычный и лучший результат');
    expect(summary?.querySelector('span')?.textContent).toBe('время на задание, обычный и лучший результат');
  });

  it('without a hint the summary is the label alone', () => {
    const { container } = render(<Details label="Подробнее" rows={ROWS} />);
    expect(container.querySelector('summary')?.textContent).toBe('Подробнее');
    expect(container.querySelector('summary span')).toBeNull();
  });

  it('a row per pair: the label left, the value right; read as «подпись: значение»; a row without a label is its value alone', () => {
    render(<Details label="Подробнее" rows={ROWS} />);
    const rows = within(screen.getByRole('list', { name: 'Подробнее' })).getAllByRole('listitem');
    expect(rows.map((li) => li.textContent)).toEqual(['Скорость: 286 мс', 'Ровность: ровно', 'Сегодня другие кнопки — первые нажатия обычно медленнее.']);
    expect(rows.map((li) => li.classList.contains('kv'))).toEqual([true, true, true]);
    expect(rows[0]?.querySelector('span')?.textContent).toBe('Скорость');
    expect(rows[0]?.querySelector('b')?.textContent).toBe('286 мс');
    expect(rows[2]?.querySelector('b')).toBeNull();
    expect(rows[2]?.classList.contains('is-note')).toBe(true);
  });

  it('opens and closes from its summary (a click, as the browser does on Enter or Space)', () => {
    const { container } = render(<Details label="Подробнее" rows={ROWS} />);
    const details = container.querySelector('details');
    const summary = container.querySelector('summary');
    if (details === null || summary === null) throw new Error('no details');
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    fireEvent.click(summary);
    expect(details.open).toBe(false);
  });

  it('what else it holds comes after the rows', () => {
    render(
      <Details label="Подробнее" rows={ROWS}>
        <p>ещё</p>
      </Details>,
    );
    const list = screen.getByRole('list', { name: 'Подробнее' });
    expect(list.compareDocumentPosition(screen.getByText('ещё')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
