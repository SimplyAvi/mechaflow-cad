// The part solver needs the Python API, which the local demo does not otherwise
// run. This says how to start it beside the mock backend, on its own port.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { getFreePort } from './port-utils.mjs';

const venvPython = (repoRoot) =>
  path.join(repoRoot, '.venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

/**
 * `{ url, command, args, env, token }` to start it (with a token made for this launch, which the
 * window must send), `{ url }` when one is already named,
 * or `{ reason }` when this machine cannot run it. The app then says so itself.
 */
export async function planSolverService({ repoRoot, host, frontendOrigin, takenPorts, env = process.env }) {
  if (env.VITE_SOLVER_API_URL) return { url: env.VITE_SOLVER_API_URL };

  const installed = venvPython(repoRoot);
  const python = env.MECHAFLOW_PYTHON
    || (fs.existsSync(installed) ? installed : process.platform === 'win32' ? 'python' : 'python3');
  const pythonPath = [path.join(repoRoot, 'backend'), env.PYTHONPATH].filter(Boolean).join(path.delimiter);
  // The probe gets the host and token the service will get, so it fails only where the start would.
  const token = randomBytes(24).toString('base64url');
  const probe = spawnSync(python, ['-c', 'import mechaflow_api.main'], {
    cwd: repoRoot,
    env: { ...env, PYTHONPATH: pythonPath, MECHAFLOW_API_HOST: host, MECHAFLOW_API_TOKEN: token },
    stdio: ['ignore', 'ignore', 'pipe'],
    encoding: 'utf8',
    timeout: 20_000,
  });
  if (probe.status !== 0) {
    // A refused access setting is not a missing install; say what the API itself said.
    const refused = /AccessConfigError: (.*)/.exec(probe.stderr ?? '');
    if (refused) return { reason: refused[1] };
    return { reason: `${python} cannot import the Python backend. Install it with: pip install -e . (see docs/part-solver.md).` };
  }

  const port = await getFreePort(host, takenPorts);
  return {
    token,
    url: `http://${host}:${port}`,
    command: python,
    args: ['-m', 'mechaflow_api'],
    env: {
      PYTHONPATH: pythonPath,
      MECHAFLOW_API_HOST: host,
      MECHAFLOW_API_PORT: String(port),
      MECHAFLOW_API_TOKEN: token,
      MECHAFLOW_CORS_ORIGINS: env.MECHAFLOW_CORS_ORIGINS || frontendOrigin,
    },
  };
}
