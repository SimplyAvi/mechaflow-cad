import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { budgetProblems } from './gate/budget';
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

test('every journey has a CI job with room to spare', () => {
  const workflow = readFileSync(resolve(import.meta.dirname, '../.github/workflows/ci.yml'), 'utf8');
  expect(budgetProblems(journeys, workflow)).toEqual([]);
});

test('the budget check names a missing job, a missing figure and a job without room', () => {
  const step = { id: 's', title: 's', run: async () => {} };
  const journey = (id: string, steps: number) => ({ id, title: id, steps: Array.from({ length: steps }, (_, n) => ({ ...step, id: `${id}.${n}` })) });
  const workflow = (...jobs: string[]) => jobs.map((job) => `          - journey: ${job}`).join('\n');

  expect(budgetProblems([journey('arm', 59)], workflow('arm\n            limit_minutes: 11\n            step_minutes: 13'))).toEqual([]);
  expect(budgetProblems([journey('arm', 59)], workflow('hand\n            limit_minutes: 5\n            step_minutes: 7'))).toHaveLength(2);
  expect(budgetProblems([journey('other', 5)], workflow('other\n            limit_minutes: 5\n            step_minutes: 7'))).toEqual([expect.stringContaining('no measured step time')]);
  expect(budgetProblems([journey('arm', 85)], workflow('arm\n            limit_minutes: 11\n            step_minutes: 13'))).toEqual([expect.stringContaining('Split it')]);
  expect(budgetProblems([journey('arm', 5)], workflow('arm'))).toEqual([expect.stringContaining('no limit_minutes')]);
  expect(budgetProblems([journey('arm', 5)], workflow('arm\n            limit_minutes: 11\n            step_minutes: 11'))).toEqual([expect.stringContaining('step_minutes')]);
  // A matrix entry that runs test files is not a journey.
  expect(budgetProblems([], workflow('checks\n            limit_minutes: 3\n            files: e2e/a.gate.ts'))).toEqual([]);
});
