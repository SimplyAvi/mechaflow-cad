import { describe, expect, it } from 'vitest';
import { askedFields, buildBrief, entryText, findDomain, findKind, readStatement } from '../intent/brief';
import { WORN_NOTE } from '../measure/worn';
import { parseCsv } from '../shops/exchange';
import { documentSolids } from '../precision/documentAdapter';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { featureSize } from '../precision/model';
import { acceptProposal, acceptProposals, proposeDocument, reopenProposal } from '../precision/proposals';
import { acceptableIds, builtTree, proposedTree, proposeSystemTree } from '../precision/systemTree';
import { systemTemplates } from '../precision/systemTemplates';
import { billOfMaterials, bomCsv } from './bom';
import { choosePart, partsFitting, templateItemOf, unfilledNodes } from './breakdown';
import { itemById, items, quantities, sourceById, sources } from './catalog';
import { searchItems } from './find';
import { proposeStandardParts } from './fasteners';
import { driveMates, mobility, removeInstance } from '../precision/mates';
import { insertItem, libraryPartDocument, setDemand, standardInstances } from './part';
import { itemFor } from './view';
import { checkSelection, checkText } from './selection';

const item = (id: string) => itemById(id)!;
const reopened = <T extends AssemblyDocument | PartDocument>(document: T) =>
  openDocument(JSON.parse(JSON.stringify(saveDocument(document)))).document;

