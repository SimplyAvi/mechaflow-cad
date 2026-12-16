import { describe, expect, it } from 'vitest';
import data from '../../data/analysis-registry.json';
import { buildBrief, readStatement } from '../intent/brief';
import { domains } from '../intent/templates';
import { editDocument, openDocument, saveDocument } from '../precision/documentFile';
import { insertPart, newAssembly, newPart, type AssemblyDocument, type DesignBrief, type PartDocument } from '../precision/documents';
import { acceptProposals } from '../precision/proposals';
import { acceptableIds, proposedTree, proposeSystemTree } from '../precision/systemTree';
import { systemTemplates } from '../precision/systemTemplates';
import { buildReport, toMarkdown } from '../report/rationale';
import { analysesForNode, parseRegistry, registry, registryFor } from './registry';
import { analyzeDesign, setInput, type DesignAnalyses } from './run';
import { GRAVITY, gripLimitedToMs, powerNeededW, resistanceN, timeToSpeedS, topSpeedMs, type Launch, type RoadLoad } from './vehicle';

const load: RoadLoad = { massKg: 1000, dragCoefficient: 0.3, frontalAreaM2: 2.2, rollingResistance: 0.01, airDensity: 1.225 };
/** Nothing resisting, and tires that never slip. */
const free: Launch = { ...load, dragCoefficient: 0, rollingResistance: 0, wheelPowerW: 100_000, tireGrip: 1000, drivenShare: 1 };

describe('road-load screening against hand calculations', () => {
  it('adds drag and rolling resistance', () => {
    // Drag 0.5 × 1.225 × 0.3 × 2.2 × 30² = 363.825 N, rolling 0.01 × 1000 × 9.80665 = 98.0665 N.
    expect(resistanceN(load, 30)).toBeCloseTo(363.825 + 98.0665, 6);
    expect(powerNeededW(load, 30, 0.85)).toBeCloseTo((363.825 + 98.0665) * 30 / 0.85, 4);
  });

  it('finds the speed where resistance takes all the power', () => {
    // At 50 m/s: (1010.625 + 98.0665) N × 50 = 55 434.575 W.
    expect(topSpeedMs(load, 55_434.575)).toBeCloseTo(50, 6);
    // Drag alone: v = ∛(2P / ρ Cd A). Rolling alone: v = P / (Crr m g).
    expect(topSpeedMs({ ...load, rollingResistance: 0 }, 100_000)).toBeCloseTo(Math.cbrt(200_000 / (1.225 * 0.3 * 2.2)), 6);
    expect(topSpeedMs({ ...load, dragCoefficient: 0 }, 10_000)).toBeCloseTo(10_000 / (0.01 * 1000 * GRAVITY), 6);
  });

  it('times a run on power alone as m v² / 2P', () => {
    expect(timeToSpeedS(free, 100 / 3.6)).toBeCloseTo(1000 * (100 / 3.6) ** 2 / 200_000, 3);
  });

  it('lets grip limit the launch, then power', () => {
    const launch = { ...free, tireGrip: 0.9, drivenShare: 0.5 };
    const push = 0.9 * 1000 * GRAVITY * 0.5, change = 100_000 / push, target = 100 / 3.6;
    expect(gripLimitedToMs(launch)).toBeCloseTo(change, 9);
    // m v_c / F at constant push, then m (v² − v_c²) / 2P.
    const byHand = 1000 * change / push + 1000 * (target ** 2 - change ** 2) / 200_000;
    expect(byHand).toBeCloseTo(6.425, 3);
    expect(timeToSpeedS(launch, target)).toBeCloseTo(byHand, 4);
  });

  it('takes rolling resistance from a constant push', () => {
    // Grip 0.5 g push less 0.01 g rolling, with power to spare: t = v / (0.49 g).
    const launch = { ...free, rollingResistance: 0.01, tireGrip: 0.5, wheelPowerW: 1e9 };
    expect(timeToSpeedS(launch, 20)).toBeCloseTo(20 / (0.49 * GRAVITY), 6);
  });

  it('says a speed beyond the top speed is never reached', () => {
    const launch = { ...load, wheelPowerW: 55_434.575, tireGrip: 0.9, drivenShare: 0.5 };
    expect(timeToSpeedS(launch, 50.001)).toBeNull();
    expect(timeToSpeedS(launch, 45)).toBeGreaterThan(0);
  });
});

