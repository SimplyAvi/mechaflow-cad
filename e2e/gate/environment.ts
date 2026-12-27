import { parsePort, resolvePortPair } from '../../scripts/port-utils.mjs';

/* A run takes two free ports when none are set, so two gate runs from different working copies on one computer
 * do not both reach for the same pair. The pair is written back to the environment because Playwright forks its
 * workers with the runner's environment: each worker then starts its backend on the port the app was built to call,
 * instead of picking a pair of its own. */
const { backendPort, frontendPort } = await resolvePortPair({
  backendPort: parsePort(process.env.GATE_API_PORT, 'GATE_API_PORT'),
  frontendPort: parsePort(process.env.GATE_WEB_PORT, 'GATE_WEB_PORT'),
});
process.env.GATE_API_PORT = String(backendPort);
process.env.GATE_WEB_PORT = String(frontendPort);

export const apiPort = backendPort;
export const webPort = frontendPort;
export const apiUrl = `http://127.0.0.1:${apiPort}`;
export const webUrl = `http://127.0.0.1:${webPort}`;

/** The modeling workspace is the default entry (`src/precision/route.ts`). */
export const workspacePath = process.env.GATE_WORKSPACE_PATH || '/';
/** The classic cockpit stays at its own route. */
export const cockpitPath = '/?workspace=cockpit';
