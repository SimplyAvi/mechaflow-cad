/* One home for how a number is shown and typed: metric or US customary.
 *
 * Everything stored stays in one fixed unit per quantity (see `stored`): millimetres,
 * kilograms, newtons, newton metres, megapascals, degrees Celsius. Only what is shown
 * and what is typed changes with the project's unit system, so switching systems, or
 * switching and switching back, never touches a saved value. See docs/units.md. */

import type { AuthoringUnit } from '../types';

export type UnitSystem = 'metric' | 'us';
export const UNIT_SYSTEMS: readonly UnitSystem[] = ['metric', 'us'];
export const unitSystemNames: Readonly<Record<UnitSystem, string>> = { metric: 'Metric', us: 'US customary' };
export const DEFAULT_UNIT_SYSTEM: UnitSystem = 'metric';

export const isUnitSystem = (value: unknown): value is UnitSystem => value === 'metric' || value === 'us';

export type Quantity = 'length' | 'area' | 'volume' | 'mass' | 'density' | 'force' | 'torque' | 'stress' | 'stiffness' | 'temperature' | 'temperatureRise' | 'current' | 'voltage' | 'power' | 'acceleration' | 'distance';

/** What a value of each quantity is stored in. */
export const stored: Readonly<Record<Quantity, string>> = {
  length: 'mm', area: 'mm²', volume: 'mm³', mass: 'kg', density: 'kg/m³', force: 'N', torque: 'N·m', stress: 'MPa', stiffness: 'N/m', temperature: '°C', temperatureRise: '°C', current: 'A', voltage: 'V', power: 'W', acceleration: 'm/s²', distance: 'km',
};

interface Unit {
  symbol: string;
  /** How many stored units one of these is. */
  per: number;
  /** Stored value at zero of this unit, for temperature: stored = value × per + offset. */
  offset?: number;
  /** Spellings that are read when typed, compared without case, spaces or punctuation. */
  spellings: readonly string[];
}

const MILE_KM = 1.609344;
const INCH = 25.4, FOOT = 304.8, POUND = 0.45359237, POUND_FORCE = 4.4482216152605;
const LBF_IN = POUND_FORCE * 0.0254, GRAVITY_FT = 0.3048;
const PSI = POUND_FORCE / (INCH * INCH);

const unit = (symbol: string, per: number, spellings: string[], offset?: number): Unit => ({ symbol, per, spellings: [symbol, ...spellings], ...offset !== undefined && { offset } });