describe('loading the library', () => {
  it('holds screws, nuts, washers, pins, bearings, motors, electronics, fittings and frame hardware, each pinned by id and version', () => {
    expect(new Set(items.map(entry => entry.category))).toEqual(new Set([
      'screw', 'nut', 'washer', 'pin', 'bearing', 'cable', 'motor',
      'controller', 'driver', 'supply', 'converter', 'estop', 'relay', 'limit-switch', 'fuse', 'sensor',
      'insert', 'rivet', 'spring', 'coupling',
      'extrusion', 'plunger', 'phone', 'tube', 'constant-force', 'buckle',
      'cell', 'battery',
    ]));
    expect(new Set(items.map(entry => entry.itemId)).size).toBe(items.length);
    expect(items.every(entry => entry.version && entry.name && entry.designation)).toBe(true);
  });

  it('names a dated source for every item, rating and price', () => {
    expect(sources.every(source => source.url.startsWith('https://') && /^\d{4}-\d{2}-\d{2}$/.test(source.retrievedOn))).toBe(true);
    for (const entry of items) {
      expect(entry.sourceIds.length, entry.itemId).toBeGreaterThan(0);
      for (const id of entry.sourceIds) expect(() => sourceById(id)).not.toThrow();
      for (const rating of entry.ratings) {
        expect(sourceById(rating.sourceId)).toBeTruthy();
        expect(rating.limit).toBeGreaterThan(0);
        expect(rating.quantity in quantities && rating.basis).toBeTruthy();
      }
      if (entry.price) expect(entry.price.url.startsWith('https://') && entry.price.amountUsd > 0).toBe(true);
      if (entry.mass) expect(entry.mass.g > 0 && entry.sourceIds.includes(entry.mass.sourceId), entry.itemId).toBe(true);
    }
  });

  it('prices a fastener per piece from its pack, and says so where there is no listing', () => {
    expect(item('iso4762-m3x6-8.8').price).toMatchObject({ amountUsd: 0.0523, note: expect.stringContaining('Pack of 100 at $5.23.') });
    expect(item('iso7089-m3').price).toMatchObject({ amountUsd: 0.0025, note: expect.stringContaining('Pack of 2,500 at $6.25.') });
    // Every screw but one and every washer has a listed price. The gaps stay gaps.
    const unpriced = items.filter(entry => (entry.category === 'screw' || entry.category === 'washer') && !entry.price);
    expect(unpriced.map(entry => entry.itemId)).toEqual(['iso4762-m3x25-8.8']);
  });

  it('carries a published mass, and none where the source leaves the size blank', () => {
    expect(item('iso4762-m5x16-8.8').mass).toEqual({ g: 3.45, sourceId: 'aspen-din912' });
    expect(item('motor-nema17-17hs19-2004s1').facts).toContainEqual(['Mass', '390 g']);
    // The emergency stop, one limit switch, the fuse, the extrusion, the ball plunger and the constant-force springs have no mass on the sheets used;
    // they say so rather than guess.
    // A cable is bought by the length, so it has no mass of its own.
    expect(items.filter(entry => entry.category === 'cable').map(entry => entry.mass)).toEqual(Array(7).fill(null));
    expect(items.filter(entry => !entry.mass && entry.category !== 'cable').map(entry => entry.itemId)).toEqual([
      'iso4762-m5x8-8.8', 'iso4762-m8x12-8.8', 'estop-maple-pbs113', 'limit-switch-pololu-1403', 'fuse-eaton-atc-10',
      'extrusion-2020-610', 'extrusion-2020-300', 'extrusion-2020-270', 'plunger-ball-m5x12',
      'constant-force-1845n1', 'constant-force-1845n2', 'constant-force-1845n4',
    ]);
  });

  it('holds a side-release buckle for 25 mm webbing and one for 50 mm, each with the size and mass its seller lists', () => {
    const chest = item('buckle-z-25-one-side'), belt = item('buckle-cobra-pro-style-50');
    expect(chest.mass).toMatchObject({ g: 8.1, sourceId: 'extremtextil-z-buckle-25-one-side' });
    expect(belt.mass).toMatchObject({ g: 79, sourceId: 'extremtextil-cobra-pro-style-50' });
    // Along the strap, across it and off it, lying on its back.
    expect(chest.geometry).toEqual({ kind: 'box', size: [49, 38, 9] });
    expect(belt.geometry).toEqual({ kind: 'box', size: [64, 64, 10] });
    // The listings are priced in euros, which the library does not record.
    expect(billOfMaterials(insertItem(insertItem(newAssembly('Harness'), 'buckle-z-25-one-side'), 'buckle-cobra-pro-style-50'))).toMatchObject({ quantity: 2, unpricedQuantity: 2 });
    expect(searchItems('side release').map(entry => entry.itemId)).toEqual(['buckle-z-25-one-side', 'buckle-cobra-pro-style-50']);
    expect(searchItems('buckle 50').map(entry => entry.itemId)).toEqual(['buckle-cobra-pro-style-50']);
  });

  it('charges the two cut extrusion pieces the price of the one length they come from', () => {
    expect(item('extrusion-2020-300').price!.amountUsd + item('extrusion-2020-270').price!.amountUsd).toBeCloseTo(item('extrusion-2020-610').price!.amountUsd, 9);
    expect(item('extrusion-2020-610').geometry).toMatchObject({ kind: 'stack', sections: [{ shape: 'square', sizeMm: 20, lengthMm: 610 }] });
    expect(searchItems('2020 frame').map(entry => entry.itemId)).toContain('extrusion-2020-610');
    expect(searchItems('spring plunger').map(entry => entry.itemId)).toEqual(['plunger-ball-m5x12']);
    expect(searchItems('phone').map(entry => entry.itemId)).toContain('phone-envelope-large');
  });

  it('expands fastener families from their size tables', () => {
    const screw = item('iso4762-m5x16-8.8');
    expect(screw.name).toBe('M5 × 16 socket head cap screw, class 8.8');
    expect(screw.ratings.find(rating => rating.quantity === 'axialN')!.limit).toBe(8230);
    // 0.6 × 800 MPa × 14.2 mm², marked as worked out here.
    expect(screw.ratings.find(rating => rating.quantity === 'shearN')).toMatchObject({ limit: 6816, derived: true });
  });

  it('finds parts by every word of the query, in either way of writing a size', () => {
    const found = searchItems('M5 socket head');
    expect(found.length).toBeGreaterThan(5);
    expect(found.every(entry => entry.thread === 'M5' && entry.category === 'screw')).toBe(true);
    expect(searchItems('m5x16').map(entry => entry.itemId)).toEqual(['iso4762-m5x16-8.8']);
    expect(searchItems('nema 17').map(entry => entry.frame)).toEqual(['NEMA 17']);
    expect(searchItems('608', 'screw')).toEqual([]);
    expect(searchItems('sprocket')).toEqual([]);
  });
});

