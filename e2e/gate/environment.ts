const port = (value: string | undefined, fallback: number): number => Number(value || fallback);

export const apiPort = port(process.env.GATE_API_PORT, 4788);
export const webPort = port(process.env.GATE_WEB_PORT, 4789);
export const apiUrl = `http://127.0.0.1:${apiPort}`;
export const webUrl = `http://127.0.0.1:${webPort}`;

/**
 * Where the new modeling workspace is reached while it sits behind its flag
 * (`src/precision/route.ts`). This is the only place to change when the flag goes.
 */
export const workspacePath = process.env.GATE_WORKSPACE_PATH || '/?workspace=precision';
