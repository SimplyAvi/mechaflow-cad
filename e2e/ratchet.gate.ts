import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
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
