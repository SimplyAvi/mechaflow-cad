// The part solver needs the Python API, which the local demo does not otherwise
// run. This says how to start it beside the mock backend, on its own port.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { getFreePort } from './port-utils.mjs';

const venvPython = (repoRoot) =>
  path.join(repoRoot, '.venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

/**
 * `{ url, command, args, env }` to start it, `{ url }` when one is already named,
 * or `{ reason }` when this machine cannot run it. The app then says so itself.
 */
export async function planSolverService({ repoRoot, host, frontendOrigin, takenPorts, env = process.env }) {
  if (env.VITE_SOLVER_API_URL) return { url: env.VITE_SOLVER_API_URL };

  const installed = venvPython(repoRoot);
  const python = env.MECHAFLOW_PYTHON
    || (fs.existsSync(installed) ? installed : process.platform === 'win32' ? 'python' : 'python3');
  const pythonPath = [path.join(repoRoot, 'backend'), env.PYTHONPATH].filter(Boolean).join(path.delimiter);
  const probe = spawnSync(python, ['-c', 'import mechaflow_api.main'], {
    cwd: repoRoot,
    env: { ...env, PYTHONPATH: pythonPath },
    stdio: 'ignore',
    timeout: 20_000,
  });
  if (probe.status !== 0) {
    return { reason: `${python} cannot import the Python backend. Install it with: pip install -e . (see docs/part-solver.md).` };
  }

  const port = await getFreePort(host, takenPorts);
  return {
    url: `http://${host}:${port}`,
    command: python,
    args: ['-m', 'mechaflow_api'],
    env: {
      PYTHONPATH: pythonPath,
      MECHAFLOW_API_HOST: host,
      MECHAFLOW_API_PORT: String(port),
      MECHAFLOW_CORS_ORIGINS: env.MECHAFLOW_CORS_ORIGINS || frontendOrigin,
    },
  };
}
