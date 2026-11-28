import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { nextTask } from '../../testing/domFakes';
import OptionList from './OptionList';

const FIVE = ['срочный', 'краткий', 'постоянный', 'быстрый', 'поздний'];

/** OptionList with the toggling of TaskSetView: one option, or up to two. */
function Picker({ pick, onChange }: { pick: 1 | 2; onChange?: (chosen: number[]) => void }) {
  const [chosen, setChosen] = useState<number[]>([]);
  return (
    <OptionList
      options={FIVE}
      pick={pick}
      chosen={chosen}
      onToggle={(i) => {
        const next = chosen.includes(i) ? chosen.filter((c) => c !== i) : pick === 1 ? [i] : [...chosen, i];
        setChosen(next);
        onChange?.(next);
      }}
    />
  );
}

const key = (k: string): void => {
  fireEvent.keyDown(window, { key: k, code: `Digit${k}` });
};
const checked = (): string[] => [...document.querySelectorAll('[aria-checked="true"]')].map((el) => el.querySelector('kbd')?.textContent ?? '');

describe('OptionList', () => {
  it('numbers the options 1…n with their keys, in the shown order', () => {
    render(<OptionList options={FIVE} pick={1} chosen={[]} onToggle={vi.fn()} />);
    const items = screen.getAllByRole('radio');
    expect(items.map((li) => li.textContent)).toEqual(['1срочный', '2краткий', '3постоянный', '4быстрый', '5поздний']);
    expect(screen.getByRole('radiogroup').tagName).toBe('OL');
  });

  it('a key 1…n chooses (the chosen one is ringed), the same key again clears it; keys past n do nothing', async () => {
    render(<Picker pick={1} />);
    await nextTask();
    key('3');
    expect(checked()).toEqual(['3']);
    expect(screen.getAllByRole('radio')[2]?.className).toBe('is-chosen');
    key('5');
    expect(checked()).toEqual(['5']);
    key('5');
    expect(checked()).toEqual([]);
    key('6');
    key('0');
    expect(checked()).toEqual([]);
  });

  it('«two of five»: keys mark and clear, never more than two', async () => {
    const onChange = vi.fn();
    render(<Picker pick={2} onChange={onChange} />);
    await nextTask();
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);
    key('2');
    key('5');
    key('1');
    expect(checked()).toEqual(['2', '5']);
    expect(onChange).toHaveBeenCalledTimes(2);
    key('2');
    key('1');
    expect(checked()).toEqual(['1', '5']);
  });

  it('a click chooses', () => {
    render(<Picker pick={1} />);
    fireEvent.click(screen.getByText('быстрый'));
    expect(checked()).toEqual(['4']);
  });

  it('a key with Ctrl, Alt or Meta is not a choice', async () => {
    const onToggle = vi.fn();
    render(<OptionList options={FIVE} pick={1} chosen={[]} onToggle={onToggle} />);
    await nextTask();
    fireEvent.keyDown(window, { key: '1', code: 'Digit1', ctrlKey: true });
    fireEvent.keyDown(window, { key: '1', code: 'Digit1', altKey: true });
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('with marks (the feedback): the right one ticked, the wrong choice crossed, each with its word; keys and clicks do nothing', async () => {
    const onToggle = vi.fn();
    const { container } = render(<OptionList options={FIVE} pick={1} chosen={[0]} marks={['no', null, 'ok', null, null]} onToggle={onToggle} />);
    await nextTask();
    key('2');
    fireEvent.click(screen.getByText('краткий'));
    expect(onToggle).not.toHaveBeenCalled();
    const items = [...container.querySelectorAll('li')];
    expect(items.map((li) => li.getAttribute('data-mark'))).toEqual(['no', null, 'ok', null, null]);
    expect(items[0]?.querySelector('svg.mark.no')).not.toBeNull();
    expect(items[0]?.textContent).toBe('1срочныйтвой ответ');
    expect(items[2]?.querySelector('svg.mark.ok')).not.toBeNull();
    expect(items[2]?.textContent).toBe('3постоянныйверный ответ');
    expect(items[1]?.querySelector('svg')).toBeNull();
  });
});
