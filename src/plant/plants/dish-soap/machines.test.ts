/* The dish soap plant's machines: every machine the brief's start list names has a data sheet with all nine parts,
 * each sheet has its place in the simulation, and each figure says what it rests on. */
import { describe, expect, it } from 'vitest';
import { checkDefinition, type Basis, type DataSheet, type Fact } from '../../sim';
import { dishSoapPlant } from './index';
import { sources } from './sources';

const sheets = dishSoapPlant.machines!;
const sheet = (tag: string): DataSheet => sheets.find(candidate => candidate.tag === tag)!;

/** The brief's start list of machines, each with the tags of the data sheets that cover it (docs/dish-soap-plant.md). */
const START_LIST: Array<[string, string[]]> = [
  ['bulk tanker unloading station', ['U-101']],
  ['raw material bulk tanks: SLES paste, LABSA, 50% sodium hydroxide, and the betaine', ['TK-111', 'TK-112', 'TK-113', 'TK-114']],
  ['drum and IBC station', ['U-115']],
  ['minor-ingredient day tanks: fragrance, dye, preservative, citric acid', ['TK-121 to TK-124']],
  ['salt brine dissolver', ['TK-131']],
  ['water treatment and purified water tank', ['F-201', 'SF-202', 'RO-203', 'UV-204', 'TK-205 and P-206']],
  ['hot water and a heat exchanger', ['HW-721 and E-722']],
  ['weigh and dosing skid', ['WD-301']],
  ['neutralisation reactor with cooling jacket', ['R-311']],
  ['main batch mixer with agitator and high-shear head', ['M-321']],
  ['transfer pumps', ['P-101 to P-502']],
  ['inline viscometer and pH probe', ['AT-323 and AT-324']],
  ['bag filter', ['F-331']],
  ['deaerator', ['DA-341']],
  ['finished-product holding tanks, and the rework tank', ['TK-361 and TK-362', 'TK-363']],
  ['quality lab', ['QC-371']],
  ['bottle unscrambler', ['UN-401']],
  ['air rinser', ['AR-402']],
  ['filler', ['FL-403']],
  ['capper', ['CP-404']],
  ['labeller', ['LB-405']],
  ['lot and date coder', ['CD-406']],
  ['checkweigher with reject', ['CW-407']],
  ['vision inspection', ['VI-408']],
  ['conveyors with accumulation', ['CV-409']],
  ['case erector, case packer and case sealer', ['CE-410, PK-411 and CS-412']],
  ['palletiser', ['PZ-413']],
  ['stretch wrapper and pallet labeller', ['SW-414 and PL-415']],
  ['clean-in-place skid', ['CIP-501']],
  ['wastewater pretreatment', ['WW-601']],
  ['utilities: compressor and dryer, chiller, electrical supply', ['AC-701 and AD-702', 'CH-711', 'EL-731']],
  ['control system', ['PLC-801 to CMMS-806']],
];

const FACT_PARTS = ['capacity', 'materials', 'drive', 'instruments', 'interlocks', 'hazards'] as const;

/** A fact's words without what is a name and no figure: a tag (TT-311A, WT-121 to 124) and the steel grade 316L. */
const withoutNames = (text: string): string => text.replace(/\b[A-Z]{1,5}-\d+[A-Z]?(?: (?:to|and) \d+)?/g, '').replaceAll('316L', '');
/** A number with a unit of measure, as against a standard's number or a stop category. */
const QUANTITY = /(?<![A-Za-z-])\d[\d,.]*\s?(?:%|°C|K|kg|g|t|L|mL|m³|m|mm|µm|kW|kVA|kWh|MJ|bar|V|Hz|rpm|min|s|h|hours|bottles|cases)(?![A-Za-z0-9])/;
/** Capacity, rate, drive and power are figures wherever they hold a number; elsewhere a figure is a quantity. */
const isFigure = (part: (typeof FACT_PARTS)[number], text: string): boolean =>
  (part === 'capacity' || part === 'drive' ? /\d/ : QUANTITY).test(withoutNames(text));

