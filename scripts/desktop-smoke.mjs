#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getFreePorts } from './port-utils.mjs';

const [backendPort, frontendPort] = await getFreePorts(2);
const appName = 'MechaFlow CAD';
// The store refuses links, and macOS's temporary folder is reached through one.
const workspace = realpathSync(mkdtempSync(path.join(tmpdir(), 'mechaflow-smoke-')));
process.on('exit', () => rmSync(workspace, { recursive: true, force: true }));

const result = spawnSync(process.execPath, ['scripts/desktop-dev.mjs'], {
  env: {
    ...process.env,
    MECHAFLOW_DESKTOP_APP_NAME: appName,
    MECHAFLOW_DESKTOP_SMOKE: '1',
    MECHAFLOW_WORKSPACE_ROOT: workspace,
    MECHAFLOW_API_PORT: String(backendPort),
    MECHAFLOW_FRONTEND_PORT: String(frontendPort),
  },
  encoding: 'utf8',
  timeout: 60_000,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.signal) {
  throw new Error(`Desktop launcher smoke failed after receiving ${result.signal}.`);
}
if (result.status !== 0) {
  throw new Error(`Desktop launcher smoke failed with exit code ${result.status}.`);
}

const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
const expected = [
  `app:      ${appName}`,
  `backend:  http://127.0.0.1:${backendPort}`,
  `frontend: http://127.0.0.1:${frontendPort}`,
  'desktop: Electron shell loading the frontend URL',
  `${appName} Electron shell loaded http://127.0.0.1:${frontendPort}`,
  `${appName} rendered the 3D workspace`,
  `${appName} renamed a project and kept its documents`,
  `${appName} opened a workspace with two projects and kept them apart`,
  `${appName} rendered the classic cockpit`,
];

for (const fragment of expected) {
  if (!output.includes(fragment)) {
    throw new Error(`Desktop launcher smoke did not report expected orchestration detail: ${fragment}`);
  }
}

// What the renderer showed is what the folder holds: two projects, one document each.
const stored = (...segments) => JSON.parse(readFileSync(path.join(workspace, ...segments), 'utf8'));
const { projects } = stored('.mechaflow', 'workspace.mfworkspace.json');
const holds = projects.map((project) => [project.name, project.folder,
  stored(project.folder, '.mechaflow', 'documents', 'index.json').documents.map((document) => document.kind).join()]);
const wanted = [['My project', 'projects/my-project', 'part'], ['Smoke renamed', 'projects/smoke-renamed', 'assembly']];
if (JSON.stringify(holds) !== JSON.stringify(wanted)) {
  throw new Error(`Desktop workspace folder holds ${JSON.stringify(holds)}, expected ${JSON.stringify(wanted)}.`);
}

if (existsSync(path.join(workspace, 'projects', 'smoke-second'))) {
  throw new Error('The renamed project left its old folder behind.');
}

console.log(`Desktop launcher smoke passed for ${appName} on backend ${backendPort} and frontend ${frontendPort}.`);