const catalog: Readonly<Record<Quantity, Readonly<Record<string, Unit>>>> = {
  length: {
    mm: unit('mm', 1, ['millimeter', 'millimeters', 'millimetre', 'millimetres']),
    cm: unit('cm', 10, ['centimeter', 'centimeters', 'centimetre', 'centimetres']),
    m: unit('m', 1000, ['meter', 'meters', 'metre', 'metres']),
    in: unit('in', INCH, ['inch', 'inches', '"', '”', '″']),
    ft: unit('ft', FOOT, ['foot', 'feet', "'", '’', '′']),
  },
  area: {
    'mm²': unit('mm²', 1, ['mm2', 'sqmm']),
    'cm²': unit('cm²', 100, ['cm2', 'sqcm']),
    'm²': unit('m²', 1e6, ['m2', 'sqm']),
    'in²': unit('in²', INCH * INCH, ['in2', 'sqin', 'sqinch']),
    'ft²': unit('ft²', FOOT * FOOT, ['ft2', 'sqft']),
  },
  volume: {
    'mm³': unit('mm³', 1, ['mm3', 'cumm']),
    'cm³': unit('cm³', 1000, ['cm3', 'cc', 'cucm']),
    'L': unit('L', 1e6, ['l', 'liter', 'liters', 'litre', 'litres']),
    'in³': unit('in³', INCH ** 3, ['in3', 'cuin']),
    'ft³': unit('ft³', FOOT ** 3, ['ft3', 'cuft']),
    // The US liquid gallon, 231 cubic inches.
    gal: unit('gal', 231 * INCH ** 3, ['gallon', 'gallons', 'usgal']),
  },
  mass: {
    g: unit('g', 0.001, ['gram', 'grams']),
    kg: unit('kg', 1, ['kilogram', 'kilograms', 'kilo', 'kilos']),
    oz: unit('oz', POUND / 16, ['ounce', 'ounces']),
    lb: unit('lb', POUND, ['lbs', 'pound', 'pounds', 'lbm']),
  },
  density: {
    'kg/m³': unit('kg/m³', 1, ['kg/m3', 'kgm3']),
    'g/cm³': unit('g/cm³', 1000, ['g/cm3', 'g/cc']),
    'lb/in³': unit('lb/in³', POUND / (0.0254 ** 3), ['lb/in3', 'lbs/in3', 'pci']),
    'lb/ft³': unit('lb/ft³', POUND / (0.3048 ** 3), ['lb/ft3', 'lbs/ft3', 'pcf']),
  },
  force: {
    N: unit('N', 1, ['newton', 'newtons']),
    kN: unit('kN', 1000, ['kilonewton', 'kilonewtons']),
    lbf: unit('lbf', POUND_FORCE, ['lb', 'lbs', 'poundforce', 'pound', 'pounds']),
    kip: unit('kip', POUND_FORCE * 1000, ['kips', 'klbf']),
  },
  torque: {
    'N·m': unit('N·m', 1, ['nm', 'n m', 'newtonmeter', 'newtonmeters', 'newtonmetre', 'newtonmetres']),
    'N·mm': unit('N·mm', 0.001, ['nmm', 'newtonmillimeter', 'newtonmillimeters']),
    'lbf·in': unit('lbf·in', LBF_IN, ['lbin', 'inlb', 'inlbf', 'lbfin', 'inchpound', 'inchpounds', 'poundinch']),
    'lbf·ft': unit('lbf·ft', LBF_IN * 12, ['lbft', 'ftlb', 'ftlbf', 'lbfft', 'footpound', 'footpounds', 'poundfoot']),
  },
  stress: {
    Pa: unit('Pa', 1e-6, ['pascal', 'pascals', 'n/m2']),
    kPa: unit('kPa', 1e-3, ['kilopascal']),
    MPa: unit('MPa', 1, ['megapascal', 'n/mm2', 'nmm2']),
    // Gas pressure, as in an engine's cylinder, is read in bar; it is shown only where a screen asks for it by name.
    bar: unit('bar', 0.1, ['bars']),
    GPa: unit('GPa', 1000, ['gigapascal']),
    psi: unit('psi', PSI, ['lbf/in2', 'lb/in2', 'poundspersquareinch']),
    ksi: unit('ksi', PSI * 1000, ['kpsi']),
  },
  stiffness: {
    'N/m': unit('N/m', 1, ['newtonpermeter', 'newtonspermeter', 'newtonpermetre', 'newtonspermetre']),
    'lbf/in': unit('lbf/in', POUND_FORCE / (INCH / 1000), ['lb/in', 'lbs/in', 'poundsperinch']),
  },
  temperature: {
    '°C': unit('°C', 1, ['c', 'degc', 'celsius', 'centigrade', '℃']),
    '°F': unit('°F', 5 / 9, ['f', 'degf', 'fahrenheit', '℉'], -32 * 5 / 9),
    K: unit('K', 1, ['kelvin'], -273.15),
  },
  // How many degrees warmer, not a temperature: a difference has no offset, so 10 °C warmer is 18 °F warmer.
  temperatureRise: {
    '°C': unit('°C', 1, ['c', 'degc', 'celsius', 'k', 'kelvin']),
    '°F': unit('°F', 5 / 9, ['f', 'degf', 'fahrenheit']),
  },
  current: {
    A: unit('A', 1, ['amp', 'amps', 'ampere', 'amperes']),
    mA: unit('mA', 0.001, ['milliamp', 'milliamps', 'milliampere', 'milliamperes']),
  },
  // Electrical figures are the same in both systems: volts, amperes and watts are SI and used as such in the US.
  voltage: {
    mV: unit('mV', 0.001, ['millivolt', 'millivolts']),
    V: unit('V', 1, ['volt', 'volts', 'vdc']),
    kV: unit('kV', 1000, ['kilovolt', 'kilovolts']),
  },
  power: {
    mW: unit('mW', 0.001, ['milliwatt', 'milliwatts']),
    W: unit('W', 1, ['watt', 'watts']),
    kW: unit('kW', 1000, ['kilowatt', 'kilowatts']),
  },
  acceleration: {
    'm/s²': unit('m/s²', 1, ['m/s2', 'mps2']),
    'ft/s²': unit('ft/s²', GRAVITY_FT, ['ft/s2', 'fps2']),
  },
  // Between places, in a straight line: stored in kilometres, not the millimetres of a length.
  distance: {
    km: unit('km', 1, ['kilometer', 'kilometers', 'kilometre', 'kilometres']),
    mi: unit('mi', MILE_KM, ['mile', 'miles']),
  },
};

