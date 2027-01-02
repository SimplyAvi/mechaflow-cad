/* Where a standard part may be bought: the kinds of store that may sell it, and which of the
 * user's listed stores are of those kinds, nearest first. This says where to ask, never what
 * is in stock or what it costs: no list here knows either. */

import type { BomLine } from '../library/bom';
import { categoryLabels, type Category } from '../library/catalog';
import { shaftPartLabels, type ShaftPartKind } from '../library/shaftStandards';
import type { HarnessLine } from '../precision/harness';
import { distanceKm } from '../shops/estimate';
import type { Coordinates, Shop } from '../shops/schema';
import { storeTypeOf, type StoreType } from '../shops/storeTypes';

/** What a design buys: a library part's category, or the harness's wire and connectors, which are bought by the length and the piece. */
export type BuyKind = Category | ShaftPartKind | 'wire' | 'connector';
export const buyKindLabels: Readonly<Record<BuyKind, string>> = { ...categoryLabels, ...shaftPartLabels, wire: 'Wire', connector: 'Connectors' };

/** What each kind of standard part is usually sold by, as general guidance and not as stock. */
export const mayBeSoldAt: Readonly<Record<BuyKind, { types: readonly StoreType[]; note: string; words: readonly string[] }>> = {
  screw: { types: ['hardware', 'diy', 'trade'], note: 'Common sizes are sold loose or in boxes; a trade supplier sells them by the box.', words: ['screw', 'fastener', 'bolt'] },
  nut: { types: ['hardware', 'diy', 'trade'], note: 'Sold with the matching screws and bolts.', words: ['nut', 'fastener', 'bolt'] },
  washer: { types: ['hardware', 'diy', 'trade'], note: 'Sold with the matching screws and bolts.', words: ['washer', 'fastener'] },
  pin: { types: ['hardware', 'trade'], note: 'A hardware shop may hold a few sizes; an engineering or fastener supplier stocks the standard range.', words: ['pin', 'fastener'] },
  insert: { types: ['trade', 'electronics', 'hardware'], note: 'Heat-set inserts are sold by 3D printing and fastener suppliers, usually in assortments.', words: ['insert', 'fastener', '3d print'] },
  rivet: { types: ['hardware', 'diy', 'trade'], note: 'Blind rivets are sold in packs by hardware stores and fastener suppliers; setting them takes a rivet tool.', words: ['rivet', 'fastener'] },
  spring: { types: ['trade'], note: 'Die springs are sold by tooling and spring suppliers, by the piece.', words: ['spring', 'tooling'] },
  coupling: { types: ['trade', 'electronics'], note: 'Shaft couplings are sold by power-transmission and motion suppliers. The hubs and the spider are ordered separately.', words: ['coupling', 'power transmission', 'bearing', 'motion'] },
  key: { types: ['trade', 'hardware'], note: 'Key stock is sold by the length and cut to size; bearing and power-transmission suppliers also sell cut keys.', words: ['key stock', 'keystock', 'bearing', 'power transmission'] },
  'retaining-ring': { types: ['trade', 'hardware'], note: 'Retaining rings (circlips) are sold by fastener and bearing suppliers, by the piece or in assortments; fitting them takes circlip pliers.', words: ['circlip', 'retaining ring', 'fastener', 'bearing'] },
  bearing: { types: ['trade', 'hardware'], note: 'Trade and industrial suppliers are the usual place; a hardware store may carry a few common sizes.', words: ['bearing'] },
  cable: { types: ['trade', 'hardware'], note: 'Wire rope and braided cord are sold by the length; a marine, rigging or hardware supplier cuts them and may fit the ends.', words: ['rope', 'rigging', 'wire', 'marine'] },
  motor: { types: ['trade', 'electronics'], note: 'Stepper and servo motors are usually bought from a trade or electronics supplier rather than a hardware store.', words: ['motor'] },
  controller: { types: ['electronics'], note: 'Boards are usually bought from an electronics supplier or a maker shop.', words: ['controller', 'board', 'arduino', 'electronic'] },
  driver: { types: ['electronics'], note: 'Stepper drivers are usually bought from an electronics supplier or a maker shop.', words: ['electronic', 'driver', 'stepper'] },
  supply: { types: ['electronics', 'electrical'], note: 'Power supplies are usually bought from an electronics or electrical supplier.', words: ['power suppl', 'electronic', 'electrical'] },
  converter: { types: ['electronics'], note: 'Converters are usually bought from an electronics supplier or a maker shop.', words: ['converter', 'regulator', 'electronic'] },
  estop: { types: ['electrical', 'electronics', 'trade'], note: 'Emergency stops are usually bought from an electrical or industrial controls supplier.', words: ['emergency stop', 'e-stop', 'electrical', 'switch'] },
  relay: { types: ['electronics', 'electrical'], note: 'Relays are usually bought from an electronics or electrical supplier.', words: ['electronic', 'electrical', 'relay'] },
  'limit-switch': { types: ['electronics', 'electrical', 'hardware'], note: 'Limit switches are sold by electronics and electrical suppliers, and some by hardware stores.', words: ['limit switch', 'end stop', 'switch', 'electronic', 'electrical'] },
  fuse: { types: ['electrical', 'hardware', 'electronics'], note: 'Blade fuses are sold by hardware and auto parts stores and by electrical suppliers; the holder is bought with them.', words: ['fuse', 'electrical'] },
  sensor: { types: ['electronics'], note: 'Sensor breakout boards are usually bought from an electronics supplier or a maker shop.', words: ['sensor', 'electronic', 'imu', 'accelerometer'] },
  extrusion: { types: ['trade', 'electronics'], note: 'Slotted aluminium extrusion is sold by motion, framing and maker suppliers, in set lengths or cut to order.', words: ['extrusion', 'aluminium', 'aluminum', 'profile'] },
  plunger: { types: ['trade'], note: 'Ball plungers are sold by tooling and workholding suppliers, by the piece.', words: ['plunger', 'tooling'] },
  tube: { types: ['trade', 'electronics'], note: 'Carbon tube is sold by composites suppliers, in set lengths of a metre or two, and some makers and hobby shops.', words: ['carbon', 'tube', 'composite'] },
  cell: { types: ['electronics', 'trade'], note: 'Lithium cells are sold by battery and electronics suppliers, usually in a minimum number. Buy from the maker or an authorised reseller, and check the cell against its datasheet.', words: ['battery', 'cell', 'lithium', 'electronic'] },
  battery: { types: ['electronics', 'trade'], note: 'A pack is built from cells with a holder or welded tabs and a protection board, or bought ready made from a battery maker. The mass here is the cells only.', words: ['battery', 'pack', 'lithium', 'electronic'] },
  'constant-force': { types: ['trade'], note: 'Constant-force springs are sold by spring and industrial suppliers, by the piece.', words: ['spring', 'industrial'] },
  buckle: { types: ['trade', 'hardware'], note: 'Webbing buckles are sold by outdoor fabric, sewing and strap suppliers, by the piece; some hardware stores carry the common widths.', words: ['buckle', 'webbing', 'strap', 'outdoor', 'sewing'] },
  phone: { types: ['electronics'], note: 'A phone in a design stands for one you already have.', words: ['phone', 'electronic'] },
  wire: { types: ['electronics', 'electrical', 'hardware'], note: 'Hookup wire is sold by the metre or foot, by gauge and colour, by electronics and electrical suppliers and some hardware stores. The lengths here are the cut lengths of your wiring, so buy a little more.', words: ['wire', 'cable', 'electronic', 'electrical'] },
  connector: { types: ['electronics', 'electrical'], note: 'Connectors and crimp terminals are sold by electronics and electrical suppliers, by the piece or in assortments. Check the housing and pin pitch against the part’s datasheet.', words: ['connector', 'terminal', 'electronic', 'electrical'] },
};

