/* Finding a standard part without knowing its exact name: everyday words, sizes written
 * the way people say them, and filters by measurement or need. */
import { categoryLabels, items, type Category, type LibraryItem } from './catalog';
import { fitsFilter, isFiltering, measurementsOf, motorKind, type PartFilter } from './measure';
import { pinOfItemId } from './standards';
import type { PinType } from '../precision/documents';

/** What people call each kind of part, besides what the catalog calls it. Search reads these. */
const everyday: Record<Category, string[]> = {
  screw: ['bolt', 'cap screw', 'allen screw', 'allen bolt', 'allen key', 'hex key', 'hex socket', 'socket head', 'machine screw', 'fastener', 'metric screw', 'threaded'],
  nut: ['hex nut', 'fastener', 'threaded'],
  washer: ['flat washer', 'plain washer', 'fastener', 'spacer ring'],
  pin: ['fastener'],
  insert: ['heat set insert', 'heat-set', 'brass insert', 'threaded insert', 'nut insert', 'melt in', '3d print', 'fastener', 'threaded'],
  rivet: ['pop rivet', 'blind rivet', 'riveting', 'fastener'],
  spring: ['die spring', 'compression spring', 'coil spring', 'return spring', 'preload'],
  coupling: ['coupler', 'shaft coupler', 'jaw coupling', 'spider coupling', 'shaft'],
  bearing: ['ball bearing', 'wheel bearing', 'skate bearing', 'radial bearing', 'rotary support', 'axle', 'shaft support', 'shaft'],
  cable: ['tendon', 'tension wire', 'wire rope', 'cord', 'string', 'aircraft cable', 'dyneema', 'spectra', 'bowden'],
  motor: ['shaft', 'output shaft', 'actuator', 'drive'],
  controller: ['microcontroller', 'control board', 'motion controller', 'mcu', 'electronics'],
  driver: ['stepper driver', 'driver board', 'step stick', 'stepstick', 'carrier', 'electronics'],
  supply: ['psu', 'smps', 'switching supply', 'mains supply', 'ac dc', 'mains', 'electronics'],
  converter: ['dc dc', 'buck', 'step down', 'regulator', 'voltage regulator', 'electronics'],
  estop: ['e-stop', 'estop', 'kill switch', 'panic button', 'mushroom button', 'mushroom', 'stop button', 'emergency button', 'electronics'],
  relay: ['contactor', 'switching relay', 'power relay', 'electronics'],
  'limit-switch': ['end stop', 'endstop', 'micro switch', 'microswitch', 'snap-action', 'homing switch', 'bump switch', 'electronics'],
  fuse: ['blade fuse', 'circuit protection', 'overcurrent', 'automotive fuse', 'electronics'],
  sensor: ['imu', 'accelerometer', 'gyroscope', 'gyro', 'inertial', 'tilt sensor', 'wrist sensor', 'electronics'],
  extrusion: ['2020', 'aluminium profile', 'aluminum extrusion', 't-slot', 'v-slot', 'frame'],
  plunger: ['spring plunger', 'ball catch', 'detent', 'indexing plunger', 'click'],
  tube: ['carbon tube', 'carbon fibre tube', 'carbon fiber tube', 'composite tube', 'boom', 'link', 'arm tube', 'roll wrapped'],
  cell: ['21700', 'li-ion', 'lithium ion', 'lithium cell', 'battery cell', 'molicel', 'rechargeable'],
  battery: ['battery', 'battery pack', 'li-ion pack', 'lithium pack', 'lipo', 'power pack'],
  'constant-force': ['constant force spring', 'strip spring', 'take-up spring', 'cable tension', 'negator'],
  buckle: ['side release', 'side-release', 'clip', 'clasp', 'strap buckle', 'belt buckle', 'webbing', 'quick release'],
  phone: ['smartphone', 'iphone', 'mobile', 'camera'],
};
const everydayByKind: Record<string, string[]> = {
  stepper: ['stepper', 'step motor', 'printer motor', 'cnc motor'],
  'dc-gearmotor': ['gearmotor', 'gear motor', 'geared motor', 'gearbox', 'dc motor', 'brushed motor', 'wheel drive', 'encoder'],
  servo: ['servo', 'hobby servo', 'rc servo', 'servo motor', 'positional'],
  'industrial-servo': ['servo', 'servo motor', 'closed loop', 'integrated servo'],
  actuator: ['actuator', 'robot actuator', 'joint module', 'joint motor', 'qdd', 'quasi direct drive', 'integrated actuator', 'planetary', 'can bus', 'exoskeleton', 'servo motor'],
};
const dowelWords = ['dowel', 'dowel pin', 'parallel pin', 'locating pin', 'alignment pin'];
const everydayByPin: Record<PinType, string[]> = {
  'dowel-hardened': dowelWords,
  dowel: dowelWords,
  clevis: ['clevis', 'clevis pin', 'pivot pin', 'hinge pin'],
};
/** One part that has a famous use outside the workshop. */
const famousFor: Record<string, string[]> = { 'bearing-608zz': ['skateboard', 'roller skate', 'fidget spinner'] };

