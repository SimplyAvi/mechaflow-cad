#!/usr/bin/env node
// Launches the built Mac app itself (npm run package:mac first) through the same smoke walk
// `npm run desktop:smoke` uses, so what is proved is the bundle a person double-clicks:
// its own page server, its own API, no Vite and no Node on the path.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = process.env.MECHAFLOW_PACKAGED_APP
  || ['mac-arm64', 'mac'].map(dir => path.join(repoRoot, 'release', dir, 'MechaFlow CAD.app')).find(existsSync);
if (!bundle || !existsSync(bundle)) throw new Error('No built app found. Run npm run package:mac first.');

const workspace = realpathSync(mkdtempSync(path.join(tmpdir(), 'mechaflow-packaged-smoke-')));
process.on('exit', () => rmSync(workspace, { recursive: true, force: true }));
// A throwaway Electron profile keeps the run away from the person's saved settings.
const profile = realpathSync(mkdtempSync(path.join(tmpdir(), 'mechaflow-packaged-profile-')));
process.on('exit', () => rmSync(profile, { recursive: true, force: true }));

const result = spawnSync(path.join(bundle, 'Contents', 'MacOS', 'MechaFlow CAD'), [`--user-data-dir=${profile}`], {
  env: {
    ...process.env,
    MECHAFLOW_DESKTOP_SMOKE: '1',
    MECHAFLOW_WORKSPACE_ROOT: workspace,
    MECHAFLOW_SMOKE_SOLVER: 'absent',
  },
  encoding: 'utf8',
  timeout: 90_000,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Packaged app smoke failed with exit code ${result.status ?? result.signal}.`);

const output = `${result.stdout}\n${result.stderr}`;
for (const fragment of [
  /MechaFlow CAD Electron shell loaded http:\/\/127\.0\.0\.1:\d+/,
  '[api] Mock MechaFlow CAD API listening at http://127.0.0.1:',
  'MechaFlow CAD rendered the 3D workspace',
  'MechaFlow CAD renamed a project and kept its documents',
  'MechaFlow CAD rendered the classic cockpit',
]) {
  if (!(typeof fragment === 'string' ? output.includes(fragment) : fragment.test(output))) {
    throw new Error(`Packaged app smoke did not report: ${fragment}`);
  }
}
console.log(`Packaged app smoke passed for ${bundle}.`);
