// @vitest-environment node
/* npm run test:times must refresh the times CI's frontend test parts are split by, from whole passing runs only (docs/ci.md). */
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

describe('refreshing the recorded test times', () => {
  it('records each file by its path from the repository root, in seconds to a tenth, in path order', () => {
    const record = secondsFrom(passed, root);
    expect(Object.entries(record)).toEqual([['src/layout/winding.test.ts', 0.5], ['src/measure/share.test.ts', 0.4]]);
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