/** The unit a figure is read in when nothing says otherwise: the one on a field's label. */
const base: Readonly<Record<UnitSystem, Readonly<Record<Quantity, string>>>> = {
  metric: { length: 'mm', area: 'mm²', volume: 'cm³', mass: 'kg', density: 'kg/m³', force: 'N', torque: 'N·m', stress: 'MPa', stiffness: 'N/m', temperature: '°C', temperatureRise: '°C', current: 'A', voltage: 'V', power: 'W', acceleration: 'm/s²', distance: 'km' },
  us: { length: 'in', area: 'in²', volume: 'in³', mass: 'lb', density: 'lb/in³', force: 'lbf', torque: 'lbf·in', stress: 'psi', stiffness: 'lbf/in', temperature: '°F', temperatureRise: '°F', current: 'A', voltage: 'V', power: 'W', acceleration: 'ft/s²', distance: 'mi' },
};

/** The units a value is shown in as it grows: each is used from its `from`, in stored units. */
const ladders: Readonly<Record<UnitSystem, Readonly<Record<Quantity, ReadonlyArray<readonly [string, number]>>>>> = {
  metric: {
    length: [['mm', 0], ['m', 1000]],
    area: [['mm²', 0], ['m²', 1e6]],
    volume: [['mm³', 0], ['cm³', 1000]],
    mass: [['g', 0], ['kg', 1]],
    density: [['kg/m³', 0]],
    force: [['N', 0], ['kN', 10_000]],
    torque: [['N·m', 0]],
    stress: [['MPa', 0], ['GPa', 1000]],
    stiffness: [['N/m', 0]],
    temperature: [['°C', -Infinity]],
    temperatureRise: [['°C', 0]],
    current: [['mA', 0], ['A', 0.1]],
    voltage: [['mV', 0], ['V', 1], ['kV', 1000]],
    power: [['mW', 0], ['W', 1], ['kW', 1000]],
    acceleration: [['m/s²', 0]],
    distance: [['km', 0]],
  },
  us: {
    length: [['in', 0], ['ft', 3 * FOOT]],
    area: [['in²', 0], ['ft²', FOOT * FOOT]],
    volume: [['in³', 0], ['ft³', FOOT ** 3]],
    mass: [['oz', 0], ['lb', POUND]],
    density: [['lb/in³', 0]],
    force: [['lbf', 0]],
    torque: [['lbf·in', 0], ['lbf·ft', 100 * LBF_IN]],
    stress: [['psi', 0]],
    stiffness: [['lbf/in', 0]],
    temperature: [['°F', -Infinity]],
    temperatureRise: [['°F', 0]],
    current: [['mA', 0], ['A', 0.1]],
    voltage: [['mV', 0], ['V', 1], ['kV', 1000]],
    power: [['mW', 0], ['W', 1], ['kW', 1000]],
    acceleration: [['ft/s²', 0]],
    distance: [['mi', 0]],
  },
};