const car = (statement: string, kind: 'combustion' | 'electric' = 'combustion'): DesignBrief => buildBrief({
  statement, domain: { id: 'vehicle', chosen: false }, kind: { id: kind, chosen: true }, entries: {
    'top-speed': entry(statement, 'top-speed'), acceleration: entry(statement, 'acceleration'),
    'mass-budget': entry(statement, 'mass-budget'), power: entry(statement, 'power'),
  },
});
const entry = (statement: string, field: 'top-speed' | 'acceleration' | 'mass-budget' | 'power') => {
  const read = readStatement(statement, 'vehicle').values[field];
  return read ? { text: String(read.value), unit: read.unit } : { text: '', unit: null };
};
const design = (statement = 'A road car', kind: 'combustion' | 'electric' = 'combustion'): AssemblyDocument =>
  ({ ...newAssembly('Car'), brief: car(statement, kind) });
const check = (analyses: DesignAnalyses, id: string) => analyses.checks.find(item => item.analysis.id === id)!;
const input = (document: AssemblyDocument, id: string) => analyzeDesign(document)!.inputs.find(item => item.id === id)!;
const set = (document: AssemblyDocument, id: string, value: number | null, unit = input(document, id).unit, reason = '') =>
  setInput(document, input(document, id), value, unit, reason);

/** A custom solid of known volume in aluminum, to weigh. */
function block(sizeMm: [number, number, number]): PartDocument {
  const part = newPart('Block');
  part.features = [{ id: `${part.id}:solid`, kind: 'imported-primitive', name: 'Solid', primitive: { kind: 'box', size: sizeMm }, metadata: {} }];
  part.body = { id: `${part.id}:body`, featureId: `${part.id}:solid`, color: '#888888' };
  part.material = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };
  return part;
}

describe('reading what a car has to do', () => {
  it.each([
    ['A car that reaches 180 km/h', 'top-speed', 180, 'km/h', 'user-stated'],
    ['A car with a top speed of 150 mph', 'top-speed', 150, 'mph', 'user-stated'],
    ['A 200 km/h sports car', 'top-speed', 200, 'km/h', 'inferred'],
    ['An electric car, 0-100 km/h in 7.5 s', 'acceleration', 7.5, 's to 100 km/h', 'user-stated'],
    ['A car that does 0 to 60 in 6 seconds', 'acceleration', 6, 's to 60 mph', 'user-stated'],
    ['A car that accelerates to 100 km/h in 9 s', 'acceleration', 9, 's to 100 km/h', 'user-stated'],
    ['A car that weighs under 1,250 kg', 'mass-budget', 1250, 'kg', 'user-stated'],
    ['A car with a 90 kW motor', 'power', 90, 'kW', 'user-stated'],
    ['A car with 150 hp', 'power', 150, 'hp', 'user-stated'],
  ])('reads "%s"', (statement, field, value, unit, provenance) => {
    expect(readStatement(statement).values).toMatchObject({ [field]: { value, unit, provenance } });
  });

  it('does not take the end of an acceleration run for a top speed', () => {
    expect(Object.keys(readStatement('A car, 0-100 km/h in 8 s').values)).toEqual(['acceleration']);
  });

  it('keeps arm fields off a car and car fields off an arm', () => {
    expect(Object.keys(readStatement('A car that does 0-100 within 8 s').values)).toEqual(['acceleration']);
    expect(Object.keys(readStatement('An arm, 2 kg payload, 50 kg mass, 100 W motor').values)).toEqual(['payload']);
  });

  it('records what the sentence leaves out as an assumption', () => {
    expect(car('A road car that reaches 240 km/h').requirements).toMatchObject([
      { id: 'design-type', value: 'Car' }, { id: 'kind', value: 'Combustion engine' },
      { id: 'top-speed', value: 240, unit: 'km/h', provenance: 'user-stated' },
      { id: 'acceleration', value: 10, unit: 's to 100 km/h', provenance: 'defaulted' },
      { id: 'mass-budget', value: 1400, unit: 'kg', provenance: 'defaulted' },
      { id: 'power', value: 100, unit: 'kW', provenance: 'defaulted' },
    ]);
  });
});

