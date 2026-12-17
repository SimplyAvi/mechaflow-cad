// @vitest-environment node
/* Giving a cable a way through a part, on the real geometry kernel (plan task W2): where a run goes through a wall
 * with no opening, a hole sized from the bundle is proposed, and accepting it changes the part, its drawing and the
 * assembly, and turns W1's check to Pass; where one fits already, nothing is proposed and it says which; a cable along
 * a surface gets a straight groove; and one Undo takes an acceptance back. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateAssembly } from '../kernel/assembly';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { planDimensions } from '../drawing/dimensions';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { editDocument } from './documentFile';
import { insertPart, resolvePart, type AssemblyDocument, type PartDocument } from './documents';
import { extrusionOf, putModifier } from './partAuthoring';
import type { Rebuilt } from './partSolid';
import { acceptProposal, pendingProposals, proposalsOf, reopenProposal } from './proposals';
import { setProcess } from './printing';
import { bundleDiameterMm } from './routing';
import {
  grooveWidthMm, holeDiameterMm, passageOptions, planOf, proposePassage, WIRE_PASSAGE, type PassageContext,
} from './wirePassage';
import { checkWires, wireStanding, type BlockedCrossing, type WireFitResult } from './wireFit';
import { cableRuns, connectPins, setRoute, updateNet } from './wiring';
import { heatAllowance, heatOfCable, heatLimitOf, judgeHeat } from './wireHeat';
import { METRIC } from '../units/units';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const rebuilt: Rebuilt = part => {
  const { solid } = evaluatePart(kernel, kernelPart(part));
  return solid ? { solid, revision: part.versionId } : null;
};
const wireKernel = { evaluateAssembly: async (...args: Parameters<typeof evaluateAssembly> extends [unknown, ...infer Rest] ? Rest : never) => evaluateAssembly(kernel, ...args) };
const context: PassageContext = { evaluate: async part => evaluatePart(kernel, kernelPart(part)), wires: { kernel: wireKernel, rebuilt } };

const pins = ['V+', 'GND', 'PWM'];
const HEIGHT = 29;
const output = (name: string) => plate(name, [60, 40, 10], [{ id: 'out', name: 'Out', pins, face: 'end' }]);
/** A wall 10 mm thick across the way from one board to the other; its holes, if any, are where the cable runs. */
function wall(holes: number[], size: [number, number, number] = [100, 100, 10]): PartDocument {
  let part = plate('Wall', size);
  const top = { featureId: extrusionOf(part)!.id, face: 'end' };
  holes.forEach((diameterMm, n) => {
    part = putModifier(part, { id: `hole-${n}`, kind: 'hole', name: `Hole ${n}`, face: top, at: [30, 20 + (n ? 50 : 0)], diameterMm, depthMm: null, metadata: {} });
  });
  return part;
}
function rig(holes: number[] = [], among: (part: PartDocument) => PartDocument = part => part): { assembly: AssemblyDocument; wallId: string } {
  const base = assemblyOf([output('From'), [0, 0, 0]], [output('To'), [200, 0, 0]]);
  const placed = insertPart(base, among(wall(holes)), [100, 0, HEIGHT + 30]);
  const wallId = placed.instances.at(-1)!.id;
  const turned = editDocument(placed, draft => { draft.instances.find(instance => instance.id === wallId)!.rotationRad = [0, Math.PI / 2, 0]; });
  return { assembly: connectPins(turned, pins.map(name => [{ instanceId: 'From', portId: 'out', pin: name }, { instanceId: 'To', portId: 'out', pin: name }])), wallId };
}

const found = async (assembly: AssemblyDocument): Promise<{ result: WireFitResult; blocked: BlockedCrossing }> => {
  const result = await checkWires(wireKernel, assembly, rebuilt);
  const blocked = result.runs.flatMap(run => run.crossings).find((item): item is BlockedCrossing => item.kind === 'blocked');
  return { result, blocked: blocked! };
};
const newest = (assembly: AssemblyDocument) => pendingProposals(assembly).at(-1)!;
const wallOf = (assembly: AssemblyDocument, wallId: string) => resolvePart(assembly, assembly.instances.find(item => item.id === wallId)!.reference);

