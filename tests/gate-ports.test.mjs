// @vitest-environment node
/* Two design acceptance gate runs started at the same time on one computer must each run to their own results with
 * no port set by hand. Before, every run took 4788 and 4789, and a run beside another stopped at once with
 * "http://127.0.0.1:4789 is already used". */
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { assertPortAvailable } from '../scripts/port-utils.mjs';

const OTHER_RUN_PORTS = [4788, 4789];
const VARIABLES = ['GATE_API_PORT', 'GATE_WEB_PORT'];
const saved = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]));

/** Holds a port as another run's backend or preview would; a port something else already holds stays held. */
const hold = (port) => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(undefined) : reject(error)));
  server.listen(port, '127.0.0.1', () => resolve(server));
});

afterEach(() => {
  for (const name of VARIABLES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe('design acceptance gate ports', () => {
  it('takes two free ports beside another run and hands the same pair to its workers', async () => {
    for (const name of VARIABLES) delete process.env[name];
    const held = await Promise.all(OTHER_RUN_PORTS.map(hold));
    try {
      const { default: config } = await import('../playwright.config.ts');
      const webPort = Number(new URL(config.webServer.url).port);
      const apiPort = Number(new URL(config.webServer.env.VITE_API_BASE_URL).port);

      await assertPortAvailable(webPort, '127.0.0.1');
      await assertPortAvailable(apiPort, '127.0.0.1');
      expect(apiPort).not.toBe(webPort);
      expect(config.webServer.command).toContain(`--port ${webPort} --strictPort`);
      expect(config.use.baseURL).toBe(config.webServer.url);
      // Playwright's workers inherit these, and start each journey's backend from them.
      expect(process.env.GATE_API_PORT).toBe(String(apiPort));
      expect(process.env.GATE_WEB_PORT).toBe(String(webPort));
    } finally {
      await Promise.all(held.map((server) => server && new Promise((done) => server.close(done))));
    }
  });
});
