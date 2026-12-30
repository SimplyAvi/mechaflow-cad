#!/usr/bin/env node
// Measures how long each test file takes and writes src/test/fileSeconds.json, the times CI's frontend test parts are
// split by (src/test/timedSequencer.ts).
//   node scripts/test-times.mjs <report.json>...  writes them from vitest JSON reports that cover the whole suite
//                                                   together, such as the seven reports one CI run keeps (docs/ci.md)
//   npm run test:times                            runs the whole suite here once and writes the times from it
// The record is replaced whole, so every time in it comes from one run: only the times relative to each other matter.
// Nothing is written when a test failed, or when the run left out a test file the record has.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RECORD = 'src/test/fileSeconds.json';

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * A tested file's path from the repository root, or null for a file this checkout does not have. A report names each
 * file by its absolute path on the machine that ran it, such as CI's checkout, so a path that is not a file here is
 * matched by its longest ending that is.
 */
export function pathFrom(name, root) {
  const inside = relative(root, name);
  if (!inside.startsWith('..') && !isAbsolute(inside) && existsSync(join(root, inside))) return inside.split(sep).join('/');
  const parts = name.split(/[\\/]/).filter(Boolean);
  for (let first = 0; first < parts.length; first++) {
    const ending = parts.slice(first).join('/');
    if (existsSync(join(root, ending))) return ending;
  }
  return null;
}

/** Each file's seconds in a vitest JSON report, from its first test's start to its last test's end, to a tenth. */
export function secondsFrom(report, root) {
  return Object.fromEntries(report.testResults
    .map(file => [pathFrom(file.name, root), Math.round((file.endTime - file.startTime) / 100) / 10])
    .filter(([path]) => path !== null)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** One report of the run that wrote these, such as the seven parts of one CI run, each a share of the suite. */
export function joined(reports) {
  return {
    success: reports.every(report => report.success),
    numFailedTests: reports.reduce((sum, report) => sum + report.numFailedTests, 0),
    numFailedTestSuites: reports.reduce((sum, report) => sum + report.numFailedTestSuites, 0),
    testResults: reports.flatMap(report => report.testResults),
  };
}

/** Why a report cannot replace the record, or null when it can. A recorded file that no longer exists is dropped. */
export function refusal(report, record, root) {
  if (!report.success || report.numFailedTests > 0 || report.numFailedTestSuites > 0) {
    // numFailedTestSuites counts each failed describe block as well as each failed file.
    const files = report.testResults.filter(file => file.status === 'failed').length;
    return `the run did not pass: ${count(report.numFailedTests, 'test')} in ${count(files, 'file')} failed`;
  }
  const measured = secondsFrom(report, root);
  const left = Object.keys(record).filter(path => !(path in measured) && existsSync(join(root, path)));
  return left.length ? `the run left out ${count(left.length, 'test file')} the record has, such as ${left[0]}; measure the whole suite` : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(import.meta.dirname, '..');
  const reportPaths = process.argv.slice(2).map(path => resolve(path));
  const scratch = reportPaths.length ? null : mkdtempSync(join(tmpdir(), 'test-times-'));
  try {
    if (scratch) {
      reportPaths.push(join(scratch, 'report.json'));
      // vitest exits non-zero when a test fails but still writes the report, which says so.
      spawnSync('npx', ['vitest', 'run', '--reporter=dot', '--reporter=json', `--outputFile.json=${reportPaths[0]}`],
        { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
    }
    const missing = reportPaths.find(path => !existsSync(path));
    if (missing) throw new Error(`No report at ${missing}: vitest did not finish.`);
    const report = joined(reportPaths.map(path => JSON.parse(readFileSync(path, 'utf8'))));
    const record = JSON.parse(readFileSync(join(root, RECORD), 'utf8'));
    const why = refusal(report, record, root);
    if (why) {
      console.error(`${RECORD} is unchanged: ${why}.`);
      process.exitCode = 1;
    } else {
      const next = secondsFrom(report, root);
      writeFileSync(join(root, RECORD), `${JSON.stringify(next, null, 2)}\n`);
      console.log(`Wrote ${Object.keys(next).length} test files' times to ${RECORD}.`);
    }
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}
