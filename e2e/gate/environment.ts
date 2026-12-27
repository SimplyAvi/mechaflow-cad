import './ports';

export const apiPort = Number(process.env.GATE_API_PORT);
export const webPort = Number(process.env.GATE_WEB_PORT);
export const apiUrl = `http://127.0.0.1:${apiPort}`;
export const webUrl = `http://127.0.0.1:${webPort}`;

/** The modeling workspace is the default entry (`src/precision/route.ts`). */
export const workspacePath = process.env.GATE_WORKSPACE_PATH || '/';
/** The classic cockpit stays at its own route. */
export const cockpitPath = '/?workspace=cockpit';
