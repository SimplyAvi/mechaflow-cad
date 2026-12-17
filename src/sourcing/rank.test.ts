// Ranking shops, adding up orders and suggesting one shop for several parts. Every shop and
// figure here is made-up test data.
import { describe, expect, it } from 'vitest';
import type { ShopFit } from '../shops/match';
import { readShop, type Range, type Shop } from '../shops/schema';
import { currentPlan, orderOf, rankShops, shopsForDesign, suggestBatch, type PartMatches } from './rank';

interface Offer {
  fit?: ShopFit['fit'];
  work?: Range | null;
  setup?: Range;
  delivery?: Range | null;
  lead?: Range | null;
  km?: number | null;
}

function offer(shopId: string, { fit = 'match', work = [10, 10], setup, delivery = [5, 5], lead = [3, 5], km = 10 }: Offer = {}): ShopFit {
  const lines = work ? [
    { kind: 'work' as const, label: 'Work', usd: work },
    ...setup ? [{ kind: 'setup' as const, label: 'Setup', usd: setup }] : [],
    ...delivery ? [{ kind: 'delivery' as const, label: 'Delivery', usd: delivery }] : [],
  ] : [];
  const totalUsd = work ? lines.reduce<Range>(([low, high], { usd }) => [low + usd[0], high + usd[1]], [0, 0]) : null;
  return {
    shopId, shopName: shopId, machineId: 'm', machineName: 'Machine', fit, reasons: [], distanceKm: km, leadTimeDays: lead, pickup: 'not-stated',
    estimate: fit === 'excluded' ? null : { lines, totalUsd, notes: [], freshness: { state: 'current', label: 'Dated 2026-12-01' } },
  };
}
const part = (key: string, shops: ShopFit[], pinnedShopId: string | null = null, quantity = 1): PartMatches =>
  ({ key, name: key, quantity, pinnedShopId, matches: { shops, partWarnings: [] } });
const shop = (id: string, over: Record<string, unknown> = {}): Shop => readShop({ id, name: id, asOf: '2026-12-01', leadTimeDays: [3, 5], ...over });
const ids = (fits: { shopId: string }[]) => fits.map(item => item.shopId);

describe('ranking the shops for one part', () => {
  const fits = [
    offer('near', { km: 1, lead: [9, 9], work: [50, 50] }),
    offer('cheap', { km: 90, lead: [7, 7], work: [1, 1] }),
    offer('quick', { km: 50, lead: [1, 2], work: [30, 30] }),
    offer('unsure', { fit: 'unknown', km: 0, lead: [1, 1], work: [0, 0] }),
    offer('cannot', { fit: 'excluded', km: 0, lead: [1, 1] }),
    offer('silent', { km: null, lead: null, work: null }),
  ];

  it('keeps what fits first and puts unknown figures last, whatever is ranked by', () => {
    expect(ids(rankShops(fits, 'lead'))).toEqual(['quick', 'cheap', 'near', 'silent', 'unsure', 'cannot']);
    expect(ids(rankShops(fits, 'price'))).toEqual(['cheap', 'quick', 'near', 'silent', 'unsure', 'cannot']);
    expect(ids(rankShops(fits, 'distance'))).toEqual(['near', 'quick', 'cheap', 'silent', 'unsure', 'cannot']);
  });

  it('compares prices at the middle of each range', () => {
    expect(ids(rankShops([offer('wide', { work: [1, 99] }), offer('narrow', { work: [20, 22] })], 'price'))).toEqual(['narrow', 'wide']);
  });
});

describe('an order', () => {
  it('counts delivery once for each shop and setup for each part', () => {
    const order = orderOf([
      { key: 'a', fit: offer('one', { work: [10, 20], setup: [2, 2], delivery: [5, 6], lead: [3, 5] }) },
      { key: 'b', fit: offer('one', { work: [1, 2], setup: [2, 2], delivery: [5, 6], lead: [3, 5] }) },
      { key: 'c', fit: offer('two', { work: [1, 1], delivery: [7, 7], lead: [8, 9] }) },
    ]);
    expect(order).toMatchObject({ totalUsd: [28, 40], delivery: 'all', unpriced: 0, leadTimeDays: [8, 9], shops: ['one', 'two'] });
  });

  it('has no total while a part has no price, and no lead time while a shop states none', () => {
    const order = orderOf([{ key: 'a', fit: offer('one') }, { key: 'b', fit: offer('two', { work: null, lead: null }) }]);
    expect(order).toMatchObject({ totalUsd: null, unpriced: 1, leadTimeDays: null });
  });

  it('follows the shop chosen for a part, and leaves out a part no shop can take', () => {
    const plan = currentPlan([
      part('a', [offer('quick', { lead: [1, 1] }), offer('chosen', { lead: [9, 9] })], 'chosen'),
      part('b', [offer('quick', { fit: 'excluded' })]),
      part('c', [offer('quick', { fit: 'excluded' }), offer('other')], 'quick'),
    ], 'lead');
    expect(plan.map(item => [item.key, item.fit.shopId])).toEqual([['a', 'chosen'], ['c', 'other']]);
  });
});

