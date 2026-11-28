import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

const domTests = [
  'src/ui/**/*.test.{ts,tsx}',
  'src/platform/**/*.test.{ts,tsx}',
  'src/testing/**/*.test.{ts,tsx}',
  'src/runtime/input.test.ts',
  'src/runtime/focusGuard.test.ts',
  'src/runtime/memoryRenderer.test.ts',
];

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  test: {
    // Many checkouts run their suites on one machine while the release is built; the default 5 s is far too tight then (a loaded machine runs a 1 s property test for over 20 s).
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/engine/**', 'src/modules/**'],
      exclude: ['**/*.test.ts', '**/*.test.tsx'],
      reporter: ['text', 'html'],
      thresholds: {
        lines: 95,
        branches: 95,
        functions: 95,
        statements: 95,
        'src/engine/**': { lines: 100, branches: 100, functions: 100, statements: 100 },
        'src/modules/**': { lines: 100, branches: 100, functions: 100, statements: 100 },
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: [
            'src/engine/**/*.test.ts',
            'src/modules/**/*.test.ts',
            'src/session/**/*.test.ts',
            'src/data/**/*.test.ts',
            'src/runtime/**/*.test.ts',
          ],
          exclude: domTests,
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: domTests,
          setupFiles: ['src/testing/setupDom.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'sim',
          environment: 'node',
          include: ['tests/sim/**/*.test.ts'],
          testTimeout: 120_000,
        },
      },
    ],
  },
});