const find = (quantity: Quantity, symbol: string): Unit => {
  const found = catalog[quantity][symbol];
  if (!found) throw Error(`No ${symbol} for ${quantity}.`);
  return found;
};

/** A unit written out, as stored values and as the other way round. */
export const toStored = (quantity: Quantity, value: number, symbol: string): number => {
  const { per, offset = 0 } = find(quantity, symbol);
  return value * per + offset;
};
export const fromStored = (quantity: Quantity, value: number, symbol: string): number => {
  const { per, offset = 0 } = find(quantity, symbol);
  return (value - offset) / per;
};
/** A value in one unit as another. */
export const convert = (quantity: Quantity, value: number, from: string, to: string): number => fromStored(quantity, toStored(quantity, value, from), to);

/** The unit a field of this quantity is labelled with in this system. */
export const baseUnit = (quantity: Quantity, system: UnitSystem): string => base[system][quantity];

/** The unit a stored value is shown in: the largest of the system's ladder it reaches. */
export function unitFor(quantity: Quantity, value: number, system: UnitSystem): string {
  const ladder = ladders[system][quantity];
  const size = quantity === 'temperature' ? value : Math.abs(value);
  let chosen = ladder[0]![0];
  for (const [symbol, from] of ladder) if (size >= from) chosen = symbol;
  return chosen;
}

export interface FormatOptions {
  /** Show it in this unit, whatever its size. */
  unit?: string;
  /** Significant figures; 3 unless said. */
  digits?: number;
  /** Comma between thousands; on unless said. */
  grouping?: boolean;
}
export interface Figure { value: number; unit: string; text: string }

const numbers = new Map<string, Intl.NumberFormat>();
function figureText(value: number, digits: number, grouping: boolean): string {
  // What is too small to read as a decimal is written as a power of ten, as 1.2E-5.
  const tiny = value !== 0 && Math.abs(value) < 0.001;
  const key = `${digits}${grouping}${tiny}`;
  let format = numbers.get(key);
  if (!format) {
    numbers.set(key, format = new Intl.NumberFormat('en-US', tiny
      ? { maximumSignificantDigits: Math.min(digits, 2), notation: 'scientific' }
      : { maximumSignificantDigits: digits, useGrouping: grouping }));
  }
  // A figure that rounds to nothing is not "-0".
  return format.format(value + 0).replace(/^-(?=0(\.0*)?$)/, '');
}

/** A stored value as a figure and its unit: `{ value: 1.12, unit: 'lbf', text: '1.12 lbf' }`. */
export function format(quantity: Quantity, stored: number, system: UnitSystem, options: FormatOptions = {}): Figure {
  if (!Number.isFinite(stored)) return { value: stored, unit: options.unit ?? base[system][quantity], text: '-' };
  const symbol = options.unit ?? unitFor(quantity, stored, system);
  const value = fromStored(quantity, stored, symbol);
  const shown = Number(figureText(value, options.digits ?? 3, false).replace(/,/g, ''));
  return { value: shown, unit: symbol, text: `${figureText(value, options.digits ?? 3, options.grouping ?? true)} ${symbol}` };
}
/** `format(...).text`. */
export const text = (quantity: Quantity, stored: number, system: UnitSystem, options?: FormatOptions): string => format(quantity, stored, system, options).text;
/** The figure alone, in the unit `unit` or the system's base unit for the quantity. */
export const figure = (quantity: Quantity, stored: number, system: UnitSystem, options: FormatOptions = {}): string => {
  const shown = format(quantity, stored, system, { ...options, unit: options.unit ?? base[system][quantity] });
  return shown.text.slice(0, shown.text.length - shown.unit.length - 1);
};

/* Typed values. */

