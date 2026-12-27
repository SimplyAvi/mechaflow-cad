// @vitest-environment node
// Intent: cancelling a run stops every program it started, the web servers a Playwright run starts included
// (task "Stopping a heavy run leaves its Playwright servers running": a cancelled gate run left its Vite preview
// holding the port, so the next run could not start). A runner that cancels a run signals the run's own process
// group: a termination signal, then a kill if the group is still there 5 seconds later. These tests cancel the same
// way, with the real Playwright, the project's own configs, the real vite preview and the real smoke script.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { assertPortAvailable, getFreePorts } from '../scripts/port-utils.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(repoRoot, 'tests/fixtures/cancelled-run');

const runs = [];
const folders = [];
afterEach(async () => {
  for (const { run, below } of runs) {
    // Only the groups this test's own run and the programs below it lead, never one this test belongs to.
    for (const group of new Set([run.pid, ...below.map((program) => program.pgid)])) {
      try { process.kill(-group, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }
  await Promise.all(folders.map((folder) => fs.rm(folder, { recursive: true, force: true })));
  runs.length = 0;
  folders.length = 0;
});

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

const until = async (done, ms) => {
  const end = Date.now() + ms;
  while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 50));
  return done();
};

/** Every program below `root`, with its process group, as the process table reads now. */
const programsBelow = (root) => {
  const table = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,pgid=,command='], { encoding: 'utf8' })
    .trim().split('\n')
    .map((line) => {
      const [pid, ppid, pgid, ...command] = line.trim().split(/\s+/);
      return { pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), command: command.join(' ') };
    });
  const found = new Set([root]);
  const below = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const program of table) {
      if (found.has(program.ppid) && !found.has(program.pid)) {
        found.add(program.pid);
        below.push(program);
        grew = true;
      }
    }
  }
  return below;
};

/** Starts a run leading a process group of its own, as a runner does, and resolves once its output shows `text`. */
const startUntil = (command, args, env, text) => {
  const run = spawn(command, args, { cwd: repoRoot, env: { ...process.env, ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const entry = { run, below: [] };
  runs.push(entry);
  let output = '';
  return new Promise((resolve, reject) => {
    const read = (chunk) => {
      output += chunk;
      if (output.includes(text)) resolve(entry);
    };
    run.stdout.on('data', read);
    run.stderr.on('data', read);
    run.once('exit', (code, signal) => reject(new Error(`The run ended (${code ?? signal}) before it printed "${text}":\n${output}`)));
  });
};

/** Cancels the run the way the runner does, and gives what it started 5 seconds more to end. */
const cancel = async (entry) => {
  entry.below = programsBelow(entry.run.pid);
  process.kill(-entry.run.pid, 'SIGTERM');
  if (!(await until(() => !alive(-entry.run.pid), 5_000))) process.kill(-entry.run.pid, 'SIGKILL');
  await until(() => entry.below.every((program) => !alive(program.pid)), 5_000);
  return entry.below.filter((program) => alive(program.pid)).map((program) => program.command);
};

const onePage = async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'mechaflow-held-page-'));
  folders.push(folder);
  await fs.writeFile(path.join(folder, 'index.html'), '<!doctype html><title>Held</title>');
  return folder;
};

describe('cancelling a Playwright run', () => {
  for (const [name, config] of [['design gate', 'gate.config.ts'], ['walkthrough video', 'video.config.ts']]) {
    it(`stops the web server the ${name} config started, so its port is free for the next run`, async () => {
      const [webPort, apiPort] = await getFreePorts(2);
      const output = await fs.mkdtemp(path.join(os.tmpdir(), 'mechaflow-held-output-'));
      folders.push(output);
      const entry = await startUntil('npx', ['playwright', 'test', '-c', path.join(fixtures, config)], {
        GATE_WEB_PORT: String(webPort),
        GATE_API_PORT: String(apiPort),
        HELD_PAGE_DIR: await onePage(),
        HELD_OUTPUT_DIR: output,
      }, 'held: the web server answered');

      const left = await cancel(entry);

      // The web server ran in a process group of its own, which the run's signal does not reach by itself.
      expect(entry.below.filter((program) => program.pgid !== entry.run.pid).map((program) => program.command))
        .toEqual(expect.arrayContaining([expect.stringMatching(/vite.* preview/)]));
      expect(left).toEqual([]);
      await expect(assertPortAvailable(webPort)).resolves.toBeUndefined();
    }, 90_000);
  }
});

describe('cancelling the smoke test', () => {
  it('stops the mock backend it started, so its port is free for the next run', async () => {
    const [backendPort, frontendPort] = await getFreePorts(2);
    // From here the smoke runs tsc before it builds anything, so a cancel now writes nothing to dist.
    const entry = await startUntil('npm', ['run', 'smoke'], {
      BACKEND_PORT: String(backendPort),
      FRONTEND_PORT: String(frontendPort),
    }, '[stage] frontend smoke: production build');

    const left = await cancel(entry);

    expect(entry.below.filter((program) => program.pgid !== entry.run.pid).map((program) => program.command))
      .toEqual(expect.arrayContaining([expect.stringContaining('scripts/mock-backend.mjs')]));
    expect(left).toEqual([]);
    await expect(assertPortAvailable(backendPort)).resolves.toBeUndefined();
  }, 90_000);
});
