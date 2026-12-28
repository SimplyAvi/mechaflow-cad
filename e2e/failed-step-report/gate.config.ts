import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import config from '../../playwright.config';

/**
 * The gate's own config, for a gate run that a gate test starts (`../failed-step-report.gate.ts`). The run around it
 * has built the app and serves it on the ports it handed down (`../gate/environment.ts`), so this one starts no web
 * server. Its results go where the test says: a run empties its output folder when it starts, and the default one is
 * the folder of the run around it. It records no trace: while one is recorded, a call on a page that has stopped
 * answering takes about ten seconds longer to fail and the run five longer to end, and the report is the same.
 */
export default defineConfig({
  ...config,
  testDir: import.meta.dirname,
  testMatch: 'broken-pages.journey.ts',
  outputDir: process.env.GATE_OUTPUT_DIR,
  reporter: [['list'], [resolve(import.meta.dirname, '../gate/reporter.ts')]],
  use: { ...config.use, trace: 'off' },
  webServer: undefined,
});