describe('library parts in a design', () => {
  it('pins the item version, and reads back as the same part', () => {
    const part = libraryPartDocument('bearing-608zz');
    expect(part.source).toEqual({ kind: 'library', libraryId: 'mechaflow-standard', itemId: 'bearing-608zz', version: '1' });
    expect(itemFor(part)).toBe(item('bearing-608zz'));
    expect(itemFor({ ...part, source: { ...part.source, version: '0' } as PartDocument['source'] })).toBeUndefined();
    expect(reopened(part)).toEqual(part);
    expect(() => libraryPartDocument('bearing-none')).toThrow('no part');
  });

  it('shares one part between copies, standing each on the floor and numbering them', () => {
    const assembly = insertItem(newAssembly(), 'bearing-608zz', 3);
    expect(assembly.parts).toHaveLength(1);
    expect(assembly.instances.map(instance => instance.name)).toEqual([
      '608ZZ deep groove ball bearing', '608ZZ deep groove ball bearing (2)', '608ZZ deep groove ball bearing (3)',
    ]);
    // Where each copy goes is chosen by placing it in the view; until then they stand at the origin.
    for (const instance of assembly.instances) expect(instance.positionMm).toEqual([0, 0, 0]);
    expect(assembly.revision).toBe(2);
    expect(reopened(assembly)).toEqual(assembly);
    expect(documentSolids(assembly).map(solid => featureSize(solid.feature))[0]).toEqual([22, 22, 7]);
    expect(() => insertItem(assembly, 'bearing-608zz', 0)).toThrow('between 1 and 100');
    expect(() => insertItem(assembly, 'bearing-608zz', 2.5)).toThrow('between 1 and 100');
  });

  it('keeps the part while a copy uses it and drops it with the last one', () => {
    const two = insertItem(newAssembly(), 'iso7089-m5', 2);
    const one = removeInstance(two, two.instances[0].id);
    expect([one.parts.length, one.instances.length]).toEqual([1, 1]);
    const none = removeInstance(one, one.instances[0].id);
    expect([none.parts.length, none.instances.length]).toEqual([0, 0]);
  });
});

describe('selection checks', () => {
  const screw = item('iso4762-m5x16-8.8');

  it('multiplies a load by the safety factor and shows the margin', () => {
    const { verdict, checks } = checkSelection(screw, { axialN: 1000, safetyFactor: 2 });
    expect(verdict).toBe('within');
    const axial = checks.find(check => check.quantity === 'axialN')!;
    expect(axial).toMatchObject({ state: 'within', factored: 2000 });
    expect(axial.margin).toBeCloseTo(8230 / 2000 - 1, 10);
    expect(checkText(axial)).toBe('1,000 N × safety factor = 2,000 N against 8,230 N: uses 24%, margin 312%.');
  });

  it('allows exactly the rating and refuses anything past it', () => {
    expect(checkSelection(screw, { axialN: 8230 / 1.5, safetyFactor: 1.5 }).verdict).toBe('within');
    const over = checkSelection(screw, { axialN: 8230, shearN: 100, safetyFactor: 1.5 });
    expect(over.verdict).toBe('over');
    expect(checkText(over.checks[0])).toContain('short by 33%');
  });

  it('does not apply the safety factor to a speed or a temperature', () => {
    const bearing = item('bearing-608zz');
    expect(checkSelection(bearing, { speedRpm: 34000, safetyFactor: 3 }).verdict).toBe('within');
    expect(checkSelection(bearing, { speedRpm: 34001, safetyFactor: 3 }).verdict).toBe('over');
    const motor = item('motor-nema17-17hs19-2004s1');
    expect(checkSelection(motor, { temperatureC: 50, safetyFactor: 3 }).verdict).toBe('within');
    expect(checkSelection(motor, { temperatureC: -11, safetyFactor: 3 }).verdict).toBe('over');
  });

  it('never passes a load the part has no rating for', () => {
    expect(checkSelection(item('iso7089-m5'), { axialN: 10, safetyFactor: 1.5 }).verdict).toBe('incomplete');
    const mixed = checkSelection(screw, { axialN: 10, radialN: 10, safetyFactor: 1.5 });
    expect(mixed.verdict).toBe('incomplete');
    expect(mixed.checks.find(check => check.quantity === 'radialN')!.state).toBe('no-rating');
  });

  it('says nothing was checked until something is stated', () => {
    const none = checkSelection(screw, undefined);
    expect(none.verdict).toBe('not-checked');
    expect(none.checks.map(check => check.state)).toEqual(['not-stated', 'not-stated']);
  });

  it('is kept on the placed part and survives saving', () => {
    const assembly = insertItem(newAssembly(), 'iso4762-m5x16-8.8');
    const { id } = assembly.instances[0];
    const stated = setDemand(assembly, id, { axialN: 500, safetyFactor: 1.5 });
    expect(stated.instances[0].demand).toEqual({ axialN: 500, safetyFactor: 1.5 });
    expect(reopened(stated)).toEqual(stated);
    expect(setDemand(stated, id, null).instances[0]).not.toHaveProperty('demand');
  });
});

