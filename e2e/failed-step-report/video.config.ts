import { defineConfig } from '@playwright/test';
import config from '../../playwright.video.config';

/**
 * The video steps' own config, for a run that a gate test starts (`../failed-step-report.gate.ts`). The gate run around
 * it has built the app and serves it on the ports it handed down, which this config reads, so this one starts no web
 * server. Its output goes under VIDEO_OUT, which the test sets.
 */
export default defineConfig({
  ...config,
  testDir: import.meta.dirname,
  testMatch: 'broken-pages.film.ts',
  webServer: undefined,
});