/** The everyday words that find an item, for the detail to show and for search to match. */
export function aliasesOf(item: LibraryItem): string[] {
  const kind = motorKind(item), pin = pinOfItemId(item.itemId);
  return [...everyday[item.category], ...kind ? everydayByKind[kind] ?? [] : [], ...pin ? everydayByPin[pin.type] : [], ...famousFor[item.itemId] ?? []];
}

const MM_PER_INCH = 25.4;
const normal = (text: string) => text.toLowerCase().replace(/×/g, 'x').replace(/[Øø]/g, '').replace(/\s+/g, ' ').trim();
/** A search reads "5 mm" as "5mm", "0.2 in" as "0.2in", and a plural as its singular. */
const wordsOf = (query: string) => normal(query).replace(/(\d)\s+(mm|in)\b/g, '$1$2').split(' ').filter(Boolean);
const singular = (word: string) => word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;

const corpus = new Map<string, string>();
function textOf(item: LibraryItem): string {
  let text = corpus.get(item.itemId);
  if (text === undefined) {
    text = normal([
      item.name, item.designation, item.frame ?? '', categoryLabels[item.category], item.thread ?? '',
      item.thread && item.lengthMm ? `${item.thread}x${item.lengthMm}` : '', ...aliasesOf(item),
    ].join(' '));
    corpus.set(item.itemId, text);
  }
  return text;
}

/** A size written with its unit, as in "5mm" or "0.2in", names a dimension of the part as well as a word in it. */
function hasMeasure(item: LibraryItem, word: string): boolean {
  const match = /^(\d+(?:\.\d+)?)(mm|in)$/.exec(word);
  if (!match) return false;
  const inches = match[2] === 'in';
  const want = Number(match[1]) * (inches ? MM_PER_INCH : 1);
  // A decimal inch is a rounder figure than a millimetre one: 0.2 in is 5.08 mm, and means a 5 mm part.
  const tolerance = inches ? 0.3 : 0.05;
  return Object.values(measurementsOf(item)).some(have => Math.abs(have - want) < tolerance);
}

/** Every word of the query must find the item: in its name, designation, category, an everyday
 * word for it, or as a size it has. A filter then narrows what the words found. */
export function searchItems(query: string, category: Category | 'all' = 'all', filter: PartFilter = {}): LibraryItem[] {
  const words = wordsOf(query);
  return items.filter(item => {
    if (category !== 'all' && item.category !== category) return false;
    if (isFiltering(filter) && !fitsFilter(item, filter)) return false;
    const text = textOf(item);
    return words.every(word => text.includes(word) || text.includes(singular(word)) || hasMeasure(item, word));
  });
}
