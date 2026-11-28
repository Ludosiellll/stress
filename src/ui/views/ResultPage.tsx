import type { ComponentPropsWithoutRef } from 'react';

/**
 * The result page of the notebook (spec §9.5; mockup `.page`): a sheet 808 px wide with the red margin line 95 px from
 * its left edge, on which the verdict is written in the red pen. The result card and the end of a card of «Счёт и
 * логика» stand on it (later the mistakes and the result of the test); the screen's hooks go on the page itself.
 */
export default function ResultPage({ children, className, ...rest }: ComponentPropsWithoutRef<'article'>) {
  return (
    <article {...rest} className={className === undefined ? 'page' : `page ${className}`}>
      {children}
    </article>
  );
}
