import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GOAL_LABEL, LEVEL_SCALE, levelScaleName } from '../../session/wording/mock';
import LevelScale from './LevelScale';

const parts = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.lvl')];

describe('LevelScale (spec §5.5, §9.5)', () => {
  it('five parts with their labels, in order; the accessible name is the label', () => {
    render(<LevelScale level={4} score={27} label={levelScaleName({ level: 4, score: 27 })} />);
    const scale = screen.getByRole('img', { name: 'Уровень: выше среднего, 27 баллов. Цель — 25 и больше.' });
    expect(scale).toBeTruthy();
    expect(parts().map((p) => p.querySelector('.lvl-name')?.textContent)).toEqual(LEVEL_SCALE);
    expect(LEVEL_SCALE).toEqual(['низкий · до 13', 'ниже среднего · 14–18', 'средний · 19–24', 'выше среднего · 25–29', 'высокий · 30 и больше']);
  });

  it('the score stands in the part of its level, which is marked; the others are empty', () => {
    render(<LevelScale level={4} score={27} label="x" />);
    expect(parts().map((p) => p.querySelector('i')?.textContent)).toEqual(['', '', '', '27', '']);
    expect(parts().map((p) => p.classList.contains('is-on'))).toEqual([false, false, false, true, false]);
  });

  it('every level puts the score in its own part', () => {
    for (const level of [1, 2, 3, 4, 5] as const) {
      const { unmount } = render(<LevelScale level={level} score={level * 7} label="x" />);
      expect(parts().findIndex((p) => p.classList.contains('is-on'))).toBe(level - 1);
      expect(parts()[level - 1]?.querySelector('i')?.textContent).toBe(String(level * 7));
      unmount();
    }
  });

  it('the bracket «цель — 25 и больше» stands over the two right parts', () => {
    render(<LevelScale level={2} score={15} label="x" />);
    const goal = document.querySelector<HTMLElement>('.goal');
    expect(goal?.textContent).toBe(GOAL_LABEL);
    expect(GOAL_LABEL).toBe('цель — 25 и больше');
    expect(goal?.dataset.over).toBe('4-5');
  });
});