describe('sizing from the bundle', () => {
  it('is the bundle plus the room W1 asks of an opening, rounded up to a tenth', () => {
    // The episode's wires: 20, 20 and 24 AWG make a bundle of about 3.15 mm.
    expect(bundleDiameterMm([20, 20, 24])).toBeCloseTo(3.155, 2);
    expect(holeDiameterMm(3.155, 0, 10)).toBe(3.4);
    expect(holeDiameterMm(3.2, 0, 10)).toBe(3.4);
    // At a slant the bundle's shadow is longer and it leans over the wall's depth.
    expect(holeDiameterMm(3.2, 20 * Math.PI / 180, 10)).toBeGreaterThan(holeDiameterMm(3.2, 0, 10) + 3);
    expect(grooveWidthMm(3.2, 0)).toBe(3.4);
  });

  it('leaves a place for wire heat to enlarge it', () => {
    expect(holeDiameterMm(3.2, 0, 10, { extraMm: 1.5, why: 'a warm wire in PETG' })).toBe(4.9);
  });
});

describe('a cable through a wall that cannot take the heat of its wires (plan task W3)', () => {
  const petg = (part: PartDocument) => editDocument(part, draft => { draft.material = { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' }; });

  it('is given a hole sized by the same figure as the heat check suggests, and says why', async () => {
    const { assembly: bare, wallId } = rig([], petg);
    const assembly = bare.nets.reduce((next, net) => updateNet(next, net.id, { currentA: 10 }), bare);
    const { result, blocked } = await found(assembly);
    const allowance = heatAllowance(assembly, result.runs[0].key, wallId, METRIC);
    expect(allowance.extraMm).toBeGreaterThan(0);
    const solid = evaluatePart(kernel, kernelPart(wallOf(assembly, wallId))).solid!;
    const plain = planOf(passageOptions(assembly, blocked, result.runs[0].bundleMm, solid).hole)!;
    const warm = planOf(passageOptions(assembly, blocked, result.runs[0].bundleMm, solid, allowance).hole)!;
    expect(warm.sizeMm).toBeGreaterThan(plain.sizeMm);
    // The check's suggested opening is this hole: one place sizes it.
    const heat = heatOfCable(cableRuns(assembly)[0]);
    expect(judgeHeat(heat, heatLimitOf('mat-petg-generic')!, null)!.openingMm).toBe(warm.sizeMm);

    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context, allowance);
    const rationale = newest(queued).rationale.join(' ');
    expect(rationale).toMatch(new RegExp(`Ø${String(warm.sizeMm)} mm hole`));
    expect(rationale).toMatch(/estimated at .* °C against 60 °C/);
    expect(rationale).not.toMatch(/Wire heat is not looked at/);
  });

  it('is given no more room, and is told the heat was looked at, where the wires run cool', async () => {
    const { assembly: bare, wallId } = rig([], petg);
    const assembly = bare.nets.reduce((next, net) => updateNet(next, net.id, { currentA: 1 }), bare);
    const { result } = await found(assembly);
    const allowance = heatAllowance(assembly, result.runs[0].key, wallId, METRIC);
    expect(allowance.extraMm).toBe(0);
    expect(allowance.why).toMatch(/Wire heat was looked at/);
    // And none where no current is entered: it is not looked at, and the proposal still says so.
    const quiet = heatAllowance(bare, result.runs[0].key, wallId, METRIC);
    expect(quiet.why).toBeNull();
  });
});

describe('a cable through a wall with no opening', () => {
  it('proposes one hole, sized from the bundle, as a review that changes nothing yet', async () => {
    const { assembly, wallId } = rig();
    const { result, blocked } = await found(assembly);
    expect(wireStanding(assembly, result)).toBe('fail');
    const options = passageOptions(assembly, blocked, result.runs[0].bundleMm, evaluatePart(kernel, kernelPart(wallOf(assembly, wallId))).solid!);
    const plan = planOf(options.hole)!;
    expect(plan).toMatchObject({ kind: 'hole', sizeMm: 3.4, depthMm: null });
    // The cable runs through the wall dead centre, so the hole is on it.
    const [hole] = plan.features;
    expect(hole).toMatchObject({ kind: 'hole', diameterMm: 3.4, depthMm: null });
    expect(options.groove).toHaveProperty('why');

    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context);
    expect(pendingProposals(queued)).toHaveLength(1);
    expect(wallOf(queued, wallId).features).toHaveLength(wallOf(assembly, wallId).features.length);
    const proposal = newest(queued);
    expect(proposal.title).toMatch(/Drill a hole for the From to To cable in Wall/);
    expect(proposal.rationale.join(' ')).toMatch(/Ø3\.4 mm hole takes the bundle with 0\.2 mm to spare/);
    expect(proposal.rationale.join(' ')).toMatch(/Wire heat is not looked at/);
    expect(proposal.rationale.join(' ')).toMatch(/no manufacturing process chosen/);
  });

  it('adds the hole to the part when accepted, the drawing carries the callout, and the check turns to Pass', async () => {
    const { assembly, wallId } = rig();
    const { result, blocked } = await found(assembly);
    const before = wallOf(assembly, wallId);
    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context);
    const accepted = acceptProposal(queued, newest(queued).id);

    const after = wallOf(accepted, wallId);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.versionId).not.toBe(before.versionId);
    const added = after.features.filter(item => !before.features.some(old => old.id === item.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ kind: 'hole', diameterMm: 3.4, depthMm: null });
    expect(added[0].metadata[WIRE_PASSAGE]).toMatchObject({ kind: 'hole', run: result.runs[0].key });
    // The assembly follows: the component pins the revised part.
    expect(accepted.instances.find(item => item.id === wallId)!.reference.versionId).toBe(after.versionId);
    expect(accepted.parts.filter(item => item.id === before.id)).toHaveLength(1);

    // The drawing is made from the part: the callout is there with no edit.
    const drawing = evaluatePart(kernel, kernelPart(after), { drawing: true }).drawing!;
    const plan = planDimensions({ geometry: drawing, features: after.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } });
    expect(plan.callouts.map(item => item.text)).toContain('Ø3.4 THRU');

    // W1's check, read again, passes and names the hole.
    const again = await checkWires(wireKernel, accepted, rebuilt);
    expect(again.runs[0].crossings.filter(item => item.kind === 'blocked')).toEqual([]);
    expect(again.runs[0].crossings.find(item => item.kind === 'opening')).toMatchObject({ kind: 'opening', opening: { diameterMm: 3.4, fits: true } });
    expect(wireStanding(accepted, again)).toBe('pass');
  });

  it('is taken back whole by one undo of the acceptance', async () => {
    const { assembly, wallId } = rig();
    const { result, blocked } = await found(assembly);
    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context);
    const accepted = acceptProposal(queued, newest(queued).id);
    const undone = reopenProposal(accepted, proposalsOf(accepted).at(-1)!.id);
    expect(wallOf(undone, wallId).features).toEqual(wallOf(assembly, wallId).features);
    expect(wallOf(undone, wallId).versionId).toBe(wallOf(assembly, wallId).versionId);
    expect(wireStanding(undone, await checkWires(wireKernel, undone, rebuilt))).toBe('fail');
  });

  it('refuses a stale result, and a second review for the same part while one waits', async () => {
    const { assembly } = rig();
    const { result, blocked } = await found(assembly);
    const moved = setRoute(assembly, cableRuns(assembly)[0].ends, { lengthMm: 400 });
    await expect(proposePassage(moved, result, blocked.id, 'hole', context)).rejects.toThrow(/changed since they were checked/);
    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context);
    await expect(proposePassage(queued, result, blocked.id, 'hole', context)).rejects.toThrow(/already waiting in the review queue/);
  });
});

