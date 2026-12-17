/* The budget check: list prices against the stated budget, with a rate the user enters for another currency. */
import { describe, expect, it } from 'vitest';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { newAssembly, type AssemblyDocument, type CadDocument, type DesignBrief } from '../precision/documents';
import { METRIC } from '../units/units';
import { budgetRateFor, newCharter, readCharter, withBudgetRate } from '../workspace/charter';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { runChecks } from './run';
import type { CheckInput } from './types';

const BEARING = 'bearing-608zz';
const brief = (value: number, unit: string | null): DesignBrief => ({
  statement: 'A pick-and-place arm', templateId: null, requirements: [{ id: 'budget', label: 'Budget', value, unit, provenance: 'user-stated' }],
});
const design = (budget: [number, string | null], pieces = 2): AssemblyDocument => ({ ...insertItem(newAssembly('Arm'), BEARING, pieces), brief: brief(...budget) });

function report(document: CadDocument, budgetRate: CheckInput['budgetRate'] = null) {
  return runChecks({
    document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
    facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0, budgetRate,
  });
}
const row = (document: CadDocument, rate: CheckInput['budgetRate'] = null) => report(document, rate).checks.find(check => check.id === 'budget:list-prices');
const need = (document: CadDocument, rate: CheckInput['budgetRate'] = null) => report(document, rate).needs.find(item => item.id === 'budget')!;

describe('Budget', () => {
  it('reads Not checked while the budget is in euros and no rate is entered, and says where to enter one', () => {
    const entry = row(design([300, 'EUR']))!;
    expect(entry).toMatchObject({ state: 'not-checked', needs: ['budget'] });
    expect(entry.why).toMatch(/budget is 300 EUR and the library's list prices are in US dollars/);
    expect(entry.fix).toMatch(/Enter the rate for EUR under Budget rate/);
    expect(need(design([300, 'EUR']))).toMatchObject({ state: 'not-checked', stated: '300 EUR' });
  });

  it('does not use a rate that was entered for another currency', () => {
    expect(row(design([300, 'EUR']), { currency: 'GBP', usdPerUnit: 1.25 })!.state).toBe('not-checked');
  });

  it('passes from the list prices once a rate is entered, saying what the total leaves out and that it is an estimate', () => {
    const entry = row(design([300, 'EUR']), { currency: 'EUR', usdPerUnit: 1.1 })!;
    expect(entry.state).toBe('pass');
    expect(entry.why).toContain('$3.48 at list prices, within the budget of $330.00 (300 EUR)');
    expect(entry.why).toMatch(/a floor.*shipping and tax/);
    expect(entry.source).toMatch(/List prices in the library, in US dollars.*the currency rate is the one you entered/);
    expect(entry.working!.steps.join(' ')).toContain('1 EUR = 1.1 US dollars');
    expect(entry.working!.steps.join(' ')).toContain('estimate from list prices, not a quote');
    expect(need(design([300, 'EUR']), { currency: 'EUR', usdPerUnit: 1.1 })).toMatchObject({ state: 'pass' });
  });

  it('fails when the list prices are already over the budget, and follows the rate', () => {
    const arm = design([3, 'EUR']);
    expect(row(arm, { currency: 'EUR', usdPerUnit: 1 })).toMatchObject({ state: 'fail' });
    expect(row(arm, { currency: 'EUR', usdPerUnit: 1 })!.why).toContain('already over the budget of $3.00 (3 EUR)');
    expect(row(arm, { currency: 'EUR', usdPerUnit: 1.2 })!.state).toBe('pass');
    expect(need(arm, { currency: 'EUR', usdPerUnit: 1 })).toMatchObject({ state: 'fail' });
  });

  it('needs no rate for a budget in US dollars', () => {
    expect(row(design([5, 'USD']))!.state).toBe('pass');
    expect(row(design([3, 'USD']))!.state).toBe('fail');
  });

  it('never passes with nothing priced, with a budget that has no currency, or for a part', () => {
    expect(row({ ...newAssembly('Empty'), brief: brief(300, 'USD') })!.state).toBe('not-checked');
    expect(row(design([300, null]))!.state).toBe('not-checked');
    expect(report({ ...newAssembly('Arm'), brief: brief(300, 'USD') }).needs.find(item => item.id === 'budget')!.state).toBe('not-checked');
  });

  it('counts the pieces with no price as left out', () => {
    const arm = insertItem(design([300, 'USD']), 'servo-mg996r', 1);
    expect(row(arm)!.why).toMatch(/1 piece with no price/);
  });
});

describe('the budget rate in the project', () => {
  const charter = newCharter('A pick-and-place arm for a classroom.', 'typed');
  it('is kept for one currency, replaced by another and cleared', () => {
    const set = withBudgetRate(charter, 'EUR', 1.08);
    expect(budgetRateFor(set, 'EUR')).toBe(1.08);
    expect(budgetRateFor(set, 'GBP')).toBeNull();
    expect(withBudgetRate(set, 'GBP', 1.25).budgetRate).toEqual({ currency: 'GBP', usdPerUnit: 1.25 });
    expect('budgetRate' in withBudgetRate(set, 'EUR', null)).toBe(false);
    expect(budgetRateFor(null, 'EUR')).toBeNull();
  });

  it('refuses a rate that is not a number above zero, or a currency that is not three capitals', () => {
    for (const rate of [0, -1, Number.NaN, Infinity]) expect(() => withBudgetRate(charter, 'EUR', rate)).toThrow(/1 EUR is in US dollars/);
    expect(() => withBudgetRate(charter, 'euro', 1)).toThrow(/three capital letters/);
  });

  it('survives being saved and read, and a malformed one is refused rather than overwritten', () => {
    const set = withBudgetRate(charter, 'EUR', 1.08);
    expect(readCharter(JSON.parse(JSON.stringify(set)))!.budgetRate).toEqual({ currency: 'EUR', usdPerUnit: 1.08 });
    expect(() => readCharter({ ...set, budgetRate: { currency: 'EUR', usdPerUnit: -2 } })).toThrow(/cannot read/);
    expect(() => readCharter({ ...set, budgetRate: { currency: 'EUR' } })).toThrow(/cannot read/);
  });
});
