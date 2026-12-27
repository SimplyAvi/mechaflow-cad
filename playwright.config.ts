import { defineConfig, devices } from '@playwright/test';
import { apiUrl, webPort, webUrl } from './e2e/gate/environment';
// Playwright stops its web server from an exit handler, which a cancelled run's termination signal would skip.
import './scripts/exit-on-term.mjs';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.gate.ts',
  // Journeys share one API port and restart the backend between tests, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 180_000,
  // CI sets this under the step's time limit, so a slow run ends itself and keeps its traces.
  globalTimeout: Number(process.env.GATE_GLOBAL_TIMEOUT_MS ?? 0),
  reporter: [['list'], ['./e2e/gate/reporter.ts']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: webUrl,
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    acceptDownloads: true,
    // Software WebGL, so the 3D workspace renders the same on runners without a GPU.
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    trace: 'retain-on-failure',
  },
  webServer: {
    // The gate drives the production build, not the dev server.
    command: `npx vite build --outDir dist-gate --emptyOutDir && npx vite preview --outDir dist-gate --port ${webPort} --strictPort`,
    env: { VITE_API_BASE_URL: apiUrl },
    url: webUrl,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