const compact = (value: string): string => value.toLowerCase().replace(/[\s.·⋅*×\-_°]/g, '').replace(/²/g, '2').replace(/³/g, '3');

/** Spelling to unit, per quantity. Degrees are dropped from both sides, so "°C", "degC" and "c" read alike. */
const spelled: Readonly<Record<Quantity, ReadonlyMap<string, string>>> = Object.fromEntries(
  (Object.keys(catalog) as Quantity[]).map(quantity => {
    const map = new Map<string, string>();
    for (const [symbol, entry] of Object.entries(catalog[quantity])) {
      for (const spelling of entry.spellings) {
        const key = compact(spelling);
        if (key && !map.has(key)) map.set(key, symbol);
      }
    }
    return [quantity, map];
  })) as unknown as Record<Quantity, ReadonlyMap<string, string>>;

export type Parsed = { ok: true; value: number; unit: string; typedUnit: boolean } | { ok: false; reason: string };

const NUMBER = String.raw`[-+−]?(?:\d+(?:\.\d*)?|\.\d+)`;
const FRACTION = String.raw`[-+−]?(?:\d+\s+)?\d+\s*/\s*\d+`;
const LEADING = new RegExp(String.raw`^\s*(${FRACTION}|${NUMBER})`);
// A number starts a new term after a space or after a quote mark, as in 5'6": never inside a unit such as m3.
const NEXT_TERM = new RegExp(String.raw`(?:(?<=\s)|(?<=['"’”′″]))(?:${FRACTION}|${NUMBER})`, 'g');

