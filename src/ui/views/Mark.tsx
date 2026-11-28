/** The shapes of the mockup's symbols `i-ok` and `i-no`. */
const PATHS = {
  ok: <path d="M4 13.2 9.6 19 20.5 5.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />,
  no: <path d="M6 6.5 18 18M18.5 6 6 18.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />,
} as const;

/**
 * The tick of the pen and the cross of the correction (spec §9.5, §9.7 p. 7): 24 × 24, a 2.6 px line, always next to
 * the words it marks, so it is hidden from reading; the colour comes from the world (`.mark.ok`, `.mark.no`).
 */
export default function Mark({ kind }: { kind: 'ok' | 'no' }) {
  return (
    <svg className={`mark ${kind}`} viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[kind]}
    </svg>
  );
}
