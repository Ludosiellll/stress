import type { ComponentPropsWithoutRef } from 'react';

/**
 * The result panel of the device (spec §9.5; mockup `.panel`): 720 px wide, without the margin line of the paper page.
 * The result card and the end of a card stand on it; the screen's hooks (`data-screen`, …) go on the panel itself.
 */
export default function ResultPanel({ children, className, ...rest }: ComponentPropsWithoutRef<'article'>) {
  return (
    <article {...rest} className={className === undefined ? 'panel' : `panel ${className}`}>
      {children}
    </article>
  );
}