function readNumber(source: string): number | null {
  const text = source.replace(/−/g, '-').replace(/\s+/g, ' ').trim();
  const fraction = /^([-+]?)(?:(\d+) )?(\d+) ?\/ ?(\d+)$/.exec(text);
  if (fraction) {
    const [, sign, whole, top, bottom] = fraction;
    if (Number(bottom) === 0) return null;
    return (sign === '-' ? -1 : 1) * (Number(whole ?? 0) + Number(top) / Number(bottom));
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** Reads what was typed as a stored value. A bare number is in `options.unit`, or the system's
 * base unit for the quantity; a number with a unit of either system is converted, so "5 lbf" and
 * "2 in" work in a metric project. "5 ft 6 in" and "1 lb 8 oz" add up. */
export function parse(quantity: Quantity, input: string, system: UnitSystem, options: { unit?: string } = {}): Parsed {
  const typed = input.trim();
  if (!typed) return { ok: false, reason: 'Type a number.' };
  const fallback = options.unit ?? base[system][quantity];
  const invalid = { ok: false, reason: `“${typed}” is not a number with a unit.` } as const;
  const terms: Array<{ value: number; symbol: string | null }> = [];
  let at = 0;
  while (at < typed.length && typed.slice(at).trim()) {
    const lead = LEADING.exec(typed.slice(at));
    const value = lead && readNumber(lead[1]!);
    if (!lead || value === null) return invalid;
    at += lead[0].length;
    NEXT_TERM.lastIndex = at;
    const next = NEXT_TERM.exec(typed);
    const end = next ? next.index : typed.length;
    const word = typed.slice(at, end).trim();
    at = end;
    let symbol: string | null = null;
    if (word) {
      symbol = spelled[quantity].get(compact(word)) ?? null;
      if (!symbol) return { ok: false, reason: `“${word}” is not a ${quantity} unit this field reads.` };
    }
    terms.push({ value, symbol });
  }
  if (!terms.length) return invalid;
  if (terms.length > 1) {
    const symbols = terms.map(term => term.symbol);
    const compoundable = new Set(['ft', 'in', 'lb', 'oz']);
    if (symbols.some(symbol => symbol === null || !compoundable.has(symbol)) || new Set(symbols).size !== symbols.length) {
      return { ok: false, reason: `“${typed}” is more than one number.` };
    }
  }
  // Twelve figures drop the noise of the conversion, so "3 in" is stored as 76.2 and not 76.19999999999999.
  const total = Number(terms.reduce((sum, term) => sum + toStored(quantity, term.value, term.symbol ?? fallback), 0).toPrecision(12));
  if (!Number.isFinite(total)) return { ok: false, reason: `“${typed}” is too large.` };
  return { ok: true, value: total, unit: terms[0]!.symbol ?? fallback, typedUnit: terms.some(term => term.symbol !== null) };
}

/** The label a field of this quantity carries in this system: "Size (lbf)". */
export const fieldLabel = (name: string, quantity: Quantity, system: UnitSystem): string => `${name} (${base[system][quantity]})`;

/** The input's prefilled text: the stored value in the base unit, to six figures. */
export function fieldValue(quantity: Quantity, stored: number, system: UnitSystem, unitOverride?: string): string {
  const symbol = unitOverride ?? base[system][quantity];
  const value = fromStored(quantity, stored, symbol);
  // What the user reads and edits; `readField` gives back the stored number when this is left as it is.
  return String(Number(value.toPrecision(6)));
}

/** The stored value for a field left as it was prefilled, so reading it back does not move the stored number. */
export function readField(quantity: Quantity, input: string, original: number | undefined, system: UnitSystem, options: { unit?: string } = {}): Parsed {
  const result = parse(quantity, input, system, options);
  if (!result.ok || original === undefined || result.typedUnit) return result;
  const unitSymbol = options.unit ?? base[system][quantity];
  // Left as prefilled: the same text as the stored value gives, so it is the stored value.
  return input.trim() === fieldValue(quantity, original, system, unitSymbol) ? { ...result, value: original } : result;
}

/** The ribbon's length choices that belong to a system. */
export const lengthUnitsOf = (system: UnitSystem): readonly AuthoringUnit[] => system === 'us' ? ['in'] : ['mm', 'cm', 'm'];
/** The length unit shown: the document's own when the system has it, otherwise the system's usual one. */
export const effectiveLengthUnit = (system: UnitSystem, documentUnit: AuthoringUnit): AuthoringUnit =>
  lengthUnitsOf(system).includes(documentUnit) ? documentUnit : system === 'us' ? 'in' : 'mm';

/** The functions above with the system already chosen, for code that shows many figures. */
export interface Units {
  system: UnitSystem;
  /** "4.5 lbf". */
  text: (quantity: Quantity, stored: number, options?: FormatOptions) => string;
  format: (quantity: Quantity, stored: number, options?: FormatOptions) => Figure;
  /** "4.5 lbf" in the system's base unit whatever the size, for figures that sit under a heading naming the unit. */
  fixed: (quantity: Quantity, stored: number, options?: FormatOptions) => string;
  /** "4.5", for a column or a field headed with its unit. */
  figure: (quantity: Quantity, stored: number, options?: FormatOptions) => string;
  /** The unit a field of this quantity is labelled with: "lbf". */
  unit: (quantity: Quantity) => string;
  /** "Size (lbf)". */
  label: (name: string, quantity: Quantity) => string;
  /** What a field is prefilled with for this stored value. */
  value: (quantity: Quantity, stored: number, unit?: string) => string;
  /** "5.2 km" or "3.2 mi" for a straight-line distance stored in km: two figures below 100 in the unit shown, three above. */
  distance: (km: number) => string;
  /** A sentence written in metric, with its figures shown in the system. */
  prose: (sentence: string) => string;
  /** What was typed, as a stored value; "5 lbf" and "2 in" work in either system. */
  parse: (quantity: Quantity, input: string, options?: { unit?: string }) => Parsed;
  /** What was typed in a prefilled field: the stored number again if it was left as it was. */
  read: (quantity: Quantity, input: string, original: number | undefined, options?: { unit?: string }) => Parsed;
}

export const unitsFor = (system: UnitSystem): Units => ({
  system,
  text: (quantity, value, options) => text(quantity, value, system, options),
  format: (quantity, value, options) => format(quantity, value, system, options),
  figure: (quantity, value, options) => figure(quantity, value, system, options),
  fixed: (quantity, value, options) => text(quantity, value, system, { ...options, unit: options?.unit ?? base[system][quantity] }),
  unit: quantity => baseUnit(quantity, system),
  label: (name, quantity) => fieldLabel(name, quantity, system),
  value: (quantity, value, unit) => fieldValue(quantity, value, system, unit),
  distance: km => text('distance', km, system, { digits: fromStored('distance', km, base[system].distance) < 100 ? 2 : 3 }),
  prose: sentence => localizeText(sentence, system),
  parse: (quantity, input, options) => parse(quantity, input, system, options),
  read: (quantity, input, original, options) => readField(quantity, input, original, system, options),
});

export const METRIC: Units = unitsFor('metric');
export const US_CUSTOMARY: Units = unitsFor('us');

/* Prose that was written in metric. Sentences saved in a document, or built far from the screen
 * (why a load was proposed, what a check found, a rule's limit), are written once in metric. On the
 * way to a US customary screen the figures in them are converted, so no metric number is left. */

/** Each unit prose is written in, its quantity, and the unit it is in the catalog when it is written another way. */
const proseUnits: ReadonlyArray<readonly [string, Quantity, string?]> = [
  ['kg/m³', 'density'], ['g/cm³', 'density'], ['m/s²', 'acceleration'], ['N·m', 'torque'], ['N·mm', 'torque'], ['Nm', 'torque'],
  ['km', 'distance'], ['mm²', 'area'], ['cm²', 'area'], ['m²', 'area'], ['mm³', 'volume'], ['cm³', 'volume'],
  ['MPa', 'stress'], ['GPa', 'stress'], ['kPa', 'stress'], ['N/mm²', 'stress', 'MPa'], ['N/m', 'stiffness'], ['kN', 'force'], ['N', 'force'],
  ['kg', 'mass'], ['g', 'mass'], ['°C', 'temperature'], ['mm', 'length'], ['cm', 'length'], ['m', 'length'],
];
const proseQuantity = new Map(proseUnits.map(([symbol, quantity, as]) => [symbol, { quantity, as: as ?? symbol }]));
const SEPARATOR = String.raw`(?:\s*(?:×|x|to|–|-)\s*|\s+and\s+)`;
const PROSE_NUMBER = String.raw`[-−]?\d[\d,]*(?:\.\d+)?`;
const PROSE = new RegExp(
  String.raw`(?<![\w.])(${PROSE_NUMBER}(?:${SEPARATOR}${PROSE_NUMBER})*)\s*(${proseUnits.map(([symbol]) => symbol.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})(?![\w²³/·])`, 'g');

/** A number to `digits` figures, with no unit, for prose. */
const plain = (value: number, digits: number): string => figureText(value, digits, true);

/** The figures of a sentence written in metric, shown in the system. Metric is returned as it is. */
export function localizeText(source: string, system: UnitSystem): string {
  if (system === 'metric' || !source) return source;
  return source.replace(PROSE, (whole, group: string, symbol: string) => {
    const { quantity, as } = proseQuantity.get(symbol)!;
    const numbers = group.split(new RegExp(`(${SEPARATOR})`)).map((part, i) => i % 2 === 0 ? Number(part.replace(/,/g, '').replace('−', '-')) : part);
    const values = numbers.filter((part): part is number => typeof part === 'number');
    if (values.some(value => !Number.isFinite(value))) return whole;
    const inStored = values.map(value => toStored(quantity, value, as));
    const unit = unitFor(quantity, quantity === 'temperature' ? Math.max(...inStored) : Math.max(...inStored.map(Math.abs)), 'us');
    let at = 0;
    const shown = numbers.map(part => typeof part === 'number' ? plain(fromStored(quantity, inStored[at++]!, unit), 3) : part).join('');
    return `${shown} ${unit}`;
  });
}
