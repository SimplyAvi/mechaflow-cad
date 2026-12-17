/* What kind of store a record is, as far as the sourcing view needs to say it: where a
 * standard part may be sold. A store's type comes from the tag a lookup found it under, or,
 * for one the user keeps themselves, from its kind. It is never read as what the store stocks. */

import type { Shop } from './schema';

export type StoreType = 'hardware' | 'diy' | 'trade';
export const storeTypes: readonly StoreType[] = ['hardware', 'diy', 'trade'];

export const storeTypeNames: Readonly<Record<StoreType, { one: string; many: string }>> = {
  hardware: { one: 'Hardware store', many: 'hardware stores' },
  diy: { one: 'Home-improvement store', many: 'home-improvement stores' },
  trade: { one: 'Trade supplier', many: 'trade suppliers' },
};

/** The OpenStreetMap tag each type is searched under. */
export const storeTags: Readonly<Record<StoreType, string>> = { hardware: 'shop=hardware', diy: 'shop=doityourself', trade: 'shop=trade' };

/** The type a record is, or null for a shop that makes parts to order. */
export function storeTypeOf(shop: Pick<Shop, 'kind' | 'source'>): StoreType | null {
  const tagged = storeTypes.find(type => storeTags[type] === shop.source?.tag);
  if (tagged) return tagged;
  return shop.kind === 'hardware' ? 'hardware' : null;
}

/** `a, b and c`. */
export const listOf = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