describe('bill of materials', () => {
  it('counts copies, totals what has a price and says what has none', () => {
    let assembly = insertItem(newAssembly(), 'bearing-608zz', 4);
    assembly = insertItem(assembly, 'motor-nema17-17hs19-2004s1');
    assembly = insertItem(assembly, 'iso7089-m5', 2);
    const custom = newPart('Bracket');
    assembly = {
      ...assembly, parts: [...assembly.parts, custom],
      instances: [...assembly.instances, { id: 'bracket', name: 'Bracket', reference: { documentId: custom.id, definitionId: custom.definitionId, revision: custom.revision, versionId: custom.versionId }, positionMm: [0, 0, 0], rotationRad: [0, 0, 0], grounded: false, metadata: {} }],
    };
    const bom = billOfMaterials(assembly);
    expect(bom.lines.map(line => [line.quantity, line.kind, line.totalUsd])).toEqual([
      [4, 'standard', 6.96], [2, 'standard', 0.0112], [1, 'standard', 9.62], [1, 'custom', null],
    ]);
    expect(bom).toMatchObject({ quantity: 8, pricedUsd: 16.5912, unpricedLines: 1, unpricedQuantity: 1 });
    // What is bought is told apart from what has to be made.
    expect(bom.lines.map(line => line.made)).toEqual([null, null, null, { process: null, material: null }]);
    expect(bomCsv(bom)).toContain(',buy,,\r\n');
    assembly.parts[assembly.parts.length - 1] = { ...custom, material: { materialId: 'mat-petg-generic', name: 'PETG' }, manufacturing: { process: 'sla', buildDirection: [0, 0, 1], layerHeightMm: 0.05 } };
    expect(billOfMaterials(assembly).lines[3].made).toEqual({ process: 'SLA 3D printing', material: 'PETG' });
    expect(bomCsv(billOfMaterials(assembly))).toContain(',make,SLA 3D printing,PETG\r\n');
    // A washer at a fraction of a cent is priced, not rounded to nothing.
    expect(bomCsv(bom)).toContain('ISO 7089 M5,standard,0.0056,0.0112,2026-12-16,https://www.aftfasteners.com/m5-flat-washer');
  });

  it('reports the worst selection check among the copies of a line', () => {
    let assembly = insertItem(newAssembly(), 'iso4762-m5x16-8.8', 2);
    assembly = setDemand(assembly, assembly.instances[0].id, { axialN: 1, safetyFactor: 1 });
    expect(billOfMaterials(assembly).lines[0].check).toBe('Not checked');
    assembly = setDemand(assembly, assembly.instances[1].id, { axialN: 1e6, safetyFactor: 1 });
    expect(billOfMaterials(assembly).lines[0].check).toBe('Over rating');
  });

  it('adds the harness to the sheet: connectors by the piece and wire in metres of cut length, with no price', () => {
    const bom = billOfMaterials(insertItem(newAssembly(), 'bearing-608zz'));
    const rows = bomCsv(bom, [
      { item: 'Connector', description: 'JST XH, 3 pins', quantity: 2, unit: 'pcs' },
      { item: 'Wire', description: '20 AWG red wire', quantity: 1250, unit: 'mm' },
    ]).split('\r\n');
    expect(rows[0].split(',').slice(0, 2)).toEqual(['Quantity', 'Unit']);
    expect(rows[2]).toBe('2,pcs,"JST XH, 3 pins",Harness connector,harness,,,,,,,buy,,');
    expect(rows[3]).toBe('1.25,m,20 AWG red wire,"Harness wire, cut length",harness,,,,,,,buy,,');
    expect(bomCsv(bom)).toBe(bomCsv(bom, []));
  });

  it('ends the sheet of a worn design with the clinician note, in the same columns', () => {
    const bom = billOfMaterials(insertItem(newAssembly(), 'bearing-608zz'));
    const wire = [{ item: 'Wire' as const, description: '20 AWG red wire', quantity: 1250, unit: 'mm' as const }];
    const plain = parseCsv(bomCsv(bom, wire)), worn = parseCsv(bomCsv(bom, wire, true));
    expect(worn.slice(0, -1)).toEqual(plain);
    expect(worn.at(-1)).toHaveLength(worn[0].length);
    expect(worn.at(-1)!.filter(Boolean)).toEqual([WORN_NOTE]);
    expect(worn.at(-1)![worn[0].indexOf('Name')]).toBe(WORN_NOTE);
  });

  it('writes a CSV that a spreadsheet cannot run as a formula', () => {
    const assembly = insertItem(newAssembly(), 'bearing-608zz');
    const custom = newPart('=HYPERLINK("x"), inc');
    assembly.parts.push(custom);
    assembly.instances.push({ ...assembly.instances[0], id: 'other', name: custom.name, reference: { documentId: custom.id, definitionId: custom.definitionId, revision: custom.revision, versionId: custom.versionId } });
    const [header, bearing, odd] = bomCsv(billOfMaterials(assembly)).split('\r\n');
    expect(header).toContain('Price source');
    expect(bearing).toContain('608ZZ,standard,1.74,1.74,2026-12-16,https://www.adafruit.com/product/1178');
    expect(odd.startsWith('1,pcs,"\'=HYPERLINK(""x""), inc",Custom part,custom,,')).toBe(true);
  });
});

