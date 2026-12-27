import { resolve } from 'node:path';
import type { PlaywrightTestConfig } from '@playwright/test';

/**
 * One of the project's Playwright configs, its run holding one test open on the web server it started. That
 * server is the real `vite preview`, of a one-page folder in place of the app's build, which takes minutes.
 */
export function held(config: PlaywrightTestConfig): PlaywrightTestConfig {
  const server = config.webServer;
  if (!server || Array.isArray(server) || !server.url) throw new Error('The config should start one web server at a URL.');
  return {
    ...config,
    testDir: import.meta.dirname,
    testMatch: 'held.journey.ts',
    outputDir: process.env.HELD_OUTPUT_DIR,
    reporter: [['list']],
    webServer: {
      ...server,
      cwd: resolve(import.meta.dirname, '../../..'),
      command: `npx vite preview --outDir '${process.env.HELD_PAGE_DIR}' --port ${new URL(server.url).port} --strictPort`,
    },
  };
}