describe('only where no opening exists', () => {
  it('proposes nothing where the cable already goes through a hole wide enough, and says which', async () => {
    const { assembly } = rig([8]);
    const result = await checkWires(wireKernel, assembly, rebuilt);
    const through = result.runs[0].crossings.find(item => item.kind === 'opening')!;
    await expect(proposePassage(assembly, result, through.id, 'hole', context)).rejects.toThrow(/already has a Ø8 mm hole that the cable goes through/);
  });

  it('proposes nothing beside a hole that is wide enough, and names it and how far out of line the cable is', async () => {
    const { assembly } = rig([8]);
    // The cable goes 10 mm out of line with the hole: it is blocked, but the part has a hole that would take it.
    const moved = setRoute(assembly, cableRuns(assembly)[0].ends, { via: [{ instanceId: 'From', atMm: [30, 30, HEIGHT] }, { instanceId: 'To', atMm: [30, 30, HEIGHT] }] });
    const { result, blocked } = await found(moved);
    expect(blocked.nearestOpening).toMatchObject({ diameterMm: 8, fits: true });
    await expect(proposePassage(moved, result, blocked.id, 'hole', context)).rejects.toThrow(/already has a Ø8 mm hole wide enough for the cable, .* out of line/);
  });

  it('proposes a hole where the nearby one is too narrow', async () => {
    const { assembly, wallId } = rig([3]);
    const { result, blocked } = await found(assembly);
    expect(blocked.nearestOpening).toMatchObject({ diameterMm: 3, fits: false });
    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context);
    expect(newest(queued)).toBeDefined();
    expect(wallOf(queued, wallId)).toBeDefined();
  });
});