describe('standard-first proposals', () => {
  const joint = () => {
    const document = proposeDocument('motor-joint', 'joint with motor mount', 'Joint') as AssemblyDocument;
    // Only the two made plates: the fasteners are what is under test.
    return document.proposals.slice(0, 1).concat(document.proposals.slice(3, 4))
      .reduce((next, proposal) => acceptProposal(next, proposal.id), document);
  };
  const plate = (screw: string) => {
    const document = proposeDocument('mounting-plate', `plate 80 x 60 x 5 mm with ${screw} holes`, 'Plate') as PartDocument;
    return acceptProposal(document, document.proposals[0].id);
  };
  const stacked = () => {
    let assembly = newAssembly('Stack');
    const part = plate('M5');
    assembly = { ...assembly, parts: [part], instances: [0, 5].map((z, i) => ({
      id: `plate-${i}`, name: `Plate ${i + 1}`, reference: { documentId: part.id, definitionId: part.definitionId, revision: part.revision, versionId: part.versionId },
      positionMm: [0, 0, z] as [number, number, number], rotationRad: [0, 0, 0] as [number, number, number], grounded: false, metadata: {},
    })) };
    return assembly;
  };

  it('proposes screws, washers and nuts for clearance holes, changing nothing until accepted', () => {
    const before = stacked();
    const proposed = proposeStandardParts(before);
    expect(proposed.instances).toEqual(before.instances);
    const [screws, nuts] = proposed.proposals;
    expect([screws.title, nuts.title, nuts.requires]).toEqual(['4 × M5 × 16 screws with washers', '4 × M5 nuts', [screws.id]]);
    const accepted = acceptProposal(acceptProposal(proposed, screws.id), nuts.id);
    const at = (prefix: string) => accepted.instances.filter(instance => instance.name.startsWith(prefix)).map(instance => instance.positionMm[2]);
    // 10 mm of plate, a 1 mm washer on top and the nut below.
    expect(at('M5 plain washer')).toEqual([10, 10, 10, 10]);
    expect(at('M5 × 16')).toEqual([11, 11, 11, 11]);
    expect(at('M5 hex nut')).toEqual([-4.7, -4.7, -4.7, -4.7]);
    expect(reopened(accepted)).toEqual(accepted);
    const undone = reopenProposal(reopenProposal(accepted, nuts.id), screws.id);
    expect([undone.instances, undone.mates]).toEqual([before.instances, []]);
  });

  it('says so when the holes are in one part only, so the screws join nothing in the model', () => {
    const joins = /join nothing in the model/;
    const two = stacked();
    const [lone] = proposeStandardParts({ ...two, instances: two.instances.slice(0, 1) }).proposals;
    expect(lone.rationale.some(line => joins.test(line))).toBe(true);
    const [stack] = proposeStandardParts(two).proposals;
    expect(stack.rationale.some(line => joins.test(line))).toBe(false);
  });

  it('fastens each piece to the part it bears on, so it moves with that part', () => {
    const before = stacked();
    before.instances[0].grounded = true;
    before.mates = [{
      id: 'lift', name: 'Lift', kind: 'slider', ends: [{ instanceId: 'plate-0', portId: null, frame: null }, { instanceId: 'plate-1', portId: null, frame: null }],
      motion: null, limits: null, metadata: {},
    }];
    const proposed = proposeStandardParts(before);
    const accepted = acceptProposals(proposed, proposed.proposals.map(proposal => proposal.id));
    expect(mobility(accepted)).toMatchObject({ dof: 1, loops: 0 });
    const lifted = driveMates(accepted, { lift: { tz: 10 } });
    const height = (prefix: string) => lifted.instances.find(instance => instance.name.startsWith(prefix))!.positionMm[2];
    // Screws and washers ride the upper plate; the nuts stay under the lower one.
    expect([height('M5 plain washer'), height('M5 × 16'), height('M5 hex nut')]).toEqual([20, 21, -4.7]);
    expect(reopened(lifted)).toEqual(lifted);
  });

  it('does not propose again while waiting, or for holes that already have a screw', () => {
    const proposed = proposeStandardParts(stacked());
    expect(() => proposeStandardParts(proposed)).toThrow('already waiting');
    const accepted = acceptProposals(proposed, proposed.proposals.map(proposal => proposal.id));
    expect(() => proposeStandardParts(accepted)).toThrow('already has a library screw');
  });

  it('says so when there is nothing to fasten', () => {
    expect(() => proposeStandardParts(insertItem(newAssembly(), 'bearing-608zz'))).toThrow('No standard screw clearance holes');
    expect(() => proposeStandardParts(joint())).not.toThrow('already');
  });

  it('grounds the first component inserted, as inserting a saved part does', () => {
    const assembly = insertItem(newAssembly(), 'bearing-608zz', 2);
    expect(assembly.instances.map(instance => instance.grounded)).toEqual([true, false]);
  });

  it('proposes the standard size for a hole that is close to one', () => {
    let part = plate('M5');
    const extrude = part.features.find(feature => feature.kind === 'extrude')!;
    part = { ...part, features: [...part.features, {
      id: 'hole-1', kind: 'hole', name: 'Hole 1', face: { featureId: extrude.id, face: 'end' }, at: [0, 0], diameterMm: 5.2, depthMm: null, metadata: {},
    }] };
    const proposed = proposeStandardParts(part);
    const added = proposed.proposals.at(-1)!;
    expect(added.title).toBe('Hole 1: 5.2 mm to 5.5 mm');
    expect(acceptProposal(proposed, added.id).features.at(-1)).toMatchObject({ diameterMm: 5.5 });
    expect(() => proposeStandardParts(plate('M5'))).toThrow('already a standard size');
  });
});

