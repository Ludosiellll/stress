import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ResultPage from './ResultPage';

describe('ResultPage (spec §9.5; mockup .page)', () => {
  it('holds the result on the notebook page, whose margin line its own class draws; the screen root can carry its hooks', () => {
    const { container } = render(
      <ResultPage className="result-card" data-screen="result" data-verdict="better">
        <p>Верно 8 из 10</p>
      </ResultPage>,
    );
    const page = container.firstElementChild;
    expect(page?.tagName).toBe('ARTICLE');
    expect([...(page?.classList ?? [])]).toEqual(['page', 'result-card']);
    expect([page?.getAttribute('data-screen'), page?.getAttribute('data-verdict')]).toEqual(['result', 'better']);
    expect(page?.textContent).toBe('Верно 8 из 10');
  });

  it('without a class of its own it is the page alone', () => {
    const { container } = render(<ResultPage>текст</ResultPage>);
    expect(container.firstElementChild?.className).toBe('page');
  });
});
