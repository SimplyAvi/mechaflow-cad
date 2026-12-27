// @vitest-environment node
/* Two design acceptance gate runs started at the same time on one computer must each run to their own results with
 * no port set by hand. Working copies that still run the gate on its old fixed ports take 4788 and 4789, so a run
 * beside one of them must take neither. */
import { afterEach, describe, expect, it } from 'vitest';

const FIXED_PORTS = [4788, 4789];
const VARIABLES = ['GATE_API_PORT', 'GATE_WEB_PORT'];
const saved = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of VARIABLES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe('design acceptance gate ports', () => {
  it('takes two ports of its own and hands the same pair to its workers', async () => {
    for (const name of VARIABLES) delete process.env[name];
    const { default: config } = await import('../playwright.config.ts');
    const webPort = Number(new URL(config.webServer.url).port);
    const apiPort = Number(new URL(config.webServer.env.VITE_API_BASE_URL).port);

    expect(FIXED_PORTS).not.toContain(webPort);
    expect(FIXED_PORTS).not.toContain(apiPort);
    expect(apiPort).not.toBe(webPort);
    expect(config.webServer.command).toContain(`--port ${webPort} --strictPort`);
    expect(config.use.baseURL).toBe(config.webServer.url);
    // Playwright's workers inherit these, and start each journey's backend from them.
    expect(process.env.GATE_API_PORT).toBe(String(apiPort));
    expect(process.env.GATE_WEB_PORT).toBe(String(webPort));
  });
});