describe('a cable at a slant to the wall', () => {
  /** The wall turned 15° off square to the cable. */
  const slanted = (): { assembly: AssemblyDocument; wallId: string } => {
    const { assembly, wallId } = rig();
    return { wallId, assembly: editDocument(assembly, draft => { draft.instances.find(item => item.id === wallId)!.rotationRad = [0, Math.PI / 2 + 15 * Math.PI / 180, 0]; }) };
  };

  it('is given a hole wide enough for the lean, and the cable then goes clear of the part', async () => {
    const { assembly, wallId } = slanted();
    const { result, blocked } = await found(assembly);
    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context);
    const accepted = acceptProposal(queued, newest(queued).id);
    const hole = wallOf(accepted, wallId).features.find(item => item.kind === 'hole' && item.metadata[WIRE_PASSAGE])!;
    expect(hole.kind === 'hole' && hole.diameterMm).toBeGreaterThan(holeDiameterMm(result.runs[0].bundleMm, 0, 10));
    expect(newest(queued).rationale.join(' ')).toMatch(/from square/);
    const again = await checkWires(wireKernel, accepted, rebuilt);
    expect(again.runs[0].crossings.filter(item => item.kind === 'blocked')).toEqual([]);
  });

  it('is not given a hole where it is too far from square, and is told to move a waypoint', async () => {
    const { assembly, wallId } = rig();
    const turned = editDocument(assembly, draft => { draft.instances.find(item => item.id === wallId)!.rotationRad = [0, Math.PI / 2 + 60 * Math.PI / 180, 0]; });
    const result = await checkWires(wireKernel, turned, rebuilt);
    // The cable runs along X between the boards; a wall this far from square may also catch the way up from a connector.
    const along = result.runs[0].crossings.find((item): item is BlockedCrossing => item.kind === 'blocked' && item.direction[0] > 0.9)!;
    await expect(proposePassage(turned, result, along.id, 'hole', context)).rejects.toThrow(/60° from square.*Move a waypoint/);
  });
});

describe('a cable along a surface', () => {
  /** A rail under the cable's way whose top face is 0.5 mm under the cable's middle, so the cable sinks into it by about a millimetre. */
  const railed = (): { assembly: AssemblyDocument; railId: string } => {
    const base = assemblyOf([output('From'), [0, 0, 0]], [output('To'), [200, 0, 0]]);
    const placed = insertPart(base, plate('Rail', [80, 40, 8.5]), [60, 0, 20]);
    const railId = placed.instances.at(-1)!.id;
    return { assembly: connectPins(placed, pins.map(name => [{ instanceId: 'From', portId: 'out', pin: name }, { instanceId: 'To', portId: 'out', pin: name }])), railId };
  };

  it('is told apart from one that goes through: a groove is proposed, not a hole', async () => {
    const { assembly, railId } = railed();
    const { result, blocked } = await found(assembly);
    expect(blocked.instanceId).toBe(railId);
    const options = passageOptions(assembly, blocked, result.runs[0].bundleMm, evaluatePart(kernel, kernelPart(wallOf(assembly, railId))).solid!);
    expect(options.hole).toMatchObject({ why: expect.stringMatching(/lies along the surface.*groove fits it better/) });
    expect(planOf(options.groove)).toMatchObject({ kind: 'groove', sizeMm: 3.4 });
  });

  it('is cut straight along the cable when accepted, and the cable then clears the part', async () => {
    const { assembly, railId } = railed();
    const { result, blocked } = await found(assembly);
    const before = wallOf(assembly, railId);
    const queued = await proposePassage(assembly, result, blocked.id, 'groove', context);
    expect(newest(queued).title).toMatch(/Cut a groove for the From to To cable in Rail/);
    expect(newest(queued).rationale.join(' ')).toMatch(/3\.4 mm wide groove, straight along X/);
    const accepted = acceptProposal(queued, newest(queued).id);
    const after = wallOf(accepted, railId);
    const added = after.features.filter(item => !before.features.some(old => old.id === item.id));
    expect(added.map(item => item.kind)).toEqual(['sketch', 'cut']);
    expect(added[1]).toMatchObject({ kind: 'cut', depthMm: null });
    expect(added[1].metadata[WIRE_PASSAGE]).toMatchObject({ kind: 'groove' });
    const solid = evaluatePart(kernel, kernelPart(after)).solid!;
    expect(solid.volumeMm3).toBeLessThan(evaluatePart(kernel, kernelPart(before)).solid!.volumeMm3);
    const again = await checkWires(wireKernel, accepted, rebuilt);
    expect(again.runs[0].crossings.filter(item => item.kind === 'blocked')).toEqual([]);
    expect(wireStanding(accepted, again)).toBe('pass');
    // One undo of the acceptance puts the part back.
    expect(wallOf(reopenProposal(accepted, proposalsOf(accepted).at(-1)!.id), railId).features).toEqual(before.features);
  });

  it('is not cut where the cable runs at a slant to the axes of the part', async () => {
    const { assembly, railId } = railed();
    const turned = editDocument(assembly, draft => { draft.instances.find(item => item.id === railId)!.rotationRad = [0, 0, 8 * Math.PI / 180]; });
    const { result, blocked } = await found(turned);
    await expect(proposePassage(turned, result, blocked.id, 'groove', context)).rejects.toThrow(/slant to the axes.*Move a waypoint/);
  });
});