describe('the car part tree', () => {
  const names = (kind: 'combustion' | 'electric') => proposedTree(proposeSystemTree(design('A car', kind))).map(item => item.node.name);

  it('gives an engine to one powertrain and a motor and battery to the other', () => {
    const combustion = names('combustion'), electric = names('electric');
    for (const shared of ['Body shell', 'Wheel rim', 'Tire', 'Differential', 'Vehicle control unit']) {
      expect(combustion).toContain(shared);
      expect(electric).toContain(shared);
    }
    expect(combustion).toEqual(expect.arrayContaining(['Engine', 'Engine block', 'Pistons and rods', 'Gearbox', 'Fuel tank']));
    expect(combustion).not.toContain('Traction battery pack');
    expect(electric).toEqual(expect.arrayContaining(['Motor stator', 'Inverter', 'Traction battery pack', 'Reduction gear']));
    expect(electric).not.toContain('Engine block');
    expect(electric).not.toContain('Clutch');
  });

  it('is applied only when accepted and survives a save', () => {
    const proposed = proposeSystemTree(design());
    expect(proposed.nodes).toEqual([]);
    const accepted = acceptProposals(proposed, acceptableIds(proposed));
    expect(accepted.nodes.length).toBe(proposed.proposals.length);
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(accepted)))).document).toMatchObject({ kind: 'assembly' });
  });
});

