import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The bundled fonts and their licences (spec §9.4, decision 34). Vitest runs from the project root. */

const root = process.cwd();
const PACKAGES = ['@fontsource/golos-text', '@fontsource/ibm-plex-mono', '@fontsource/caveat'] as const;

describe('bundled fonts', () => {
  it('fonts.ts imports exactly the ten files of §9.4: a file per subset and weight', () => {
    const source = readFileSync(join(root, 'src/ui/fonts.ts'), 'utf8');
    const imports = [...source.matchAll(/^import '([^']+)';$/gm)].map((m) => m[1]);
    expect(imports.sort()).toEqual(
      [
        ...['400', '500', '600'].flatMap((w) => [`@fontsource/golos-text/cyrillic-${w}.css`, `@fontsource/golos-text/latin-${w}.css`]),
        '@fontsource/ibm-plex-mono/cyrillic-500.css',
        '@fontsource/ibm-plex-mono/latin-500.css',
        '@fontsource/caveat/cyrillic-600.css',
        '@fontsource/caveat/latin-600.css',
      ].sort(),
    );
    expect(source.match(/\bimport\b/g)).toHaveLength(10);
  });

  it('the three packages are dependencies at exactly 5.3.0', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    for (const name of PACKAGES) {
      expect(pkg.dependencies[name], name).toBe('5.3.0');
      expect(pkg.devDependencies[name], name).toBeUndefined();
    }
  });

  it('their licence texts ship with the app: public/licenses, the SIL Open Font License 1.1', () => {
    for (const file of ['golos-text-OFL.txt', 'ibm-plex-mono-OFL.txt', 'caveat-OFL.txt']) {
      const path = join(root, 'public/licenses', file);
      expect(existsSync(path), file).toBe(true);
      const text = readFileSync(path, 'utf8');
      expect(text, file).toMatch(/SIL Open Font License/i);
      expect(text, file).toContain('Version 1.1');
    }
  });

  it('each licence is the package’s own text, byte for byte', () => {
    for (const [name, file] of [
      ['golos-text', 'golos-text-OFL.txt'],
      ['ibm-plex-mono', 'ibm-plex-mono-OFL.txt'],
      ['caveat', 'caveat-OFL.txt'],
    ] as const) {
      const shipped = readFileSync(join(root, 'public/licenses', file));
      const own = readFileSync(join(root, 'node_modules/@fontsource', name, 'LICENSE'));
      expect(shipped.equals(own), file).toBe(true);
    }
  });
});
