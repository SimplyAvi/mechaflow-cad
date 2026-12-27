#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stage } from './ci-stage.mjs';
import './exit-on-term.mjs';

const parsePositiveInteger = (value, name) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name} must be a positive integer.`);
  return parsed;
};

const runs = parsePositiveInteger(
  process.env.MECHAFLOW_DESKTOP_RELIABILITY_RUNS || process.argv.find(argument => argument.startsWith('--runs='))?.slice(7) || '10',
  'MECHAFLOW_DESKTOP_RELIABILITY_RUNS',
);
const timeoutMs = parsePositiveInteger(process.env.MECHAFLOW_DESKTOP_RELIABILITY_TIMEOUT_MS || '90000', 'MECHAFLOW_DESKTOP_RELIABILITY_TIMEOUT_MS');
const smokeScript = fileURLToPath(new URL('./desktop-smoke.mjs', import.meta.url));
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

const terminateTree = (child, signal) => {
  if (!child.pid) return;
  if (process.platform === 'win32') child.kill(signal);
  else {
    try { process.kill(-child.pid, signal); } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
};

// The smoke that is running leads a process group of its own, so a signal that ends this script does not reach it.
let running;
process.on('exit', () => { if (running) terminateTree(running, 'SIGTERM'); });

const runSmoke = (run) => new Promise(resolve => {
  const child = spawn(process.execPath, [smokeScript], {
    cwd: repoRoot,
    env: { ...process.env, MECHAFLOW_DESKTOP_RELIABILITY_RUN: String(run) },
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running = child;
  let output = '';
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    terminateTree(child, 'SIGTERM');
    setTimeout(() => terminateTree(child, 'SIGKILL'), 2_000).unref();
  }, timeoutMs);
  child.stdout.on('data', chunk => { output += chunk; process.stdout.write(`[run ${String(run).padStart(2, '0')}] ${chunk}`); });
  child.stderr.on('data', chunk => { output += chunk; process.stderr.write(`[run ${String(run).padStart(2, '0')}] ${chunk}`); });
  child.once('close', (code, signal) => {
    clearTimeout(timer);
    running = undefined;
    resolve({ code: code ?? 1, signal, timedOut, output });
  });
  child.once('error', error => {
    clearTimeout(timer);
    running = undefined;
    resolve({ code: 1, signal: null, timedOut, output: `${output}\n${error.stack || error.message}` });
  });
});

const failures = [];
for (let run = 1; run <= runs; run += 1) {
  stage(`desktop reliability: run ${run} of ${runs}`);
  const result = await runSmoke(run);
  if (result.code !== 0) failures.push({ run, ...result });
}

const failureRate = failures.length / runs;
console.log(`Desktop reliability: ${runs - failures.length}/${runs} passed; ${failures.length} failed; failure rate ${(failureRate * 100).toFixed(1)}%.`);
if (failures.length > 0) {
  for (const failure of failures) {
    const reason = failure.timedOut ? `timed out after ${timeoutMs} ms` : `exit ${failure.code}${failure.signal ? ` (${failure.signal})` : ''}`;
    console.error(`Desktop reliability run ${failure.run} failed: ${reason}.`);
  }
  process.exitCode = 1;
}
