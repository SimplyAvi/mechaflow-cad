import { defineConfig, devices } from '@playwright/test';
import './e2e/video/ports';
import { apiUrl, webPort, webUrl } from './e2e/gate/environment';
// Playwright stops its web server from an exit handler, which a cancelled run's termination signal would skip.
import './scripts/exit-on-term.mjs';

/** The narrated walkthrough (docs/walkthrough-video.md). Needs gmsh, ccx and PrusaSlicer. */
export default defineConfig({
  testDir: './e2e/video',
  testMatch: '**/*.video.ts',
  outputDir: `${process.env.VIDEO_OUT || 'video-out'}/test-results`,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: webUrl,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: `npx vite build --outDir dist-video --emptyOutDir && npx vite preview --outDir dist-video --port ${webPort} --strictPort`,
    env: { VITE_API_BASE_URL: apiUrl },
    url: webUrl,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
