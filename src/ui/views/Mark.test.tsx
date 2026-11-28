import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Mark from './Mark';

describe('Mark (spec §9.5, §9.7 p. 7; mockup symbols i-ok, i-no)', () => {
  it('the tick and the cross: 24 × 24, a 2.6 line, hidden from reading (the word next to it speaks)', () => {
    for (const kind of ['ok', 'no'] as const) {
      const { container, unmount } = render(<Mark kind={kind} />);
      const svg = container.querySelector('svg');
      expect(svg?.getAttribute('class')).toBe(`mark ${kind}`);
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.querySelector('path')?.getAttribute('stroke-width')).toBe('2.6');
      unmount();
    }
  });

  it('the two marks have different shapes', () => {
    const path = (kind: 'ok' | 'no'): string | null | undefined => render(<Mark kind={kind} />).container.querySelector('path')?.getAttribute('d');
    expect(path('ok')).not.toBe(path('no'));
  });
});
