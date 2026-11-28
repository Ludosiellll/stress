import { defineConfig, devices } from '@playwright/test';

// Браузеры берутся из PLAYWRIGHT_BROWSERS_PATH (в облачном окружении — /opt/pw-browsers).
// E2E_PORT lets two checkouts run the suite at the same time: each serves its own build on its own port.
const port = Number(process.env['E2E_PORT'] ?? 4173);
const origin = `http://localhost:${String(port)}`;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  // No retries, on CI too: a test that fails on its first attempt fails the run, so flaky tests stay visible (M8).
  retries: 0,
  // The e2e sessions mostly wait on real ISIs and timers, not the CPU: two workers halve the CI time
  // (one worker took 5.6 min). The timing probe passed under three parallel workers locally.
  ...(process.env['CI'] ? { workers: 2 } : {}),
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
  },
  projects: [
    // The laptop: every spec but the phone's (its list is the one it always was).
    { name: 'chromium', testIgnore: '**/phone/**', use: { ...devices['Desktop Chrome'] } },
    // The phone (phone spec §9): its own specs and fixtures, a phone window with touch.
    { name: 'phone', testDir: 'tests/e2e/phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${String(port)} --strictPort`,
    url: origin,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
