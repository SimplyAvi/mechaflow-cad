/* The budget check: list prices against the stated budget, with a rate the user enters for another currency. */
import { describe, expect, it } from 'vitest';
import { askedFields, buildBrief, entryText, findDomain, findKind, readStatement } from '../intent/brief';
import { choosePart } from '../library/breakdown';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { newAssembly, type AssemblyDocument, type CadDocument, type DesignBrief } from '../precision/documents';
import { acceptProposals } from '../precision/proposals';
import { acceptableIds, proposeSystemTree } from '../precision/systemTree';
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

  it('passes from the list prices once a rate is entered and every placed standard part is priced, saying what the total leaves out and that it is an estimate', () => {
    const entry = row(design([300, 'EUR']), { currency: 'EUR', usdPerUnit: 1.1 })!;
    expect(entry.state).toBe('pass');
    expect(entry.why).toContain('$3.48 at list prices, within the budget of $330.00 (300 EUR)');
    expect(entry.why).toContain('every placed standard part is placed and priced');
    expect(entry.why).toMatch(/Not in it:.*shipping and tax/);
    expect(entry.why).not.toMatch(/floor/);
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

  it('reads Not checked, never Pass, while a placed standard piece has no price, and says it is within budget only so far', () => {
    const arm = insertItem(design([300, 'USD']), 'servo-mg996r', 1);
    const entry = row(arm)!;
    expect(entry.state).toBe('not-checked');
    expect(entry.why).toMatch(/^Within budget so far: the priced standard parts come to \$3\.48 at list prices, under the budget of \$300\.00, but 1 placed standard piece has no price/);
    expect(entry.working!.steps.join(' ')).toMatch(/1 piece with no price/);
    expect(need(arm)).toMatchObject({ state: 'not-checked' });
  });

  it('still fails when the pieces counted are already over the budget, even with others unpriced', () => {
    const arm = insertItem(design([3, 'USD']), 'servo-mg996r', 1);
    expect(row(arm)).toMatchObject({ state: 'fail' });
    expect(need(arm)).toMatchObject({ state: 'fail' });
  });
});

describe('Budget against the plan', () => {
  const statement = 'Industrial pick and place robot arm, 5 lb payload, 0.5 m reach';
  const planned = (limit: number): AssemblyDocument => {
    const reading = readStatement(statement);
    const entries = Object.fromEntries(askedFields(findKind(findDomain('arm'), 'industrial'), reading).map(field =>
      [field, { text: entryText(reading.values[field]), unit: reading.values[field]?.unit ?? null }]));
    const arm = { ...newAssembly('Arm'), brief: buildBrief({ statement, domain: { id: 'arm', chosen: false }, kind: { id: 'industrial', chosen: true }, entries }) };
    const offered = proposeSystemTree(arm);
    const proposed = acceptProposals(offered, acceptableIds(offered));
    return { ...proposed, brief: { ...proposed.brief!, requirements: [{ id: 'budget', label: 'Budget', value: limit, unit: 'USD', provenance: 'user-stated' }] } };
  };
  const fill = (assembly: AssemblyDocument, name: string, itemId: string) => choosePart(assembly, assembly.nodes.find(entry => entry.name === name)!.id, itemId);
  const standardNodes = (assembly: AssemblyDocument) => assembly.nodes.filter(entry => entry.kind === 'part' && entry.part && assembly.parts.find(part => part.versionId === entry.part!.versionId)?.source.kind === 'library');

  /** The arm's plan cut down to some of its standard parts, so that the whole of what is left can be placed and priced. */
  const cut = (keep: string[]): AssemblyDocument => {
    const whole = planned(5000);
    const arm = { ...whole, nodes: whole.nodes.filter(entry => !standardNodes(whole).includes(entry) || keep.includes(entry.name)) };
    expect(standardNodes(arm).map(entry => entry.name)).toEqual(keep);
    return arm;
  };

  it('reads Not checked, within budget so far, with a few of many planned standard parts placed and priced', () => {
    let arm = planned(5000);
    arm = fill(arm, 'Controller', 'controller-arduino-uno-r3');
    arm = fill(arm, 'Power supply', 'supply-meanwell-lrs-150-24');
    const entry = row(arm)!;
    expect(entry.state).toBe('not-checked');
    expect(entry.why).toMatch(/^Within budget so far: the priced standard parts come to \$\d/);
    // The power supply is placed but the library has no price for it, so it is named with the parts not placed, once.
    expect(entry.why).toMatch(new RegExp(`but ${standardNodes(arm).length - 1} of ${standardNodes(arm).length} planned standard parts are not placed and priced \\(`));
    expect(entry.why).not.toMatch(/no price/);
    expect(entry.fix).toMatch(/Place and price every planned standard part/);
    expect(need(arm)).toMatchObject({ state: 'not-checked' });
  });

  it('keeps Fail when what is placed already comes to more than the budget', () => {
    let arm = planned(10);
    arm = fill(arm, 'Controller', 'controller-arduino-uno-r3');
    expect(row(arm)).toMatchObject({ state: 'fail' });
    expect(row(arm)!.why).toMatch(/\$27\.60 at list prices, already over the budget of \$10\.00/);
  });

  it('does not count a planned standard part the library has no price for, even when it is placed', () => {
    const arm = fill(fill(cut(['Controller', 'Power supply']), 'Controller', 'controller-arduino-uno-r3'), 'Power supply', 'supply-meanwell-lrs-150-24');
    expect(row(arm)!.state).toBe('not-checked');
    expect(row(arm)!.why).toContain('1 of 2 planned standard parts is not placed and priced (Power supply). A total');
  });

  it('passes only once every planned standard part is placed and priced, and the row says so', () => {
    let arm = cut(['Controller', 'Yaw motor driver']);
    arm = fill(arm, 'Controller', 'controller-arduino-uno-r3');
    // One of two is not the plan.
    expect(row(arm)!.state).toBe('not-checked');
    expect(row(arm)!.why).toContain('1 of 2 planned standard parts is not placed and priced (Yaw motor driver)');
    arm = fill(arm, 'Yaw motor driver', 'driver-pololu-a4988');
    const entry = row(arm)!;
    expect(entry.state).toBe('pass');
    expect(entry.why).toContain('$36.55 at list prices, within the budget of $5,000.00, and all 2 planned standard parts are placed and priced');
    expect(entry.why).not.toMatch(/floor/);
    expect(need(arm)).toMatchObject({ state: 'pass' });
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
