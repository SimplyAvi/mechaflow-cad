/* A run takes two free ports when none are set, so two gate runs from different working copies on one computer
 * do not both reach for the same pair. The pair is written back to the environment because Playwright forks its
 * workers with the runner's environment: each worker then starts its backend on the port the app was built to call,
 * instead of picking a pair of its own. */
import { parsePort, resolvePortPair } from '../../scripts/port-utils.mjs';

const { backendPort, frontendPort } = await resolvePortPair({
  backendPort: parsePort(process.env.GATE_API_PORT, 'GATE_API_PORT'),
  frontendPort: parsePort(process.env.GATE_WEB_PORT, 'GATE_WEB_PORT'),
});

process.env.GATE_API_PORT = String(backendPort);
process.env.GATE_WEB_PORT = String(frontendPort);

export {};
