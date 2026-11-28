import type { KeyboardEvent } from 'react';
import { dataNav, type NavId } from './screenIds';

/** A section of the app: an item of the top bar. */
export type Section = NavId;

/** The four sections in their order, with their names: the top bar of the laptop and the tabs of the phone. */
export const SECTION_ITEMS: readonly (readonly [Section, string])[] = [
  ['home', 'Сегодня'],
  ['results', 'Результаты'],
  ['exercises', 'Упражнения'],
  ['settings', 'Настройки'],
];

export interface TopBarProps {
  current: Section;
  onGo: (section: Section) => void;
  /** A section that must stay open (Settings while a restore writes): the items are there but disabled. */
  locked?: boolean;
}

/**
 * The top bar of the paper world (spec §8.1, §9.5; mockup frame 1а): the four sections, the current one underlined in
 * the pen and marked `aria-current="page"`. It comes before the section in the page, so Tab reaches its items first. It
 * never shows in a session. The header carries `.app-chrome` itself: it sits next to `<main>`, not inside it.
 */
export default function TopBar({ current, onGo, locked = false }: TopBarProps) {
  // Enter and Space go to the section on key down; the browser's own click on that key is then cancelled, so one key
  // press is one step whatever the webview does.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, section: Section): void => {
    if (locked || (e.key !== 'Enter' && e.key !== ' ')) return;
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    onGo(section);
  };
  return (
    <header className="app-chrome bar">
      <nav className="tabs" aria-label="Разделы">
        {SECTION_ITEMS.map(([section, label]) => (
          <button
            key={section}
            type="button"
            className="tab"
            {...dataNav(section)}
            aria-current={section === current ? 'page' : undefined}
            disabled={locked}
            onClick={(e) => {
              // A pointer click (detail > 0) leaves the focus on the page, as on first open, so Enter there belongs to
              // the section again (on «Сегодня»: start the training, U-R31); a keyboard click keeps it on the item.
              if (e.detail > 0) e.currentTarget.blur();
              onGo(section);
            }}
            onKeyDown={(e) => { onKeyDown(e, section); }}
          >
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </header>
  );
}