describe('standard parts in the part tree', () => {
  const brief = () => {
    const statement = 'Industrial pick and place robot arm, 5 lb payload, 0.5 m reach';
    const reading = readStatement(statement);
    const entries = Object.fromEntries(askedFields(findKind(findDomain('arm'), 'industrial'), reading).map(field =>
      [field, { text: entryText(reading.values[field]), unit: reading.values[field]?.unit ?? null }]));
    return buildBrief({ statement, domain: { id: 'arm', chosen: false }, kind: { id: 'industrial', chosen: true }, entries });
  };
  const tree = () => {
    const proposed = proposeSystemTree({ ...newAssembly('Arm'), brief: brief() });
    return acceptProposals(proposed, acceptableIds(proposed));
  };
  const node = (assembly: AssemblyDocument, name: string) => assembly.nodes.find(entry => entry.name === name)!;

  it('knows which kind of part each standard node calls for and what can fill it', () => {
    const assembly = tree();
    expect(templateItemOf(node(assembly, 'Shoulder motor'))).toBe('joint-motor');
    expect(partsFitting('joint-motor').every(entry => entry.category === 'motor')).toBe(true);
    expect(partsFitting('bearing').length).toBeGreaterThan(0);
    // Nothing in the library yet: said so, not guessed.
    expect(partsFitting('gear-reducer')).toEqual([]);
    expect(Object.keys(systemTemplates.standardItems)).toContain('joint-motor');
    expect(unfilledNodes(assembly).map(entry => entry.name)).toContain('Shoulder motor');
  });

  it('fills a node with a library part, placed under the node name, and swaps it in place', () => {
    const before = tree();
    const { id } = node(before, 'Shoulder motor');
    const filled = choosePart(before, id, 'motor-nema17-17hs19-2004s1');
    expect(standardInstances(filled).map(entry => [entry.instance.name, entry.item?.itemId])).toEqual([['Shoulder motor', 'motor-nema17-17hs19-2004s1']]);
    expect(builtTree(filled).find(entry => entry.node.id === id)!.item).toBe('motor-nema17-17hs19-2004s1');
    expect(filled.parts).toHaveLength(before.parts.length);
    expect(billOfMaterials(filled).pricedUsd).toBe(9.62);
    expect(reopened(filled)).toEqual(filled);

    const demanded = setDemand(filled, filled.instances[0].id, { torqueNm: 1, safetyFactor: 1.5 });
    const swapped = choosePart(demanded, id, 'motor-nema23-23hs22-2804s');
    expect(swapped.instances).toHaveLength(1);
    expect(swapped.instances[0]).toMatchObject({ name: 'Shoulder motor', demand: { torqueNm: 1 }, positionMm: filled.instances[0].positionMm });
    expect(swapped.parts).toHaveLength(before.parts.length);
    expect(reopened(swapped)).toEqual(swapped);
  });

  it('lets undoing the node take the chosen part with it', () => {
    const before = tree();
    const { id } = node(before, 'Base bearing');
    const filled = choosePart(before, id, 'bearing-6000zz');
    const entry = proposedTree(filled).find(item => item.node.id === id)!;
    const undone = reopenProposal(filled, entry.proposal!.id);
    expect(undone.nodes.map(item => item.id)).not.toContain(id);
    expect(undone.instances).toEqual([]);
    expect(undone.parts.some(part => part.source.kind === 'library' && part.source.itemId === 'bearing-6000zz')).toBe(false);
    expect(acceptProposal(undone, entry.proposal!.id).instances).toHaveLength(1);
  });

  it('keeps the part a node names when its placement is removed', () => {
    const before = tree();
    const filled = choosePart(before, node(before, 'Base bearing').id, 'bearing-6000zz');
    const removed = removeInstance(filled, filled.instances[0].id);
    expect(removed.parts).toHaveLength(filled.parts.length);
    expect(reopened(removed)).toEqual(removed);
  });
});
