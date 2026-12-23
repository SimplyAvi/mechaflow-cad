import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planSolverService } from '../scripts/solver-service.mjs';

const fakePython = (body) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-python-'));
  const file = path.join(dir, 'python');
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
};
const plan = (python) => planSolverService({
  repoRoot: process.cwd(), host: '127.0.0.1', frontendOrigin: 'http://127.0.0.1:5173', takenPorts: [], env: { MECHAFLOW_PYTHON: python },
});

describe.skipIf(process.platform === 'win32')('solver service launch', () => {
  it('makes a new token for each launch and hands it to the service and the window', async () => {
    const python = fakePython('exit 0');
    const first = await plan(python);
    const second = await plan(python);
    expect(first.token.length).toBeGreaterThanOrEqual(16);
    expect(first.env.MECHAFLOW_API_TOKEN).toBe(first.token);
    expect(second.token).not.toBe(first.token);
  });

  it('probes the import with the host and token the service will get', async () => {
    const python = fakePython('[ "$MECHAFLOW_API_HOST" = 127.0.0.1 ] && [ "${#MECHAFLOW_API_TOKEN}" -ge 16 ] || exit 1');
    const shellSetting = { MECHAFLOW_PYTHON: python, MECHAFLOW_API_TOKEN: 'auto', MECHAFLOW_API_HOST: '0.0.0.0' };
    const started = await planSolverService({
      repoRoot: process.cwd(), host: '127.0.0.1', frontendOrigin: 'http://127.0.0.1:5173', takenPorts: [], env: shellSetting,
    });
    expect(started.command).toBe(python);
  });

  it('shows the service\'s own refusal of a setting, not an install hint', async () => {
    const python = fakePython("echo 'mechaflow_api.access.AccessConfigError: set a real token' >&2; exit 1");
    expect(await plan(python)).toEqual({ reason: 'set a real token' });
  });

  it('keeps the install hint for a service that cannot be imported', async () => {
    const python = fakePython("echo 'ModuleNotFoundError: fastapi' >&2; exit 1");
    expect((await plan(python)).reason).toContain('pip install -e .');
  });
});
