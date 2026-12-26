#!/usr/bin/env node
// Launches the built Mac app itself (npm run package:mac first) through the same smoke walk
// `npm run desktop:smoke` uses, so what is proved is the bundle a person double-clicks:
// its own page server, its own API, no Vite and no Node on the path.
// With `--dmg [file]` (npm run desktop:smoke:installer) it opens the installer instead: it
// mounts the .dmg read-only at a scratch folder and runs the app found inside.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dmgFlag = process.argv.indexOf('--dmg');
let bundle = process.env.MECHAFLOW_PACKAGED_APP
  || ['mac-arm64', 'mac'].map(dir => path.join(repoRoot, 'release', dir, 'MechaFlow CAD.app')).find(existsSync);
if (dmgFlag !== -1) {
  const given = process.argv[dmgFlag + 1];
  const dmg = given && !given.startsWith('--') ? path.resolve(given)
    : readdirSync(path.join(repoRoot, 'release')).filter(name => name.endsWith('.dmg')).map(name => path.join(repoRoot, 'release', name))[0];
  if (!dmg || !existsSync(dmg)) throw new Error('No .dmg found. Run npm run package:mac:installer first.');
  const mount = realpathSync(mkdtempSync(path.join(tmpdir(), 'mechaflow-packaged-dmg-')));
  const attached = spawnSync('hdiutil', ['attach', '-nobrowse', '-readonly', '-noverify', '-mountpoint', mount, dmg], { encoding: 'utf8' });
  if (attached.status !== 0) throw new Error(`Could not open ${dmg}: ${attached.stderr}`);
  process.on('exit', () => {
    spawnSync('hdiutil', ['detach', mount, '-force']);
    rmSync(mount, { recursive: true, force: true });
  });
  bundle = path.join(mount, 'MechaFlow CAD.app');
  console.log(`Opened installer ${dmg}`);
}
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
  // macOS checks a newly built or newly mounted app before it first runs. Whole runs measured
  // 6 to 12 s from the build folder and 47 to 95 s from a mounted .dmg; a 90 s bound once
  // failed a first launch, so this leaves room for the slowest of them.
  timeout: 240_000,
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
  'MechaFlow CAD reached its built-in API',
]) {
  if (!(typeof fragment === 'string' ? output.includes(fragment) : fragment.test(output))) {
    throw new Error(`Packaged app smoke did not report: ${fragment}`);
  }
}
console.log(`Packaged app smoke passed for ${bundle}.`);
