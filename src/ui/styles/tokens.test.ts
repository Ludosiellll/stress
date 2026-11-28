import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHART_VIEWBOX_WIDTH } from '../charts/LineChart';

/** The stylesheets of the two worlds and of the signal screens (spec §9.2–§9.6, §9.7 p. 3). Vitest runs from the project root. */

const read = (name: string): string => readFileSync(join(process.cwd(), 'src/ui/styles', name), 'utf8');
const SHEETS = ['tokens.css', 'paper.css', 'device.css', 'legacy.css', 'stimulus.css'] as const;
const css = Object.fromEntries(SHEETS.map((name) => [name, read(name).replace(/\/\*[\s\S]*?\*\//g, '')])) as Record<(typeof SHEETS)[number], string>;

interface Rule {
  selectors: string[];
  body: string;
}

/** The style rules of a stylesheet without comments, the rules inside `@media` included. */
function rules(text: string): Rule[] {
  const out: Rule[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of text.matchAll(re)) {
    const head = (m[1] ?? '').trim().replace(/^@media[^{]*\{\s*/, '');
    if (head.startsWith('@')) continue;
    out.push({ selectors: head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')), body: m[2] ?? '' });
  }
  return out;
}

/** The custom properties declared by the rule with exactly this selector. */
function block(sheet: string, selector: string): Record<string, string> {
  const rule = rules(sheet).find((r) => r.selectors.length === 1 && r.selectors[0] === selector);
  if (rule === undefined) throw new Error(`no rule ${selector}`);
  const out: Record<string, string> = {};
  for (const m of rule.body.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[m[1] ?? ''] = (m[2] ?? '').trim();
  return out;
}

/** A declaration of the first rule with exactly this selector. */
function declaration(sheet: string, selector: string, property: string): string {
  const rule = rules(sheet).find((r) => r.selectors.includes(selector));
  if (rule === undefined) throw new Error(`rule ${selector} not found`);
  const value = new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+);`).exec(rule.body)?.[1]?.trim();
  if (value === undefined) throw new Error(`${selector} has no ${property}`);
  return value;
}

const PAPER = ":root[data-world='paper']";
const DARK = ":root[data-world='paper'][data-theme='dark']";
const DEVICE = ":root[data-world='device']";
const COLUMNS = { paper: block(css['tokens.css'], PAPER), dark: block(css['tokens.css'], DARK), device: block(css['tokens.css'], DEVICE) };

/** The table of spec §9.3: light paper, dark paper, device; null — the token is not in that world. */
const TABLE: Record<string, [string | null, string | null, string | null]> = {
  bg: ['#F7F9FC', '#1F1F1F', '#1F1F1F'],
  surface: ['#FFFFFF', '#2B2B2B', '#2B2B2B'],
  border: ['#D5DEEA', '#3A3A3A', '#3A3A3A'],
  grid: ['#DDE6F1', '#383838', '#3A3A3A'],
  text: ['#18243C', '#E8E8E8', '#E8E8E8'],
  'text-soft': ['#5B6B86', '#9A9A9A', '#9A9A9A'],
  accent: ['#2449C7', '#E8E8E8', '#E8E8E8'],
  'accent-text': ['#FFFFFF', '#1F1F1F', '#1F1F1F'],
  pen: ['#2449C7', '#9DB3FA', '#E8E8E8'],
  correction: ['#C8372D', '#F0897E', '#E8E8E8'],
  'margin-line': ['#C8372D 50%', '#F0897E 50%', null],
  focus: ['#2449C7', '#E8E8E8', '#E8E8E8'],
  shade: ['rgba(24, 36, 60, 0.09)', 'rgba(24, 36, 60, 0.09)', null],
  stage: [null, null, '#2B2B2B'],
  'series-1': ['#2449C7', '#9DB3FA', '#3987E5'],
  'series-2': ['#B5541C', '#D95926', '#D95926'],
  'series-3': ['#1B7F5C', '#199E70', '#199E70'],
};

/** A token value written as the table writes it: a hex code upper-cased; a colour at 50 % as «#HEX 50%». */
function asInTable(value: string | undefined): string | null {
  if (value === undefined) return null;
  const mix = /^color-mix\(in srgb, (#[0-9a-fA-F]{6}) (\d+)%, transparent\)$/.exec(value);
  if (mix !== null) return `${(mix[1] ?? '').toUpperCase()} ${mix[2] ?? ''}%`;
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toUpperCase() : value;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('tokens (spec §9.3)', () => {
  it('each world declares exactly the tokens of its column, with the values of the table', () => {
    for (const [i, world] of (['paper', 'dark', 'device'] as const).entries()) {
      const column = COLUMNS[world];
      const expected = Object.fromEntries(Object.entries(TABLE).flatMap(([name, values]) => (values[i] === null ? [] : [[name, values[i]]])));
      const got = Object.fromEntries(Object.keys(column).map((name) => [name, asInTable(column[name])]));
      expect(got, world).toEqual(expected);
    }
  });

  it('text, soft text and both pens reach 4.5:1 on the page and on a card, the button label on the button (§9.7 p. 3)', () => {
    for (const [world, t] of Object.entries(COLUMNS)) {
      for (const bg of ['bg', 'surface']) {
        for (const fg of ['text', 'text-soft', 'pen', 'correction']) {
          expect(contrast(t[fg] ?? '', t[bg] ?? ''), `${world}: --${fg} on --${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(t['accent-text'] ?? '', t['accent'] ?? ''), `${world}: --accent-text on --accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['focus'] ?? '', t['bg'] ?? ''), `${world}: --focus on --bg`).toBeGreaterThanOrEqual(3);
    }
  });

  it('the device has no colour: its pen and its correction are the text colour', () => {
    expect(COLUMNS.device['pen']).toBe(COLUMNS.device['text']);
    expect(COLUMNS.device['correction']).toBe(COLUMNS.device['text']);
  });

  it('the shared steps, radii and font families sit in :root; --font-stimulus is the 0.3.0 stack (§9.4, §9.5)', () => {
    expect(block(css['tokens.css'], ':root')).toEqual({
      s1: '8px',
      s2: '16px',
      s3: '24px',
      s4: '40px',
      'grid-cell': '24px',
      radius: '6px',
      'radius-small': '4px',
      'font-ui': "'Golos Text', 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif",
      'font-mono': "'IBM Plex Mono', 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', ui-monospace, monospace",
      'font-hand': "'Caveat', 'Segoe Script', 'Bradley Hand', cursive",
      'font-stimulus': "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif",
    });
  });

  it('the root stays at 16 px (§9.2)', () => {
    expect(declaration(css['tokens.css'], 'html', 'font-size')).toBe('16px');
    expect(declaration(css['tokens.css'], 'body', 'font-size')).toBe('16px');
  });
});

/** The selectors of the signal screens' rules (spec §9.6). */
const STIMULUS_SELECTORS = [
  '.reaction',
  '.reaction canvas',
  '.reaction-legend',
  '.table-screen',
  '.table-grid',
  '.table-cell',
  '.memory',
  '.memory-no-cursor',
  '.memory canvas',
  '.memory-response',
  '.memory-typed',
  '.memory-grid',
  '.memory-cell',
  '.series-text',
  '.series-input',
  ':where(.series) .timebar-wrap',
  ':where(.series) .timebar',
  ':where(.series) .timebar-fill',
  '.session-hint',
];

describe('the signal screens are frozen (spec §9.6)', () => {
  const stimulus = rules(css['stimulus.css']).flatMap((r) => r.selectors);

  it('stimulus.css holds every rule of the list', () => {
    for (const selector of STIMULUS_SELECTORS) expect(stimulus, selector).toContain(selector);
  });

  it('it reads no token: literal colours, the 0.3.0 font stack and its own layout variables only', () => {
    const vars = [...css['stimulus.css'].matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]);
    expect(new Set(vars)).toEqual(new Set(['font-stimulus', 'side', 'size', 'cell']));
  });

  it('the root of every signal screen sets back what it had from body in 0.3.0', () => {
    for (const root of ['.reaction', '.table-screen', '.memory', '.series']) {
      const rule = rules(css['stimulus.css']).find((r) => r.selectors.includes(root) && /(^|;|\s)font:/.test(r.body));
      expect(rule?.body, root).toMatch(/font: 400 16px\/1\.5 var\(--font-stimulus\);/);
      expect(rule?.body, root).toMatch(/color: #e8e8e8;/);
    }
  });

  it('no other stylesheet names a class of a signal screen', () => {
    // The series time bar is scoped to the series screen: the paper time bar of the task sets may reuse its name.
    const classes = ['reaction', 'table-screen', 'table-grid', 'table-cell', 'memory', 'series', 'series-text', 'series-input', 'session-hint'];
    for (const name of SHEETS.filter((s) => s !== 'stimulus.css')) {
      for (const c of classes) expect(css[name], `${name}: .${c}`).not.toMatch(new RegExp(`\\.${c}(?![\\w-])`));
    }
  });

  it('the memory answer cells reach 3:1 on the memory screen: their borders and a chosen cell (WCAG 1.4.11, B5)', () => {
    const bg = declaration(css['stimulus.css'], '.memory', 'background');
    const border = /#[0-9a-fA-F]{6}\b/.exec(declaration(css['stimulus.css'], '.memory-cell', 'border'))?.[0] ?? '';
    expect(contrast(border, bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(declaration(css['stimulus.css'], '.memory-cell.chosen', 'background'), bg)).toBeGreaterThanOrEqual(3);
  });
});

describe('the new screens and the 0.3.0 screens under .app-chrome (spec §9.2, §9.6)', () => {
  it('every rule of paper.css, device.css and legacy.css starts with :where(.app-chrome)', () => {
    for (const name of ['paper.css', 'device.css', 'legacy.css'] as const) {
      for (const selector of rules(css[name]).flatMap((r) => r.selectors)) {
        expect(selector.startsWith(':where(.app-chrome)'), `${name}: ${selector}`).toBe(true);
      }
    }
  });

  it('the 0.3.0 rules sit in the cascade layer legacy, so any rule of the new screens wins over them', () => {
    const text = css['legacy.css'];
    const open = text.indexOf('@layer legacy {');
    expect(open).toBeGreaterThanOrEqual(0);
    // The layer's closing brace: the first "}" at the start of a line after it.
    const close = text.indexOf('\n}', open);
    const outside = rules(text.slice(close + 2)).flatMap((r) => r.selectors);
    // Only the overrides of new components on old markup stay outside the layer.
    expect(outside).toEqual([':where(.app-chrome) .wellbeing .field']);
    expect(rules(text.slice(open, close)).length).toBeGreaterThan(60);
    for (const name of ['tokens.css', 'paper.css', 'device.css', 'stimulus.css'] as const) expect(css[name], name).not.toMatch(/@layer/);
  });

  it('the base of the new screens is 18 px in px on the container, the focus ring 3 px at 3 px (§9.2, §9.7 p. 1)', () => {
    expect(declaration(css['paper.css'], ':where(.app-chrome)', 'font')).toBe('400 18px/1.55 var(--font-ui)');
    expect(declaration(css['paper.css'], ':where(.app-chrome)', 'accent-color')).toBe('var(--pen)');
    expect(declaration(css['paper.css'], ':where(.app-chrome) .btn-small', 'font-size')).toBe('16px');
    expect(declaration(css['paper.css'], ':where(.app-chrome) :focus-visible', 'outline')).toBe('3px solid var(--focus)');
    expect(declaration(css['paper.css'], ':where(.app-chrome) :focus-visible', 'outline-offset')).toBe('3px');
    expect(declaration(css['paper.css'], ':where(.app-chrome) [tabindex="-1"]:focus', 'outline')).toBe('none');
    expect(css['paper.css']).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it('the new screens and the 0.3.0 screens take their colours from the tokens only', () => {
    for (const name of ['paper.css', 'device.css', 'legacy.css'] as const) {
      expect(css[name], name).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
  });

  it('a disabled primary 0.3.0 button looks disabled: no fill, soft label, no pointer', () => {
    const disabled = ':where(.app-chrome) button.primary:disabled';
    expect(declaration(css['legacy.css'], disabled, 'background')).toBe('var(--surface)');
    expect(declaration(css['legacy.css'], disabled, 'border-color')).toBe('var(--border)');
    expect(declaration(css['legacy.css'], disabled, 'color')).toBe('var(--text-soft)');
    expect(declaration(css['legacy.css'], disabled, 'cursor')).toBe('default');
  });

  it('no heading of the 0.3.0 screens is smaller than the 18 px body text', () => {
    const px = (v: string): number => (v.endsWith('rem') ? 16 * Number(v.slice(0, -3)) : Number(v.replace('px', '')));
    for (const h of [':where(.app-chrome) h1', ':where(.app-chrome) h2', ':where(.app-chrome) h3', ':where(.app-chrome) .chart-card h3']) {
      expect(px(declaration(css['legacy.css'], h, 'font-size')), h).toBeGreaterThanOrEqual(18);
    }
  });

  it('chart labels render at 12 px or more in the narrowest chart card', () => {
    const px = (v: string): number => Number(/^([\d.]+)px$/.exec(v)?.[1] ?? NaN);
    const legacy = css['legacy.css'];
    const columnMin = Number(/minmax\((\d+)px/.exec(declaration(legacy, ':where(.app-chrome) .chart-grid', 'grid-template-columns'))?.[1] ?? NaN);
    const [, side] = declaration(legacy, ':where(.app-chrome) .chart-card', 'padding').split(/\s+/) as [string, string];
    const border = px(declaration(legacy, ':where(.app-chrome) .chart-card', 'border').split(/\s+/)[0] ?? '');
    const narrowest = columnMin - 2 * px(side) - 2 * border;
    const rendered = (px(declaration(legacy, ':where(.app-chrome) .chart text', 'font-size')) * narrowest) / CHART_VIEWBOX_WIDTH;
    expect(narrowest).toBeGreaterThan(300);
    expect(rendered).toBeGreaterThanOrEqual(12);
  });
});