describe('the analysis registry', () => {
  it('declares a trust level for every analysis and never a solver for a whole car', () => {
    const [vehicle] = registry;
    expect(vehicle.appliesTo).toEqual(domains.find(domain => domain.id === 'vehicle')!.kinds.map(kind => kind.templateId));
    const trust = Object.fromEntries(vehicle.analyses.map(analysis => [analysis.id, analysis.trust]));
    expect(trust).toMatchObject({
      'top-speed': 'screening', acceleration: 'screening', 'mass-budget': 'screening',
      combustion: 'unsupported', thermal: 'unsupported', 'drivetrain-dynamics': 'unsupported', crash: 'unsupported',
    });
    expect(vehicle.analyses.filter(analysis => analysis.trust === 'unsupported').every(analysis => analysis.why && !analysis.check)).toBe(true);
  });

  it('names only nodes the car template has, and official sources', () => {
    const keys = new Set<string>();
    for (const templateId of registry[0].appliesTo) {
      const tree = proposeSystemTree(design('A car', templateId === 'car-electric' ? 'electric' : 'combustion'));
      for (const item of proposedTree(tree)) keys.add(item.node.origin!.nodeKey);
    }
    for (const analysis of registry[0].analyses) {
      for (const node of analysis.nodes) expect(keys).toContain(node);
      for (const entry of analysis.references) expect(entry.url).toMatch(/^https:\/\//);
    }
    const emissions = registry[0].analyses.find(analysis => analysis.id === 'emissions')!;
    expect(emissions.references.map(entry => entry.identifier)).toContain('40 CFR Part 86');
  });

  it('says which analyses bear on a part, for the powertrain it belongs to', () => {
    expect(analysesForNode('car-combustion', 'engine').map(item => item.id)).toEqual(['top-speed', 'acceleration', 'combustion', 'emissions']);
    expect(analysesForNode('car-electric', 'motor/battery').map(item => item.id)).toEqual(['mass-budget', 'energy-range', 'thermal']);
    expect(analysesForNode('arm-industrial', 'base')).toEqual([]);
    expect(registryFor('hand-robot')).toBeUndefined();
  });

  type Data = { domains: { analyses: Record<string, unknown>[]; assumptions: Record<string, unknown>[] }[] };
  const analysis = (copy: Data, id: string) => copy.domains[0].analyses.find(item => item.id === id)!;
  it.each<[string, (copy: Data) => void, RegExp]>([
    ['an unknown trust level', copy => { analysis(copy, 'crash').trust = 'simulated'; }, /unknown trust level/],
    ['a solver claimed', copy => { delete analysis(copy, 'crash').why; analysis(copy, 'crash').trust = 'solver'; }, /solved by a solver/],
    ['an unsupported analysis that computes', copy => { analysis(copy, 'crash').check = 'top-speed'; }, /computes nothing/],
    ['an unsupported analysis with no reason', copy => { delete analysis(copy, 'crash').why; }, /says why/],
    ['a screening with nothing behind it', copy => { delete analysis(copy, 'top-speed').check; }, /a check or says where/],
    ['an unknown reference', copy => { analysis(copy, 'crash').references = ['ISO 1']; }, /unknown reference ISO 1/],
    ['an assumption outside its range', copy => { copy.domains[0].assumptions[1].value = 9; }, /outside its own range/],
  ])('refuses %s', (_, change, message) => {
    const copy = structuredClone(data) as unknown as Data;
    change(copy);
    expect(() => parseRegistry(copy)).toThrow(message);
  });
});

describe('screening a design', () => {
  it('has nothing to say about an arm', () => {
    expect(analyzeDesign(newAssembly('Arm'))).toBeNull();
  });

  it('screens the default car against its targets, and labels every input', () => {
    const analyses = analyzeDesign(design())!;
    // 0.40425 v³ + 151.02 v = 85 000 W gives 57.37 m/s.
    expect(check(analyses, 'top-speed')).toMatchObject({ verdict: 'within', headline: '207 km/h at best', target: '180 km/h' });
    expect(check(analyses, 'acceleration')).toMatchObject({ verdict: 'within', target: '10 s to 100 km/h' });
    expect(check(analyses, 'mass-budget')).toMatchObject({ verdict: 'unknown', headline: 'Not known yet' });
    expect(analyses.inputs.map(item => item.source).filter(source => source !== 'Assumed')).toEqual(['Not given']);
    expect(analyses.unsupported.map(item => item.id)).toContain('crash');
    expect(analyses.unsupported.map(item => item.id)).not.toContain('energy-range');
  });

  it('falls short of a speed the power cannot reach, and says how much it takes', () => {
    const document = design('A road car that reaches 240 km/h');
    const short = check(analyzeDesign(document)!, 'top-speed');
    expect(short).toMatchObject({ verdict: 'short', verdictLabel: 'Falls short' });
    // (0.40425 × 66.67² + 151.02) × 66.67 / 0.85 = 152.8 kW.
    expect(short.facts[0]).toContain('at least 153 kW');
    const stronger = set(document, 'power', 170);
    expect(stronger.brief!.requirements.find(item => item.id === 'power')).toMatchObject({ value: 170, provenance: 'user-stated' });
    expect(check(analyzeDesign(stronger)!, 'top-speed').verdict).toBe('within');
  });

  it('converts the units a target is given in', () => {
    const metric = check(analyzeDesign(design('A car with 100 kW'))!, 'top-speed').headline;
    const imperial = check(analyzeDesign(design('A car that reaches 100 mph with 134.102 hp'))!, 'top-speed').headline;
    expect(metric).toBe('207 km/h at best');
    expect(imperial).toBe('128 mph at best');
  });

  it('keeps an assumption the user set, with their reason, and puts it back', () => {
    const before = design();
    const changed = set(before, 'drag-coefficient', 0.6, null, 'Boxy van body');
    expect(changed.assumptions).toEqual([{ id: 'drag-coefficient', label: 'Drag coefficient (Cd)', value: 0.6, unit: null, reason: 'Boxy van body' }]);
    expect(input(changed, 'drag-coefficient')).toMatchObject({ source: 'You set', reason: 'Boxy van body', own: true });
    expect(check(analyzeDesign(changed)!, 'top-speed').headline).not.toBe(check(analyzeDesign(before)!, 'top-speed').headline);
    const reopened = openDocument(JSON.parse(JSON.stringify(saveDocument(changed)))).document as AssemblyDocument;
    expect(reopened.assumptions).toEqual(changed.assumptions);
    expect(set(changed, 'drag-coefficient', null).assumptions).toBeUndefined();
    expect(() => set(before, 'drag-coefficient', 3)).toThrow('takes 0.05 to 1.5');
    expect(() => set(before, 'power', null)).toThrow('above zero');
    const twice = JSON.parse(JSON.stringify(saveDocument(changed))) as { document: AssemblyDocument };
    twice.document.assumptions!.push(twice.document.assumptions![0]);
    expect(() => openDocument(twice)).toThrow();
  });

  it('judges the mass budget by an estimate, and never calls a partial roll-up within it', () => {
    const document = design();
    expect(check(analyzeDesign(set(document, 'curb-mass', 1350))!, 'mass-budget')).toMatchObject({ verdict: 'within', headline: '1,350 kg estimated' });
    expect(check(analyzeDesign(set(document, 'curb-mass', 1500))!, 'mass-budget')).toMatchObject({ verdict: 'short', verdictLabel: 'Over budget' });
    // 1000 × 500 × 200 mm of aluminum at 2700 kg/m³ is 270 kg: under budget, but not the whole car.
    const light = insertPart(document, block([1000, 500, 200]));
    expect(check(analyzeDesign(light)!, 'mass-budget')).toMatchObject({ verdict: 'unknown' });
    expect(check(analyzeDesign(light)!, 'mass-budget').facts[0]).toBe('Placed components weigh 270 kg (1 of them).');
  });

  it('calls a car over budget as soon as what is placed weighs more, and screens with that mass', () => {
    // 2000 × 1000 × 300 mm of aluminum is 1620 kg.
    const heavy = insertPart(set(design(), 'curb-mass', 1200), block([2000, 1000, 300]));
    const analyses = analyzeDesign(heavy)!;
    expect(check(analyses, 'mass-budget')).toMatchObject({ verdict: 'short', headline: '1,620 kg already placed' });
    expect(check(analyses, 'top-speed').method).toContain('1,620 kg (what the placed components weigh');
  });

  it('counts the tree parts that still have no mass', () => {
    const proposed = proposeSystemTree(design());
    const accepted = acceptProposals(proposed, acceptableIds(proposed));
    const parts = accepted.nodes.filter(node => node.kind === 'part').length;
    expect(check(analyzeDesign(accepted)!, 'mass-budget').facts).toContain(`${parts} of ${parts} parts in the tree have no mass yet.`);
  });
});

describe('the rationale report', () => {
  const report = (document: AssemblyDocument) => toMarkdown(buildReport({
    project: 'Car', purpose: '', accepted: [], standards: [], documents: [document], date: '2026-12-16',
    facesOf: () => ({ faces: [], known: { keys: new Set<string>() } }),
  }));

  it('shows each check with its trust level, what is not analyzed and the sources', () => {
    const text = report(editDocument(set(design('A road car that reaches 240 km/h'), 'frontal-area', 2.5, 'm²', 'Wide body'), () => {}));
    expect(text).toContain('## Analyses and how far to trust them');
    expect(text).toMatch(/\| Top speed \| Analytic screening \|[^\n]*Falls short/);
    expect(text).toMatch(/\| Crash safety \| Unsupported \|/);
    expect(text).toContain('| Frontal area | 2.5 m² | You set | Wide body |');
    expect(text).toMatch(/top speed screening: falls short/);
    expect(text).toContain('<https://www.ecfr.gov/current/title-40/chapter-I/subchapter-C/part-86>');
    expect(text).toContain('Nothing here says they are acceptable.');
  });

  it('says nothing about analyses for a design with no registry', () => {
    expect(report(newAssembly('Arm'))).not.toContain('Analyses and how far');
  });

  it('covers every node the template names', () => {
    expect(systemTemplates.templates.find(item => item.id === 'vehicle-car')!.appliesTo).toEqual(['car-combustion', 'car-electric']);
  });
});
