/* The design's list prices against the budget the user stated. The library prices are list prices in US
 * dollars, as of a date, without shipping or tax, so a budget in another currency is judged only after the
 * user enters what one unit of it is in dollars. There is no built-in rate: one would go stale, and it
 * would need a source and a day. Until a rate is entered the check reads Not checked, never Pass.
 *
 * What is counted is the priced standard parts, and the row says what it leaves out: pieces with no price,
 * the parts you make, the wire and connectors, shipping and tax. A total over the budget already fails;
 * one under it passes for what is counted, which the row says is a floor. */

import { billOfMaterials } from '../library/bom';
import { usd } from '../library/catalog';
import type { CheckEntry, CheckProvider, NeedId } from './types';

const SOURCE = 'List prices in the library, in US dollars, without shipping or tax; the currency rate is the one you entered';
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const rate = (value: number) => Number(value.toPrecision(4)).toString();

export const budget: CheckProvider = {
  id: 'budget',
  run(input) {
    const { document, stated, library } = input;
    const need = stated.get('budget');
    if (document.kind !== 'assembly' || !need || typeof need.value !== 'number') return [];
    const currency = (need.unit ?? '').trim().toUpperCase();
    const base: Pick<CheckEntry, 'id' | 'title' | 'needs' | 'components' | 'show' | 'source'> = {
      id: 'budget:list-prices', title: 'Parts at list prices against the budget', needs: ['budget'] as NeedId[], components: [], show: { kind: 'design' }, source: SOURCE,
    };
    const stateds = `${need.value.toLocaleString('en-US')} ${currency || 'with no currency'}`;
    if (!currency) {
      return [{ ...base, state: 'not-checked', why: `The budget of ${need.value.toLocaleString('en-US')} has no currency, so it cannot be set against prices in US dollars.`, fix: 'State the budget with its currency, such as 300 EUR or $300.' }];
    }
    let budgetUsd: number;
    let rateStep: string[] = [];
    if (currency === 'USD') {
      budgetUsd = need.value;
    } else {
      const entered = input.budgetRate && input.budgetRate.currency === currency ? input.budgetRate.usdPerUnit : null;
      if (entered === null) {
        return [{ ...base, state: 'not-checked',
          why: `The budget is ${stateds} and the library's list prices are in US dollars. Nothing converts between them until you say what 1 ${currency} is in dollars.`,
          fix: `Enter the rate for ${currency} under Budget rate in this panel. It is kept in the project and is yours: there is no built-in rate.` }];
      }
      budgetUsd = need.value * entered;
      rateStep = [`Your rate: 1 ${currency} = ${rate(entered)} US dollars, so the budget of ${stateds} is ${usd(budgetUsd)}.`];
    }
    const bom = billOfMaterials(document, library);
    const standard = bom.lines.filter(line => line.kind === 'standard');
    const priced = standard.filter(line => line.totalUsd !== null);
    if (!priced.length) {
      return [{ ...base, state: 'not-checked', why: 'No placed standard part has a list price yet, so there is nothing to set against the budget.', fix: 'Place standard parts from the library; each shows its price when one is recorded.' }];
    }
    const left = [
      ...bom.unpricedQuantity ? [`${plural(bom.unpricedQuantity, 'piece')} with no price`] : [],
      'the parts you make, wire and connectors, shipping and tax',
    ];
    const total = bom.pricedUsd;
    const working = {
      source: SOURCE,
      steps: [
        ...rateStep,
        `Priced standard parts: ${priced.map(line => `${line.quantity} × ${line.name} ${usd(line.totalUsd! / line.quantity)}`).join(', ')}.`,
        `Total of those list prices: ${usd(total)} against the budget of ${currency === 'USD' ? usd(budgetUsd) : `${usd(budgetUsd)} (${stateds})`}.`,
        `Left out of the total: ${left.join('; ')}. It is an estimate from list prices, not a quote.`,
      ],
    };
    const counted = `The priced standard parts come to ${usd(total)} at list prices`;
    if (total > budgetUsd) {
      return [{ ...base, state: 'fail', working, why: `${counted}, already over the budget of ${usd(budgetUsd)}${currency === 'USD' ? '' : ` (${stateds})`}, before what is left out.`,
        fix: 'Choose cheaper standard parts, use fewer of them, or raise the budget.' }];
    }
    return [{ ...base, state: 'pass', working, why: `${counted}, within the budget of ${usd(budgetUsd)}${currency === 'USD' ? '' : ` (${stateds})`}. That is a floor: ${left.join(' and ')} are not in it.` }];
  },
};
