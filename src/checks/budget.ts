/* The design's list prices against the budget the user stated. The library prices are list prices in US
 * dollars, as of a date, without shipping or tax, so a budget in another currency is judged only after the
 * user enters what one unit of it is in dollars. There is no built-in rate: one would go stale, and it
 * would need a source and a day. Until a rate is entered the check reads Not checked, never Pass.
 *
 * What is counted is the priced standard parts, and the row says what it leaves out: pieces with no price,
 * the parts you make, the wire and connectors, shipping and tax. A total over the budget already fails: a
 * lower bound that is over the limit is a result. A total under it is only a lower bound until every planned
 * standard part is placed and priced, so before that the row reads Not checked ("within budget so far"), never
 * Pass. */

import { billOfMaterials } from '../library/bom';
import { usd } from '../library/catalog';
import { isBought, referenceTo, resolvePart, sameReference, type AssemblyDocument } from '../precision/documents';
import { nodeInstances } from '../precision/nodeParts';
import { plannedParts } from '../precision/massProperties';
import { itemFor, type LibraryView } from '../library/view';
import type { CheckEntry, CheckProvider, NeedId } from './types';

const SOURCE = 'List prices in the library, in US dollars, without shipping or tax; the currency rate is the one you entered';
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const rate = (value: number) => Number(value.toPrecision(4)).toString();

/** The planned standard parts that are not both placed and priced: a part node bought off the shelf, with no
 * library part chosen, nothing placed for it, or a placed part the library has no price for. */
function unpricedPlan(document: AssemblyDocument, library: LibraryView): { planned: number; left: string[]; unpricedPlaced: number } {
  const nodes = plannedParts(document).filter(node => {
    const pinned = document.parts.find(part => sameReference(referenceTo(part), node.part!));
    return pinned && isBought(pinned);
  });
  const unpriced = (node: (typeof nodes)[number]) => nodeInstances(document, node).filter(instance => !itemFor(resolvePart(document, instance.reference), library)?.price).length;
  const left = nodes.filter(node => !nodeInstances(document, node).length || unpriced(node)).map(node => node.name);
  return { planned: nodes.length, left, unpricedPlaced: nodes.reduce((sum, node) => sum + unpriced(node), 0) };
}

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
    const bom = billOfMaterials(document, library, input.rebuilt);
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
    const { planned, left: unplaced, unpricedPlaced } = unpricedPlan(document, library);
    // Pieces with no price that stand for a planned part are already named above; these are the ones placed beyond the plan.
    const unpricedStandard = standard.filter(line => line.totalUsd === null).reduce((sum, line) => sum + line.quantity, 0) - unpricedPlaced;
    const counted = `The priced standard parts come to ${usd(total)} at list prices`;
    const against = `${usd(budgetUsd)}${currency === 'USD' ? '' : ` (${stateds})`}`;
    if (total > budgetUsd) {
      return [{ ...base, state: 'fail', working, why: `${counted}, already over the budget of ${against}, before what is left out.`,
        fix: 'Choose cheaper standard parts, use fewer of them, or raise the budget.' }];
    }
    // Under the budget is only a lower bound until every planned standard part is placed and priced.
    if (unplaced.length || unpricedStandard > 0) {
      const shown = unplaced.length > 3 ? `${unplaced.slice(0, 3).join(', ')} and ${unplaced.length - 3} more` : unplaced.join(', ');
      const open = [
        ...unplaced.length ? [`${unplaced.length} of ${plural(planned, 'planned standard part')} ${unplaced.length === 1 ? 'is' : 'are'} not placed and priced (${shown})`] : [],
        ...unpricedStandard > 0 ? [`${plural(unpricedStandard, 'placed standard piece')} ${unpricedStandard === 1 ? 'has' : 'have'} no price`] : [],
      ];
      return [{ ...base, state: 'not-checked', working,
        why: `Within budget so far: ${counted.replace(/^The/, 'the')}, under the budget of ${against}, but ${open.join(' and ')}. A total that leaves out parts says nothing yet about the whole design.`,
        fix: 'Place and price every planned standard part; the check can pass only when none is missing.' }];
    }
    const every = planned ? `all ${plural(planned, 'planned standard part')} are` : 'every placed standard part is';
    return [{ ...base, state: 'pass', working, why: `${counted}, within the budget of ${against}, and ${every} placed and priced. Not in it: ${left.join(' and ')}.` }];
  },
};
