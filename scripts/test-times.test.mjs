// @vitest-environment node
/* npm run test:times must refresh the times CI's frontend test parts are split by, from whole passing runs only (docs/ci.md). */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { refusal, secondsFrom } from './test-times.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
// Two files of a real vitest JSON report, moved under this checkout.
const passed = {
  success: true, numFailedTests: 0, numFailedTestSuites: 0,
  testResults: [
    { name: `${root}src/measure/share.test.ts`, startTime: 1798172882401, endTime: 1798172882779.7292, status: 'passed' },
    { name: `${root}src/layout/winding.test.ts`, startTime: 1798172883186, endTime: 1798172883640.7024, status: 'passed' },
  ],
};
const recordOf = paths => Object.fromEntries(paths.map(path => [path, 1]));
// CI's checkout, where its reports name each file from (its logs: "Working directory is '/home/runner/work/...'").
const ci = '/home/runner/work/mechaflow-cad/mechaflow-cad/';
const onCi = (report, ...paths) => ({ ...report, testResults: report.testResults.map((file, i) => ({ ...file, name: `${ci}${paths[i]}` })) });

describe('refreshing the recorded test times', () => {
  it('records each file by its path from the repository root, in seconds to a tenth, in path order', () => {
    const record = secondsFrom(passed, root);
    expect(Object.entries(record)).toEqual([['src/layout/winding.test.ts', 0.5], ['src/measure/share.test.ts', 0.4]]);
  });

  it('records a file a CI part ran by its path from this repository, and leaves out one this checkout no longer has', () => {
    const part = onCi(passed, 'src/measure/share.test.ts', 'src/measure/removedLongAgo.test.ts');
    expect(secondsFrom(part, root)).toEqual({ 'src/measure/share.test.ts': 0.4 });
  });

  it('takes a whole passing run, and drops a recorded file that no longer exists', () => {
    expect(refusal(passed, recordOf(['src/measure/share.test.ts', 'src/layout/winding.test.ts', 'src/measure/removedLongAgo.test.ts']), root)).toBeNull();
  });

  it('refuses a run where a test failed, and says how many files failed', () => {
    // A real report of a run where one file failed two tests: vitest counted two failed suites, the file and its describe.
    const failed = {
      success: false, numFailedTests: 2, numFailedTestSuites: 2,
      testResults: [
        { name: `${root}scripts/test-times.test.mjs`, startTime: 1798179841771, endTime: 1798179841773.2412, status: 'passed' },
        { name: `${root}src/test/timedSequencer.test.ts`, startTime: 1798179841772, endTime: 1798179841824.018, status: 'failed' },
      ],
    };
    expect(refusal(failed, recordOf(['src/test/timedSequencer.test.ts']), root)).toBe('the run did not pass: 2 tests in 1 file failed');
  });

  it('refuses a run that left out a test file the record has', () => {
    expect(refusal(passed, recordOf(['src/measure/share.test.ts', 'src/layout/winding.test.ts', 'src/App.test.tsx']), root))
      .toBe('the run left out 1 test file the record has, such as src/App.test.tsx; measure the whole suite');
  });
});

