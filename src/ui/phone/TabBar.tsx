import { dataNav } from '../screenIds';
import { SECTION_ITEMS, type TopBarProps } from '../TopBar';

/**
 * The four sections at the bottom of the phone (phone spec §4.1; frames a-today … a-settings): the list and the `data-nav`
 * of the top bar, the current one `aria-current="page"` with the pen's line on top. It comes after `<main>` and never
 * shows in a training; while a restore writes every tab is disabled. A tap leaves no focus on the tab, so a key of an
 * outer keyboard belongs to the section again (as the top bar, U-R31).
 */
export function TabBar({ current, onGo, locked = false }: TopBarProps) {
  return (
    <nav className="app-chrome tabbar" aria-label="Разделы">
      {SECTION_ITEMS.map(([section, label]) => (
        <button
          key={section}
          type="button"
          className="tabbar-item"
          {...dataNav(section)}
          aria-current={section === current ? 'page' : undefined}
          disabled={locked}
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            onGo(section);
          }}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

export default TabBar;
