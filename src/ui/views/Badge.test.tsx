import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Badge from './Badge';

describe('Badge (spec §8.4, §9.5)', () => {
  it('draws its text as a badge of the rule screen', () => {
    const { container } = render(<Badge text="Усиленное" />);
    const badge = container.firstElementChild;
    expect(badge?.classList.contains('badge')).toBe(true);
    expect(badge?.textContent).toBe('Усиленное');
  });
});