export interface BuyGroup {
  category: BuyKind;
  label: string;
  /** Pieces to buy; null for wire, which is bought by length. */
  pieces: number | null;
  /** Wire to buy, in millimetres of cut length, for the wire group only. */
  lengthMm?: number;
  /** Names of the standard parts, as the bill of materials gives them. */
  parts: string[];
  types: readonly StoreType[];
  note: string;
}

const order: readonly BuyKind[] = ['screw', 'nut', 'washer', 'pin', 'insert', 'rivet', 'spring', 'coupling', 'key', 'retaining-ring', 'bearing', 'cable', 'extrusion', 'tube', 'plunger', 'constant-force', 'buckle', 'cell', 'battery', 'motor', 'controller', 'driver', 'supply', 'converter', 'estop', 'relay', 'limit-switch', 'fuse', 'sensor', 'wire', 'connector'];

/** The standard parts and the harness of a design, grouped by what they are. Wire is told by its gauge and colour, connectors by type and pins. */
export function buyGroups(standard: readonly BomLine[], harness: readonly HarnessLine[] = []): BuyGroup[] {
  return order.flatMap((category): BuyGroup[] => {
    const { types, note } = mayBeSoldAt[category], label = buyKindLabels[category];
    if (category === 'wire' || category === 'connector') {
      const lines = harness.filter(line => line.item === (category === 'wire' ? 'Wire' : 'Connector'));
      if (!lines.length) return [];
      const total = lines.reduce((sum, line) => sum + line.quantity, 0);
      return [category === 'wire'
        ? { category, label, pieces: null, lengthMm: total, parts: lines.map(line => line.description), types, note }
        : { category, label, pieces: total, parts: lines.map(line => line.description), types, note }];
    }
    const lines = standard.filter(line => line.category === category);
    if (!lines.length) return [];
    return [{ category, label, pieces: lines.reduce((total, line) => total + line.quantity, 0), parts: lines.map(line => line.name), types, note }];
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
