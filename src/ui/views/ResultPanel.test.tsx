import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ResultPanel from './ResultPanel';

describe('ResultPanel (spec §9.5; mockup .panel)', () => {
  it('holds the result on the device panel; the screen root can carry its hooks', () => {
    const { container } = render(
      <ResultPanel data-screen="result" data-verdict="better">
        <p>число</p>
      </ResultPanel>,
    );
    const panel = container.firstElementChild;
    expect(panel?.tagName).toBe('ARTICLE');
    expect(panel?.classList.contains('panel')).toBe(true);
    expect([panel?.getAttribute('data-screen'), panel?.getAttribute('data-verdict')]).toEqual(['result', 'better']);
    expect(panel?.textContent).toBe('число');
  });
});
