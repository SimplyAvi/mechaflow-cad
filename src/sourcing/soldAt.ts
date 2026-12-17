/* Where a standard part may be bought: the kinds of store that may sell it, and which of the
 * user's listed stores are of those kinds, nearest first. This says where to ask, never what
 * is in stock or what it costs: no list here knows either. */

import type { BomLine } from '../library/bom';
import { categoryLabels, type Category } from '../library/catalog';
import { distanceKm } from '../shops/estimate';
import type { Coordinates, Shop } from '../shops/schema';
import { storeTypeOf, type StoreType } from '../shops/storeTypes';

/** What each kind of standard part is usually sold by, as general guidance and not as stock. */
export const mayBeSoldAt: Readonly<Record<Category, { types: readonly StoreType[]; note: string; words: readonly string[] }>> = {
  screw: { types: ['hardware', 'diy', 'trade'], note: 'Common sizes are sold loose or in boxes; a trade supplier sells them by the box.', words: ['screw', 'fastener', 'bolt'] },
  nut: { types: ['hardware', 'diy', 'trade'], note: 'Sold with the matching screws and bolts.', words: ['nut', 'fastener', 'bolt'] },
  washer: { types: ['hardware', 'diy', 'trade'], note: 'Sold with the matching screws and bolts.', words: ['washer', 'fastener'] },
  bearing: { types: ['trade', 'hardware'], note: 'Trade and industrial suppliers are the usual place; a hardware store may carry a few common sizes.', words: ['bearing'] },
  motor: { types: ['trade'], note: 'Stepper and servo motors are usually bought from a trade or electronics supplier rather than a hardware store, and the online lookup does not search for electronics suppliers.', words: ['motor'] },
  controller: { types: ['trade'], note: 'Boards are usually bought from an electronics supplier or a maker shop. This list has no store type for those yet, so a trade supplier is the nearest, and the online lookup does not search for electronics suppliers.', words: ['electronic', 'board', 'arduino'] },
  driver: { types: ['trade'], note: 'Stepper drivers are usually bought from an electronics supplier or a maker shop. This list has no store type for those yet, so a trade supplier is the nearest, and the online lookup does not search for electronics suppliers.', words: ['electronic', 'driver', 'stepper'] },
  supply: { types: ['trade'], note: 'Power supplies are usually bought from an electronics or electrical supplier. This list has no store type for those yet, so a trade supplier is the nearest, and the online lookup does not search for them.', words: ['electronic', 'electrical', 'power supply'] },
  converter: { types: ['trade'], note: 'Converters are usually bought from an electronics supplier or a maker shop. This list has no store type for those yet, so a trade supplier is the nearest, and the online lookup does not search for electronics suppliers.', words: ['electronic', 'converter', 'regulator'] },
  estop: { types: ['trade'], note: 'Emergency stops are usually bought from an electrical or industrial controls supplier. This list has no store type for those yet, so a trade supplier is the nearest.', words: ['electrical', 'switch', 'stop'] },
  relay: { types: ['trade'], note: 'Relays are usually bought from an electronics or electrical supplier. This list has no store type for those yet, so a trade supplier is the nearest.', words: ['electronic', 'electrical', 'relay'] },
  'limit-switch': { types: ['trade', 'hardware'], note: 'Limit switches are sold by electronics and electrical suppliers, and some by hardware stores. This list has no store type for the first yet, so a trade supplier is the nearest.', words: ['electronic', 'electrical', 'switch'] },
  fuse: { types: ['hardware', 'trade'], note: 'Blade fuses are sold by hardware and auto parts stores and by electrical suppliers; the holder is bought with them.', words: ['fuse', 'electrical'] },
};

export interface BuyGroup {
  category: Category;
  label: string;
  pieces: number;
  /** Names of the standard parts, as the bill of materials gives them. */
  parts: string[];
  types: readonly StoreType[];
  note: string;
}

const order: readonly Category[] = ['screw', 'nut', 'washer', 'bearing', 'motor', 'controller', 'driver', 'supply', 'converter', 'estop', 'relay', 'limit-switch', 'fuse'];

/** The standard parts of a design, grouped by what they are. */
export function buyGroups(standard: readonly BomLine[]): BuyGroup[] {
  return order.flatMap(category => {
    const lines = standard.filter(line => line.category === category);
    if (!lines.length) return [];
    const { types, note } = mayBeSoldAt[category];
    return [{ category, label: categoryLabels[category], pieces: lines.reduce((total, line) => total + line.quantity, 0), parts: lines.map(line => line.name), types, note }];
  });
}

export interface StoreOption { shop: Shop; type: StoreType; km: number | null; mentions: boolean }

/** The listed stores of the types that may sell a part, nearest first. Without a location they keep the directory's order. */
export function storesFor(group: Pick<BuyGroup, 'category' | 'types'>, shops: readonly Shop[], from: Coordinates | null, limit = 3): StoreOption[] {
  const { words } = mayBeSoldAt[group.category];
  const options = shops.flatMap(shop => {
    const type = storeTypeOf(shop);
    return type && group.types.includes(type)
      ? [{ shop, type, km: from && shop.location ? distanceKm(from, shop.location) : null, mentions: shop.supplies.some(item => words.some(word => item.toLowerCase().includes(word))) }] : [];
  });
  return options.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity)).slice(0, limit);
}