describe('a standard part', () => {
  it('is never drilled: the cable is told to go round it', async () => {
    const { assembly, wallId } = rig();
    const library = editDocument(assembly, draft => {
      const instance = draft.instances.find(item => item.id === wallId)!;
      const part = draft.parts.find(item => item.versionId === instance.reference.versionId)!;
      part.source = { kind: 'library', libraryId: 'standard', itemId: 'wall', version: '1' };
    });
    const { result, blocked } = await found(library);
    await expect(proposePassage(library, result, blocked.id, 'hole', context)).rejects.toThrow(/standard part from a library.*goes round it/);
  });
});

describe('what the process rules say of the new opening', () => {
  const printed = (part: PartDocument): PartDocument => setProcess(part, 'fdm');
  const near = (at: [number, number], diameterMm: number) => (part: PartDocument): PartDocument =>
    putModifier(part, { id: 'screw-hole', kind: 'hole', name: 'Screw hole', face: { featureId: extrusionOf(part)!.id, face: 'end' }, at, diameterMm, depthMm: null, metadata: {} });

  const reviewOf = async (among: (part: PartDocument) => PartDocument, size?: [number, number, number]) => {
    const base = assemblyOf([output('From'), [0, 0, 0]], [output('To'), [200, 0, 0]]);
    const placed = insertPart(base, among(wall([], size)), [100, 0, HEIGHT + 30]);
    const wallId = placed.instances.at(-1)!.id;
    const turned = editDocument(placed, draft => { draft.instances.find(instance => instance.id === wallId)!.rotationRad = [0, Math.PI / 2, 0]; });
    const assembly = connectPins(turned, pins.map(name => [{ instanceId: 'From', portId: 'out', pin: name }, { instanceId: 'To', portId: 'out', pin: name }]));
    const { result, blocked } = await found(assembly);
    const queued = await proposePassage(assembly, result, blocked.id, 'hole', context);
    return newest(queued).rationale.join('\n');
  };

  it('is warned about a hole that would leave a thin wall at the edge of the part', async () => {
    // The cable is 2.2 mm from the wall's far edge: a 3.4 mm hole leaves 0.5 mm, under the 0.8 mm the printer's rules ask of a wall.
    const text = await reviewOf(wall => printed(wall), [100, 22.2, 10]);
    expect(text).toMatch(/leaves 0\.5 mm between its rim and the nearest edge or hole/);
    expect(text).toMatch(/Process rules, Wall thickness/);
  });

  it('is warned about a hole that would leave a thin wall beside a screw hole', async () => {
    const text = await reviewOf(part => printed(near([30, 23.9], 3)(part)));
    expect(text).toMatch(/leaves 0\.7 mm between its rim and the nearest edge or hole/);
    expect(text).toMatch(/Process rules, Wall thickness/);
  });

  it('is not warned where the opening has room all round, and says the rules found nothing new', async () => {
    const text = await reviewOf(wall => printed(wall));
    expect(text).not.toMatch(/Process rules, Wall thickness/);
    expect(text).toMatch(/process rules of Wall find nothing new/);
  });

  it('says the rules did not look, where the part has no process chosen', async () => {
    expect(await reviewOf(part => part)).toMatch(/no manufacturing process chosen/);
  });
});

describe('a cable too slanted for a hole drilled square', () => {
  it('is not given one far wider than the cable, and is told to move a waypoint', async () => {
    const { assembly, wallId } = rig();
    // 30° off square through a 10 mm wall would need a hole three bundles wide.
    const turned = editDocument(assembly, draft => { draft.instances.find(item => item.id === wallId)!.rotationRad = [0, Math.PI / 2 + 30 * Math.PI / 180, 0]; });
    const result = await checkWires(wireKernel, turned, rebuilt);
    const along = result.runs[0].crossings.find((item): item is BlockedCrossing => item.kind === 'blocked' && item.direction[0] > 0.9)!;
    await expect(proposePassage(turned, result, along.id, 'hole', context)).rejects.toThrow(/would have to be Ø[\d.]+ mm to take the 3\.15 mm cable at 30° from square, far wider than the cable/);
  });
});
