import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { apiPort, apiUrl, webUrl } from './environment';

const repoRoot = resolve(import.meta.dirname, '../..');

const python = (): string => {
  if (process.env.MECHAFLOW_PYTHON) return process.env.MECHAFLOW_PYTHON;
  const venv = resolve(repoRoot, '.venv/bin/python');
  return existsSync(venv) ? venv : 'python3';
};

const healthy = async (): Promise<boolean> => {
  try {
    return (await fetch(`${apiUrl}/health`)).ok;
  } catch {
    return false;
  }
};

/** Starts a fresh FastAPI backend so no journey sees another journey's saved projects. */
export async function startBackend(artifactDir: string): Promise<() => Promise<void>> {
  if (await healthy()) throw new Error(`Something already serves ${apiUrl}. Set GATE_API_PORT to a free port.`);
  const child = spawn(python(), ['-m', 'mechaflow_api'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PYTHONPATH: resolve(repoRoot, 'backend'),
      MECHAFLOW_API_PORT: String(apiPort),
      MECHAFLOW_CORS_ORIGINS: webUrl,
      MECHAFLOW_ARTIFACT_DIR: artifactDir,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let log = '';
  child.stderr.on('data', (chunk: Buffer) => { log = (log + chunk.toString()).slice(-4000); });
  child.on('error', (error) => { log += error.message; });
  const exited = new Promise<void>((done) => { child.on('close', () => done()); });
  const stop = async () => {
    child.kill();
    await exited;
  };

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && child.exitCode === null) {
    if (await healthy()) return stop;
    await new Promise((done) => setTimeout(done, 100));
  }
  await stop();
  throw new Error(`The MechaFlow API did not start. Install it with: pip install -e '.[dev]'\n${log}`);
}