describe('the dish soap plant\'s machines', () => {
  // Intent: the goal's requirement 1, "every machine the process needs, each with a data sheet", and its start list.
  it('has a data sheet for every machine of the start list, and no other', () => {
    for (const [machine, tags] of START_LIST) {
      for (const tag of tags) expect(sheets.some(candidate => candidate.tag === tag), `${machine}: ${tag}`).toBe(true);
    }
    expect(sheets.map(candidate => candidate.tag).sort()).toEqual(START_LIST.flatMap(([, tags]) => tags).sort());
    expect(sheets).toHaveLength(42);
  });

  // Intent: requirement 1's nine parts: "purpose, capacity and rate, materials of construction, drive and power,
  // instruments and signals, interlocks, failure modes, maintenance plan, hazards".
  it('fills all nine parts of every data sheet', () => {
    for (const machine of sheets) {
      expect(machine.purpose.trim(), `${machine.tag} purpose`).not.toBe('');
      for (const part of FACT_PARTS) {
        expect(machine[part].length, `${machine.tag} ${part}`).toBeGreaterThan(0);
        for (const fact of machine[part]) expect(fact.text.trim(), `${machine.tag} ${part}`).not.toBe('');
      }
      expect(machine.failureModes.length, `${machine.tag} failure modes`).toBeGreaterThan(0);
      for (const mode of machine.failureModes) expect(mode.name.trim(), `${machine.tag} failure mode`).not.toBe('');
      expect(machine.maintenance.length, `${machine.tag} maintenance`).toBeGreaterThan(0);
      for (const task of machine.maintenance) {
        expect(task.task.trim(), `${machine.tag} task`).not.toBe('');
        expect(task.by.length, `${machine.tag}: ${task.task}`).toBeGreaterThan(0);
        expect(Object.keys(task.every).length, `${machine.tag}: ${task.task}`).toBeGreaterThan(0);
      }
    }
  });

  // Intent: the step's "every machine of docs/dish-soap-plant.md as stations, tanks and buffers": a sheet is found on
  // the floor, and nothing runs on the floor without a sheet. The supply and the controls are the simulation's own
  // work, and say so.
  it('places every machine in the simulation, or says why it is outside the flow', () => {
    expect(checkDefinition(dishSoapPlant)).toEqual([]);
    expect(sheets.filter(machine => machine.at.length === 0).map(machine => machine.tag)).toEqual(['EL-731', 'PLC-801 to CMMS-806']);
    expect(sheet('EL-731').outside).toMatch(/electricity each station meters/);
    expect(sheet('PLC-801 to CMMS-806').outside).toMatch(/simulation itself does its work/);

    expect(sheet('R-311').at).toEqual([{ station: 'reactor' }, { buffer: 'r-311' }]);
    expect(sheet('M-321').at).toEqual([{ station: 'mixer' }, { buffer: 'm-321' }]);
    expect(sheet('F-331').at).toEqual([{ station: 'transfer', equipment: 'f-331' }]);
    expect(sheet('TK-361 and TK-362').at).toContainEqual({ buffer: 'holding' });
    expect(sheet('PZ-413').at).toEqual([{ station: 'palletiser' }]);

    const placed = new Set(sheets.flatMap(machine => machine.at.flatMap(place => ('station' in place ? [place.station] : []))));
    expect(dishSoapPlant.stations.map(station => station.id).filter(id => !placed.has(id))).toEqual([]);
    // The design's fourteen vessels; its two holding tanks are one buffer.
    const tanks = ['tk-111', 'tk-112', 'tk-113', 'tk-114', 'tk-121', 'tk-122', 'tk-123', 'tk-124', 'tk-131', 'tk-205', 'r-311', 'm-321', 'holding', 'tk-363'];
    const tanked = new Set(sheets.flatMap(machine => machine.at.flatMap(place => ('buffer' in place ? [place.buffer] : []))));
    expect(tanks.filter(id => !tanked.has(id))).toEqual([]);
    expect(tanks.filter(id => !dishSoapPlant.buffers.some(buffer => buffer.id === id))).toEqual([]);
  });

  // Intent: the goal's requirement 2 and the step's "figures sourced or labelled estimates": a sourced figure carries
  // its link, taken from the design's list of sources, and any other figure says it is an estimate.
  it('gives every figure a source with its link, or calls it an estimate', () => {
    const links = new Set<string>(Object.values(sources).map(source => source.url));
    const bases: Array<[string, Basis]> = [];
    const figure = (where: string, basis: Basis | undefined): void => {
      expect(basis, where).toBeDefined();
      bases.push([where, basis!]);
    };
    for (const machine of sheets) {
      for (const part of FACT_PARTS) {
        for (const fact of machine[part] as Fact[]) {
          const where = `${machine.tag} ${part}: ${fact.text}`;
          if (isFigure(part, fact.text)) figure(where, fact.basis);
          else if (fact.basis) bases.push([where, fact.basis]);
        }
      }
      for (const mode of machine.failureModes) {
        if (mode.reading) figure(`${machine.tag}: ${mode.name}`, mode.basis);
      }
      for (const task of machine.maintenance) figure(`${machine.tag}: ${task.task}`, task.basis);
    }
    for (const [where, basis] of bases) {
      expect(basis.text.trim(), where).not.toBe('');
      if (basis.url !== undefined) expect(links.has(basis.url), `${where}: ${basis.url}`).toBe(true);
      else expect(basis.estimate, where).toBe(true);
    }
    // The design cites a published source for well over a hundred of these figures and estimates the rest.
    const sourced = bases.filter(([, basis]) => basis.url !== undefined).length;
    expect(sourced).toBeGreaterThan(100);
    expect(bases.length - sourced).toBeGreaterThan(100);
  });

  // Intent: the design's own limits, as a spot check that the sheets hold its figures and not placeholders: the
  // reactor's temperature while dosing acid (process step 8) and the centrifugal pumps' vibration (ISO 10816-7).
  it('carries the design\'s limits for the reactor temperature and the pumps\' vibration', () => {
    const excursion = sheet('R-311').failureModes.find(mode => mode.name === 'Temperature excursion while dosing acid')!;
    expect(excursion.reading).toMatchObject({ unit: '°C', trouble: 'rises', warning: { at: 35 }, alarm: { at: 38 }, trip: { at: 40 } });
    expect(excursion.basis!.estimate).toBe(true);
    const wear = sheet('P-101 to P-502').failureModes.find(mode => mode.code === 'VIB' && mode.name.includes('centrifugal'))!;
    expect(wear.reading).toMatchObject({ unit: 'mm/s RMS', warning: { at: 5.1 }, alarm: { at: 6.4 }, trip: { at: 10.6 } });
    expect(wear.basis!.url).toBe('https://www.europump.net/files/Publications/Guides/Guidelines%200n%20Pump%20Vibration%20First%20edition%20Final%20July%202013.pdf');
  });
});

describe('the dish soap plant\'s own figures', () => {
  // Intent: the step's "figures sourced or labelled estimates", for the figures the stations run on: each phase's
  // quantity and time, each drive's power and each check's detection say what they rest on.
  it('says what each phase, drive and check rests on', () => {
    const links = new Set<string>(Object.values(sources).map(source => source.url));
    const bases: Array<[string, Basis | undefined]> = [];
    for (const station of dishSoapPlant.stations) {
      for (const phase of station.phases ?? []) bases.push([`${station.id}/${phase.id}`, phase.basis]);
      if (station.power) bases.push([`${station.id} power`, station.power.basis]);
      if (station.quality?.inspects) bases.push([`${station.id} check`, station.quality.inspects.basis]);
    }
    // Six stations work in phases, 26 phases in all; 29 have a metered drive; two check every bottle.
    expect(bases).toHaveLength(26 + 29 + 2);
    for (const [where, basis] of bases) {
      expect(basis, where).toBeDefined();
      expect(basis!.text.trim(), where).not.toBe('');
      if (basis!.url !== undefined) expect(links.has(basis!.url), `${where}: ${basis!.url}`).toBe(true);
      else expect(basis!.estimate, where).toBe(true);
    }
  });
});