describe('suggesting one shop for several parts', () => {
  const shops = [shop('local'), shop('a'), shop('b')];

  it('says so when one delivery instead of two is cheaper', () => {
    const parts = [
      part('one', [offer('a', { work: [10, 10], lead: [1, 2] }), offer('local', { work: [12, 12] })]),
      part('two', [offer('b', { work: [10, 10], lead: [1, 2] }), offer('local', { work: [12, 12] })]),
    ];
    expect(suggestBatch(parts, shops, 'lead')).toMatchObject({
      shopId: 'local', keys: ['one', 'two'], cheaper: true, faster: false, unconfirmed: 0,
      before: { totalUsd: [30, 30] }, after: { totalUsd: [29, 29] },
    });
  });

  it('says so when it is sooner, and prefers a shop with nothing to confirm', () => {
    const slow = { lead: [20, 20] as Range };
    const parts = [
      part('one', [offer('a', slow), offer('local', { lead: [4, 4], work: [90, 90] }), offer('b', { fit: 'unknown', lead: [1, 1] })], 'a'),
      part('two', [offer('b', { fit: 'unknown', lead: [1, 1] }), offer('local', { lead: [4, 4], work: [90, 90] })]),
    ];
    expect(suggestBatch(parts, shops, 'lead')).toMatchObject({ shopId: 'local', faster: true, cheaper: false });
  });

  it('claims no saving where only one side counts delivery, or a price is missing', () => {
    const parts = (local: Offer) => [
      part('one', [offer('a', { lead: [1, 1] }), offer('local', local)]),
      part('two', [offer('b', { lead: [1, 1] }), offer('local', local)]),
    ];
    expect(suggestBatch(parts({ work: [1, 1], delivery: null }), shops, 'lead')).toBeNull();
    expect(suggestBatch(parts({ work: null }), shops, 'lead')).toBeNull();
  });

  it('suggests nothing that is neither cheaper nor faster, or that breaks the shop’s order size', () => {
    const parts = [
      part('one', [offer('a', { work: [1, 1] }), offer('local', { work: [50, 50] })], null, 30),
      part('two', [offer('b', { work: [1, 1] }), offer('local', { work: [50, 50] })], null, 30),
    ];
    expect(suggestBatch(parts, shops, 'price')).toBeNull();
    const cheap = [
      part('one', [offer('a'), offer('local', { work: [1, 1], lead: [9, 9] })], null, 30),
      part('two', [offer('b'), offer('local', { work: [1, 1], lead: [9, 9] })], null, 30),
    ];
    expect(suggestBatch(cheap, shops, 'lead')).not.toBeNull();
    expect(suggestBatch(cheap, [shop('local', { quantity: [1, 50] }), shop('a'), shop('b')], 'lead')).toBeNull();
  });

  it('has nothing to say about one part, or parts already at one shop', () => {
    expect(suggestBatch([part('one', [offer('local')])], shops, 'lead')).toBeNull();
    expect(suggestBatch([part('one', [offer('local')]), part('two', [offer('local')])], shops, 'lead')).toBeNull();
  });
});

describe('ranking the shops for a whole design', () => {
  const shops = [shop('some', { leadTimeDays: [1, 1] }), shop('all', { leadTimeDays: [9, 9] }), shop('none'), shop('late', { leadTimeDays: [40, 50] })];
  const parts = [
    part('one', [offer('some', { lead: [1, 1] }), offer('all', { lead: [9, 9] }), offer('none', { fit: 'excluded' }), offer('late', { lead: [40, 50] })]),
    part('two', [offer('some', { fit: 'excluded' }), offer('all', { lead: [9, 9] }), offer('none', { fit: 'excluded' }), offer('late', { lead: [40, 50] })]),
  ];

  it('puts the shop that can make the most first, and says which are too late', () => {
    const ranked = shopsForDesign(parts, shops, 'lead', 14, () => null);
    expect(ids(ranked)).toEqual(['all', 'late', 'some', 'none']);
    expect(ranked[0]).toMatchObject({ can: ['one', 'two'], cannot: [], inTime: true, order: { totalUsd: [25, 25] } });
    expect(ranked.find(item => item.shopId === 'late')!.inTime).toBe(false);
    expect(ranked.at(-1)).toMatchObject({ order: null, can: [] });
  });

  it('still ranks the shops when no part can be matched', () => {
    expect(ids(shopsForDesign([], shops, 'lead', null, () => null))).toEqual(['some', 'none', 'all', 'late']);
  });
});
