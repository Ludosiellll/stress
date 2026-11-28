import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TopBar from './TopBar';

const items = (): HTMLElement[] => within(screen.getByRole('navigation', { name: 'Разделы' })).getAllByRole('button');

describe('TopBar (spec §8.1, §9.5)', () => {
  it('is a labelled navigation of the four sections in order, each with its data-nav', () => {
    render(<TopBar current="home" onGo={vi.fn()} />);
    expect(items().map((b) => b.textContent)).toEqual(['Сегодня', 'Результаты', 'Упражнения', 'Настройки']);
    expect(items().map((b) => b.getAttribute('data-nav'))).toEqual(['home', 'results', 'exercises', 'settings']);
    for (const b of items()) expect(b.getAttribute('type')).toBe('button');
  });

  it('marks the current section, and only it, with aria-current="page"', () => {
    const { rerender } = render(<TopBar current="results" onGo={vi.fn()} />);
    expect(items().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'page', null, null]);
    rerender(<TopBar current="settings" onGo={vi.fn()} />);
    expect(items().map((b) => b.getAttribute('aria-current'))).toEqual([null, null, null, 'page']);
  });

  it('a click goes to the section of the item', () => {
    const onGo = vi.fn();
    render(<TopBar current="home" onGo={onGo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Упражнения' }));
    expect(onGo).toHaveBeenCalledExactlyOnceWith('exercises');
  });

  it('a pointer click leaves the focus on the page, so Enter there is the section\'s again (U-R31)', () => {
    render(<TopBar current="settings" onGo={vi.fn()} />);
    const home = screen.getByRole('button', { name: 'Сегодня' });
    home.focus();
    fireEvent.click(home, { detail: 1 });
    expect(document.activeElement).toBe(document.body);
  });

  it('Enter and a keyboard click (detail 0) keep the focus on the item', () => {
    const onGo = vi.fn();
    render(<TopBar current="home" onGo={onGo} />);
    const results = screen.getByRole('button', { name: 'Результаты' });
    results.focus();
    fireEvent.keyDown(results, { key: 'Enter' });
    fireEvent.click(results, { detail: 0 });
    expect(document.activeElement).toBe(results);
    expect(onGo.mock.calls).toEqual([['results'], ['results']]);
  });

  it('Enter and Space on an item go to its section; a held key, a modifier and other keys do not', () => {
    const onGo = vi.fn();
    render(<TopBar current="home" onGo={onGo} />);
    const results = screen.getByRole('button', { name: 'Результаты' });
    const settings = screen.getByRole('button', { name: 'Настройки' });
    fireEvent.keyDown(results, { key: 'Enter' });
    fireEvent.keyDown(settings, { key: ' ' });
    expect(onGo.mock.calls).toEqual([['results'], ['settings']]);
    fireEvent.keyDown(results, { key: 'Enter', repeat: true });
    fireEvent.keyDown(results, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(results, { key: 'a' });
    expect(onGo).toHaveBeenCalledTimes(2);
  });

  it('a handled key stops the browser from clicking the item a second time', () => {
    render(<TopBar current="home" onGo={vi.fn()} />);
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    screen.getByRole('button', { name: 'Результаты' }).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('a locked bar keeps its items but goes nowhere', () => {
    const onGo = vi.fn();
    render(<TopBar current="settings" onGo={onGo} locked />);
    for (const b of items()) expect((b as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Сегодня' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Сегодня' }), { key: 'Enter' });
    expect(onGo).not.toHaveBeenCalled();
  });

  it('belongs to the paper world: it sits in its own .app-chrome header', () => {
    render(<TopBar current="home" onGo={vi.fn()} />);
    const header = screen.getByRole('navigation', { name: 'Разделы' }).closest('header');
    expect(header?.classList.contains('app-chrome')).toBe(true);
  });
});

describe('the look of the bar (spec §9.5, mockup frame 1а)', () => {
  const paper = readFileSync(join(process.cwd(), 'src/ui/styles/paper.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /** The declarations of the rule with exactly this selector. */
  const rule = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(paper)?.[1];
    if (body === undefined) throw new Error(`no rule ${selector}`);
    return body;
  };

  it('64 px high with a 1 px border at the bottom, items 32 px apart, the current one underlined 3 px in the pen', () => {
    expect(rule(':where(.app-chrome).bar')).toMatch(/height: 64px;/);
    expect(rule(':where(.app-chrome).bar')).toMatch(/border-bottom: 1px solid var\(--border\);/);
    expect(rule(':where(.app-chrome) .tabs')).toMatch(/gap: 32px;/);
    expect(rule(":where(.app-chrome) .tab[aria-current='page']")).toMatch(/box-shadow: inset 0 -3px 0 var\(--pen\);/);
  });

  it('the items in the mockup type: 500 17px, the current one 600 in the text colour, the others soft', () => {
    expect(rule(':where(.app-chrome) .tab')).toMatch(/font: 500 17px\/1 var\(--font-ui\);/);
    expect(rule(':where(.app-chrome) .tab')).toMatch(/color: var\(--text-soft\);/);
    expect(rule(":where(.app-chrome) .tab[aria-current='page']")).toMatch(/color: var\(--text\);/);
    expect(rule(":where(.app-chrome) .tab[aria-current='page']")).toMatch(/font-weight: 600;/);
  });

  it('a locked bar looks disabled: every item, the current one too, in the soft text colour (U-R31)', () => {
    expect(rule(':where(.app-chrome) .tab:disabled')).toMatch(/color: var\(--text-soft\);/);
    // Declared after the current item's rule, at the same specificity: it wins over its text colour.
    expect(paper.indexOf(':where(.app-chrome) .tab:disabled')).toBeGreaterThan(paper.indexOf(":where(.app-chrome) .tab[aria-current='page']"));
  });
});