// A project of its own, so that the repository's record is never rewritten: this script under the repository's own
// npm script, the repository's vitest, a record holding a file that is gone, and two test files.
const record = 'src/test/fileSeconds.json';
const testFile = (name, joined) => `import { expect, it } from 'vitest';\nit('${name}', () => expect(['a', 'b'].join('')).toBe('${joined}'));\n`;
function project() {
  const dir = mkdtempSync(join(tmpdir(), 'test-times-'));
  mkdirSync(join(dir, 'scripts'));
  mkdirSync(join(dir, 'src/test'), { recursive: true });
  copyFileSync(join(root, 'scripts/test-times.mjs'), join(dir, 'scripts/test-times.mjs'));
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'junction');
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module', scripts: { 'test:times': scripts['test:times'] } }));
  writeFileSync(join(dir, 'vitest.config.mjs'), "export default { test: { include: ['src/**/*.test.mjs'] } };\n");
  writeFileSync(join(dir, record), `${JSON.stringify({ 'src/first.test.mjs': 1, 'src/removedLongAgo.test.mjs': 12.3 }, null, 2)}\n`);
  writeFileSync(join(dir, 'src/first.test.mjs'), testFile('joins', 'ab'));
  writeFileSync(join(dir, 'src/second.test.mjs'), testFile('joins again', 'ab'));
  return dir;
}
// Without vitest's own variables, so that the run inside does not take itself for one of this run's workers.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VITEST')));
// spawnSync holds the test's thread, so vitest's timeout cannot stop a stuck run: this limit, under it, does.
const testTimes = dir => spawnSync('npm', ['run', 'test:times'],
  { cwd: dir, env, encoding: 'utf8', timeout: 50_000, shell: process.platform === 'win32' });

// Each run starts npm and a whole vitest run of its own, several seconds on a loaded runner.
describe('npm run test:times, run the way a maintainer runs it', { timeout: 60_000 }, () => {
  it('rewrites the record from a whole passing run, with every test file and none that is gone', () => {
    const dir = project();
    try {
      const run = testTimes(dir);
      expect(run.status, run.error?.message ?? run.stderr).toBe(0);
      expect(run.stdout).toContain("Wrote 2 test files' times to src/test/fileSeconds.json.");
      const written = JSON.parse(readFileSync(join(dir, record), 'utf8'));
      expect(Object.keys(written)).toEqual(['src/first.test.mjs', 'src/second.test.mjs']);
      for (const seconds of Object.values(written)) expect(Math.round(seconds * 10) / 10).toBe(seconds);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('leaves the record as it was after a run where a test failed, and says why', () => {
    const dir = project();
    try {
      writeFileSync(join(dir, 'src/second.test.mjs'), testFile('joins again', 'ba'));
      const before = readFileSync(join(dir, record), 'utf8');
      const run = testTimes(dir);
      expect(run.status, run.error?.message ?? run.stderr).toBe(1);
      expect(run.stderr).toContain('src/test/fileSeconds.json is unchanged: the run did not pass: 1 test in 1 file failed.');
      expect(readFileSync(join(dir, record), 'utf8')).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// Intent: the record is refreshed from CI's own times (docs/ci.md): the seven reports one CI run keeps, a part each.
describe('node scripts/test-times.mjs on the reports of a CI run', () => {
  const parts = dir => passed.testResults.map((file, i) => {
    const path = join(dir, `part${i + 1}.json`);
    writeFileSync(path, JSON.stringify(onCi({ ...passed, testResults: [file] }, `src/${['first', 'second'][i]}.test.mjs`)));
    return path;
  });
  const fromReports = (dir, reports) => spawnSync(process.execPath, ['scripts/test-times.mjs', ...reports], { cwd: dir, encoding: 'utf8' });

  it('rewrites the record from every part of the run, each file by its path in this repository', () => {
    const dir = project();
    try {
      const run = fromReports(dir, parts(dir));
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("Wrote 2 test files' times to src/test/fileSeconds.json.");
      expect(JSON.parse(readFileSync(join(dir, record), 'utf8'))).toEqual({ 'src/first.test.mjs': 0.4, 'src/second.test.mjs': 0.5 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('leaves the record as it was when a part of the run is missing, and says which file it lacks', () => {
    const dir = project();
    try {
      const before = readFileSync(join(dir, record), 'utf8');
      const run = fromReports(dir, parts(dir).slice(1));
      expect(run.status).toBe(1);
      expect(run.stderr).toContain('src/test/fileSeconds.json is unchanged: the run left out 1 test file the record has, such as src/first.test.mjs; measure the whole suite.');
      expect(readFileSync(join(dir, record), 'utf8')).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
