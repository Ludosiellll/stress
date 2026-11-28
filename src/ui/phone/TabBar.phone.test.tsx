import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SECTION_ITEMS } from '../TopBar';
import { TabBar } from './TabBar';

/** The four sections at the bottom of the phone (phone spec §4.1; frames a-today … a-settings). */

const tabs = (): HTMLButtonElement[] => within(screen.getByRole('navigation', { name: 'Разделы' })).getAllByRole<HTMLButtonElement>('button');

describe('TabBar (phone spec §4.1)', () => {
  it('four tabs: the labels and the data-nav of the top bar, in its order', () => {
    render(<TabBar current="home" onGo={vi.fn()} />);
    expect(tabs().map((b) => [b.getAttribute('data-nav'), b.textContent])).toEqual(SECTION_ITEMS.map(([s, label]) => [s, label]));
    expect(tabs().map((b) => b.textContent)).toEqual(['Сегодня', 'Результаты', 'Упражнения', 'Настройки']);
  });

  it('the current section is aria-current="page", the others are not marked', () => {
    render(<TabBar current="exercises" onGo={vi.fn()} />);
    expect(tabs().map((b) => b.getAttribute('aria-current'))).toEqual([null, null, 'page', null]);
  });

  it('a tap goes to its section', () => {
    const onGo = vi.fn();
    render(<TabBar current="home" onGo={onGo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Настройки' }));
    fireEvent.click(screen.getByRole('button', { name: 'Результаты' }));
    expect(onGo.mock.calls).toEqual([['settings'], ['results']]);
  });

  it('a tap leaves no focus on the tab, so a key of an outer keyboard belongs to the section again', () => {
    render(<TabBar current="home" onGo={vi.fn()} />);
    const tab = screen.getByRole('button', { name: 'Упражнения' });
    tab.focus();
    fireEvent.click(tab, { detail: 1 });
    expect(document.activeElement).not.toBe(tab);
  });

  it('locked (a restore writes): every tab is disabled and goes nowhere', () => {
    const onGo = vi.fn();
    render(<TabBar current="settings" onGo={onGo} locked />);
    expect(tabs().every((b) => b.disabled)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Сегодня' }));
    expect(onGo).not.toHaveBeenCalled();
  });
});
