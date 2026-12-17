import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { expect, test } from '@playwright/test';
import { stringify } from 'yaml';
import { budgetProblems, unrunGateFiles } from './gate/budget';
import { ratchetProblems, requiredStepIds, type Ledger } from './gate/ratchet';
import { journeys } from './journeys';

const ledgerPath = resolve(import.meta.dirname, 'required-steps.json');
const readLedger = (path: string): Ledger => JSON.parse(readFileSync(path, 'utf8')) as Ledger;

test('no required design step is demoted', () => {
  if (process.env.GATE_PROMOTE) {
    // Adds newly required ids only; removing one is always a deliberate hand edit.
    const ledger = readLedger(ledgerPath);
    ledger.required = [...new Set([...ledger.required, ...requiredStepIds(journeys)])].sort();
    writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`);
  }
  // CI writes the base branch's ledger here for pull requests.
  const basePath = process.env.GATE_BASE_LEDGER;
  const base = basePath && existsSync(basePath) && readFileSync(basePath, 'utf8').trim() ? readLedger(basePath) : undefined;
  expect(ratchetProblems(journeys, readLedger(ledgerPath), base)).toEqual([]);
});

test('the ratchet rejects demotions, removals and unlisted promotions', () => {
  const step = (id: string, pending?: string) => ({ id, title: id, pending, run: async () => {} });
  const fixture = [{ id: 'j', title: 'J', steps: [step('a'), step('b', 'F1')] }];
  const ledger = (required: string[], retired: Record<string, string> = {}): Ledger => ({ required, retired });

  expect(ratchetProblems(fixture, ledger(['a']), ledger(['a']))).toEqual([]);
  expect(ratchetProblems(fixture, ledger(['a', 'b']))).toHaveLength(1);
  expect(ratchetProblems(fixture, ledger([]))).toHaveLength(1);
  expect(ratchetProblems(fixture, ledger(['a']), ledger(['a', 'gone']))).toHaveLength(1);
  expect(ratchetProblems(fixture, ledger(['a'], { gone: 'a' }), ledger(['a', 'gone']))).toEqual([]);
});

test('every journey and gate file has a CI job, with room to spare', () => {
  const workflow = readFileSync(resolve(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8');
  expect(budgetProblems(journeys, workflow)).toEqual([]);
  const gateFiles = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.gate.ts'))
    .map((file) => `e2e/${file.split(sep).join('/')}`);
  expect(gateFiles).toContain('e2e/workspace-scroll.gate.ts');
  expect(unrunGateFiles(gateFiles, workflow)).toEqual([]);
});

test('the gate file check names a gate file that no job runs', () => {
  const workflow = stringify({ jobs: { 'design-gate-journey': { strategy: { matrix: { include: [
    { journey: 'arm', limit_minutes: 11, step_minutes: 13 },
    { journey: 'ratchet', limit_minutes: 3, step_minutes: 5, files: 'e2e/ratchet.gate.ts  e2e/workspace-scroll.gate.ts' },
  ] } } } } });
  const files = ['e2e/design-acceptance.gate.ts', 'e2e/ratchet.gate.ts', 'e2e/workspace-scroll.gate.ts'];

  expect(unrunGateFiles(files, workflow)).toEqual([]);
  expect(unrunGateFiles([...files, 'e2e/new/foo.gate.ts'], workflow)).toEqual([expect.stringContaining('e2e/new/foo.gate.ts')]);
  expect(unrunGateFiles(files, 'name: CI\non: push\n')).toEqual([expect.stringContaining('e2e/ratchet.gate.ts'), expect.stringContaining('e2e/workspace-scroll.gate.ts')]);
});

test('the budget check names a missing job, a missing figure and a job without room', () => {
  const step = { id: 's', title: 's', run: async () => {} };
  const journey = (id: string, steps: number) => ({ id, title: id, steps: Array.from({ length: steps }, (_, n) => ({ ...step, id: `${id}.${n}` })) });
  const workflow = (...include: object[]) => stringify({ jobs: { 'design-gate-journey': { strategy: { matrix: { include } } } } });
  const job = (journey: string, limit_minutes?: number, step_minutes?: number, files?: string) => ({ journey, limit_minutes, step_minutes, files });

  expect(budgetProblems([journey('arm', 59)], workflow(job('arm', 11, 13)))).toEqual([]);
  expect(budgetProblems([journey('arm', 59)], workflow(job('hand', 5, 7)))).toHaveLength(2);
  expect(budgetProblems([journey('other', 5)], workflow(job('other', 5, 7)))).toEqual([expect.stringContaining('no measured time')]);
  expect(budgetProblems([journey('arm', 85)], workflow(job('arm', 11, 13)))).toEqual([expect.stringContaining('Split it')]);
  expect(budgetProblems([journey('arm', 5)], workflow(job('arm')))).toEqual([expect.stringContaining('no limit_minutes')]);
  expect(budgetProblems([journey('arm', 5)], workflow(job('arm', 11, 11)))).toEqual([expect.stringContaining('step_minutes')]);
  expect(budgetProblems([journey('arm', 5)], 'name: CI\non: push\n')).toEqual([expect.stringContaining('has 0')]);
  // 33 hand steps take 205 s, inside 70% of 5 minutes (210 s) alone, but the job also builds and starts the app first.
  expect(budgetProblems([journey('hand', 33)], workflow(job('hand', 5, 7)))).toEqual([expect.stringContaining('Split it')]);
  // An entry that runs test files is no journey, and its limit is checked as well.
  expect(budgetProblems([], workflow(job('ratchet', 3, 5, 'e2e/a.gate.ts')))).toEqual([]);
  expect(budgetProblems([], workflow(job('ratchet', 3, 3, 'e2e/a.gate.ts')))).toEqual([expect.stringContaining('step_minutes')]);
  expect(budgetProblems([], workflow(job('checks', 3, 5, 'e2e/a.gate.ts')))).toEqual([expect.stringContaining('no measured time')]);
});
