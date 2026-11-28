import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The styles of the phone (phone spec §3.2; plan, Global Constraints): one file, every rule under
 * `:root[data-profile="mobile"]`, so not one of them reaches the laptop; the signal screens are not forced from here.
 */

const ROOT = process.cwd();
const css = readFileSync(join(ROOT, 'src/ui/styles/phone.css'), 'utf8');
const PREFIX = ':root[data-profile="mobile"]';

interface Rule {
  selectors: string[];
  body: string;
  /** The at-rules around it, outermost first. */
  within: string[];
}

/** The style rules of a stylesheet, through @media and @supports; comments dropped. */
function rulesOf(text: string): Rule[] {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      const prelude = src.slice(start, i).trim();
      if (prelude.startsWith('@')) {
        stack.push(prelude);
        start = i + 1;
        continue;
      }
      const end = src.indexOf('}', i);
      rules.push({ selectors: prelude.split(',').map((s) => s.trim()), body: src.slice(i + 1, end), within: [...stack] });
      i = end;
      start = end + 1;
    } else if (ch === '}') {
      stack.pop();
      start = i + 1;
    } else if (ch === ';' && src.slice(start, i).trim().startsWith('@')) {
      start = i + 1;
    }
  }
  return rules;
}

const rules = rulesOf(css);
const SIGNAL = /\.(reaction|table-|memory|series-)/;

describe('phone.css', () => {
  it('has rules, some inside @media (the 320 px width of the tabs)', () => {
    expect(rules.length).toBeGreaterThan(20);
    expect(rules.some((r) => r.within.some((w) => w.startsWith('@media')))).toBe(true);
  });

  it(`every selector starts with ${PREFIX}`, () => {
    const off = rules.flatMap((r) => r.selectors).filter((s) => !s.startsWith(PREFIX));
    expect(off).toEqual([]);
  });

  it('no !important on a class of the signal screens (.reaction, .table-*, .memory*, .series-*)', () => {
    const forced = rules.filter((r) => r.selectors.some((s) => SIGNAL.test(s)) && r.body.includes('!important'));
    expect(forced.map((r) => r.selectors.join(', '))).toEqual([]);
  });

  it('touch-action: manipulation on the whole document; the safe area under the tabs', () => {
    expect(rules.some((r) => r.selectors.includes(PREFIX) && /touch-action:\s*manipulation/.test(r.body))).toBe(true);
    expect(css).toMatch(/env\(safe-area-inset-bottom,\s*0px\)/);
  });

  it('the key badges are hidden by style, the numbers of the options are not', () => {
    const hidden = rules.filter((r) => /display:\s*none/.test(r.body)).flatMap((r) => r.selectors);
    for (const cls of ['.btn kbd', '.keys-line', '.dev-esc', '.keycaps']) expect(hidden.some((s) => s.endsWith(cls)), cls).toBe(true);
    expect(hidden.some((s) => s.includes('.choices'))).toBe(false);
  });

  it('is imported last, after every other style of the app', () => {
    const main = readFileSync(join(ROOT, 'src/main.tsx'), 'utf8');
    const styles = [...main.matchAll(/^import '\.\/ui\/styles\/([\w.-]+\.css)';$/gm)].map((m) => m[1]);
    expect(styles.at(-1)).toBe('phone.css');
    expect(styles.slice(0, -1)).toEqual(['tokens.css', 'paper.css', 'device.css', 'legacy.css', 'stimulus.css']);
  });
});
