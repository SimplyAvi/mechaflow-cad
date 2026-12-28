import { expect, type Page } from '@playwright/test';

/*
 * Ways a page breaks at the start of a step, for the runs that `../failed-step-report.gate.ts` starts. After each the
 * step fails at its click, and the page can no longer be pictured.
 */

export interface PageBreak {
  title: string;
  breakPage: (page: Page) => Promise<void>;
}

export const pageBreaks: Record<'frozen' | 'crashed', PageBreak> = {
  frozen: {
    title: 'A step fails on a page that has stopped answering',
    breakPage: async (page) => {
      // A script that never returns, as a runaway loop in the app would not. A click on such a page ends at its time
      // limit; an assertion would wait for the journey's.
      await page.evaluate(() => { setTimeout(() => { for (;;); }, 0); });
    },
  },
  crashed: {
    title: 'A step fails on a page whose renderer has crashed',
    breakPage: async (page) => {
      const crash = page.waitForEvent('crash');
      // Chromium's own crash page ends the renderer, and the navigation to it is refused.
      await expect(page.goto('chrome://crash')).rejects.toThrow();
      await crash;
    },
  },
};

/**
 * The click each break leaves to fail. One second, not the ten a step may wait: the click cannot land, and the wait
 * these runs are about is the screenshot's.
 */
export const clickSampleAssembly = (page: Page): Promise<void> =>
  page.getByRole('button', { name: 'Sample assembly' }).click({ timeout: 1_000 });

/**
 * Ends the page's whole browser, as a system out of memory ends its largest process. Every later call on the browser,
 * its contexts and its pages then throws at once.
 */
export const endBrowser = async (page: Page): Promise<void> => {
  const browser = page.context().browser();
  if (!browser) throw new Error('The page has no browser of its own to end.');
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = (await session.send('SystemInfo.getProcessInfo')) as { processInfo: { type: string; id: number }[] };
  const pid = processInfo.find((info) => info.type === 'browser')?.id;
  if (pid === undefined) throw new Error('Chromium named no browser process.');
  const gone = new Promise((done) => browser.once('disconnected', done));
  process.kill(pid, 'SIGKILL');
  await gone;
};
