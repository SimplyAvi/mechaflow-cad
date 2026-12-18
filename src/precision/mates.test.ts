import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { documentSolids } from './documentAdapter';
import { openDocument, saveDocument } from './documentFile';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from './documents';
import { massRollUp } from './massProperties';
import {
  addMate, addSnapMate, anchorRefusal, anchorsOf, carryGroup, carryRefusal, driveMates, groupOf, drivenJoint, mateTree, mateValues, mobility, movedValues, poseMatrix,
  removeInstance, removeMate, setGrounded, setMateLimits, type MateInput,
} from './mates';
import { acceptProposal, proposalsOf, proposeDocument, reopenProposal } from './proposals';
import { acceptableIds, proposeSystemTree } from './systemTree';
import { insertComponent } from './placeSources';
import { buildBrief } from '../intent/brief';
import { choosePart, nodeInstanceId, recordPlacement, templateItemOf } from '../library/breakdown';
import { acceptProposals } from './proposals';

const bar = (name: string, size: [number, number, number] = [100, 20, 10], materialId?: string): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  if (materialId) part.material = { materialId, name: materialId };
  return part;
};

function build(...parts: PartDocument[]) {
  let assembly = newAssembly();
  const ids = parts.map(part => {
    const next = insertComponent(assembly, part);
    assembly = next.assembly;
    return next.instanceId;
  });
  return { assembly, ids };
}

/** Chain end to end along X: each part's −X face onto the previous part's +X face. */
function chain(count: number, kind: MateInput['kind'] = 'revolute', limits: MateInput['limits'] = null) {
  const built = build(...Array.from({ length: count }, (_, i) => bar(`Link ${i + 1}`)));
  let { assembly } = built;
  const mates = built.ids.slice(1).map((id, i) => {
    const next = addMate(assembly, { kind, axis: 'Z', limits, base: { instanceId: built.ids[i], anchorId: '+X' }, moving: { instanceId: id, anchorId: '-X' } });
    assembly = next.assembly;
    return next.mateId;
  });
  return { assembly, ids: built.ids, mates };
}

const at = (assembly: AssemblyDocument, id: string) => assembly.instances.find(item => item.id === id)!;
const position = (assembly: AssemblyDocument, id: string) => at(assembly, id).positionMm.map(value => Math.round(value * 1e6) / 1e6 || 0);
const quarter = Math.PI / 2;

describe('a mate with an offset', () => {
  const lay = (offsetMm?: [number, number, number]) => {
    const { assembly, ids } = build(bar('Plate', [200, 120, 6]), bar('Board', [60, 40, 10]));
    const mated = addMate(assembly, { kind: 'fastened', axis: 'Z', limits: null, ...offsetMm && { offsetMm }, base: { instanceId: ids[0], anchorId: '+Z' }, moving: { instanceId: ids[1], anchorId: '-Z' } });
    return { assembly: mated.assembly, id: ids[1] };
  };

  it('puts the moving point on the base point when there is none, and the offset away from it when there is', () => {
    const centered = lay();
    expect(position(centered.assembly, centered.id)).toEqual([0, 0, 8]);
    const offset = lay([-60, 25, 0]);
    // The board's underside rests on the plate's top at 3 mm, 60 mm back and 25 mm across, so its middle is 5 mm above.
    expect(position(offset.assembly, offset.id)).toEqual([-60, 25, 8]);
  });

  it('is kept in the mate, so the board stays there when the plate moves and the document is saved and reopened', () => {
    const offset = lay([-60, 25, 0]);
    const reopened = openDocument(JSON.parse(JSON.stringify(saveDocument(offset.assembly)))).document as AssemblyDocument;
    expect(position(reopened, offset.id)).toEqual([-60, 25, 8]);
    expect(reopened.mates).toEqual(offset.assembly.mates);
    expect(mobility(reopened).dof).toBe(0);
  });
});

describe('degrees of freedom', () => {
  it.each([['fastened', 0], ['revolute', 1], ['slider', 1], ['cylindrical', 2], ['planar', 3]] as const)('a grounded part and one %s mate leave %i', (kind, dof) => {
    expect(mobility(chain(2, kind).assembly).dof).toBe(dof);
  });

  it('counts six for every floating body, and adds up along a chain', () => {
    const loose = build(bar('a'), bar('b'));
    expect(mobility(loose.assembly)).toEqual({ dof: 6, grounded: true, loops: 0 });
    expect(mobility(setGrounded(loose.assembly, loose.ids[0], false)).dof).toBe(12);
    const { assembly, ids } = chain(4);
    expect(mobility(assembly).dof).toBe(3);
    expect(mobility(setGrounded(assembly, ids[0], false)).dof).toBe(9);
    expect(mobility(removeMate(assembly, assembly.mates[1].id)).dof).toBe(1 + 6 + 1);
  });

  it('refuses a second ground or a mate that would close a loop', () => {
    const { assembly, ids } = chain(3);
    expect(() => addMate(assembly, { kind: 'revolute', axis: 'Z', limits: null, base: { instanceId: ids[0], anchorId: 'center' }, moving: { instanceId: ids[2], anchorId: 'center' } })).toThrow('Closed loops');
    expect(() => setGrounded(assembly, ids[2], true)).toThrow('already held by anchored Link 1');
    const two = build(bar('a'), bar('b'));
    const both = setGrounded(two.assembly, two.ids[1], true);
    expect(() => addMate(both, { kind: 'slider', axis: 'X', limits: null, base: { instanceId: two.ids[0], anchorId: 'center' }, moving: { instanceId: two.ids[1], anchorId: 'center' } })).toThrow('Both sides are anchored');
  });

  it('reports a loaded closed loop instead of solving it', () => {
    const { assembly, ids } = chain(3);
    const looped = structuredClone(assembly);
    looped.mates.push({ ...structuredClone(looped.mates[0]), id: 'extra', name: 'Extra', ends: [{ instanceId: ids[2], portId: null, frame: null }, { instanceId: ids[0], portId: null, frame: null }] });
    expect(mobility(looped)).toEqual({ dof: null, grounded: true, loops: 1 });
    expect(driveMates(looped, { [looped.mates[0].id]: { rz: 1 } }).instances).toEqual(looped.instances);
  });
});

describe('open chain motion', () => {
  it('brings the mated points together without turning either part', () => {
    const { assembly, ids } = chain(3);
    expect(position(assembly, ids[1])).toEqual([100, 0, 0]);
    expect(position(assembly, ids[2])).toEqual([200, 0, 0]);
    expect(at(assembly, ids[2]).rotationRad).toEqual([0, 0, 0]);
    expect(() => saveDocument(assembly)).not.toThrow();
  });

  it('carries everything beyond a joint and nothing before it', () => {
    const { assembly, ids, mates } = chain(3);
    const turned = driveMates(assembly, { [mates[0]]: { rz: quarter } });
    expect(position(turned, ids[0])).toEqual([0, 0, 0]);
    // The joint is at x = 50; the second link now points along +Y from it, the third after it.
    expect(position(turned, ids[1])).toEqual([50, 50, 0]);
    expect(position(turned, ids[2])).toEqual([50, 150, 0]);
    const bent = driveMates(turned, { [mates[1]]: { rz: -quarter } });
    expect(position(bent, ids[1])).toEqual([50, 50, 0]);
    expect(position(bent, ids[2])).toEqual([100, 100, 0]);
    expect(mateValues(bent, bent.mates[0]).rz).toBeCloseTo(quarter);
    expect(mateValues(bent, bent.mates[1]).rz).toBeCloseTo(-quarter);
  });

  it('moves the other side when the base of the mate is the free one', () => {
    const two = build(bar('arm'), bar('post'));
    let assembly = setGrounded(setGrounded(two.assembly, two.ids[0], false), two.ids[1], true);
    const before = position(assembly, two.ids[1]);
    const mated = addMate(assembly, { kind: 'revolute', axis: 'Z', limits: null, base: { instanceId: two.ids[0], anchorId: '+X' }, moving: { instanceId: two.ids[1], anchorId: '-X' } });
    assembly = mated.assembly;
    expect(position(assembly, two.ids[1])).toEqual(before);
    const turned = driveMates(assembly, { [mated.mateId]: { rz: quarter } });
    expect(position(turned, two.ids[1])).toEqual(before);
    // The joint still reads second-end-from-first, so the first part turned the other way.
    expect(at(turned, two.ids[0]).rotationRad[2]).toBeCloseTo(-quarter);
    expect(mateValues(turned, turned.mates[0]).rz).toBeCloseTo(quarter);
  });

  it('keeps the chosen base in place when nothing is grounded', () => {
    const two = build(bar('a'), bar('b'));
    const floating = setGrounded(two.assembly, two.ids[0], false);
    const before = position(floating, two.ids[1]);
    const { assembly } = addMate(floating, { kind: 'fastened', axis: 'Z', limits: null, base: { instanceId: two.ids[1], anchorId: '+X' }, moving: { instanceId: two.ids[0], anchorId: '-X' } });
    expect(position(assembly, two.ids[1])).toEqual(before);
    expect(position(assembly, two.ids[0])).toEqual([before[0] + 100, 0, 0]);
  });

  it('slides, slides and turns, and moves on a plane along the mate axes', () => {
    const slider = chain(2, 'slider');
    expect(position(driveMates(slider.assembly, { [slider.mates[0]]: { tz: 25, rz: 1 } }), slider.ids[1])).toEqual([100, 0, 25]);
    const cylinder = chain(2, 'cylindrical');
    const both = driveMates(cylinder.assembly, { [cylinder.mates[0]]: { tz: 10, rz: quarter } });
    expect(position(both, cylinder.ids[1])).toEqual([50, 50, 10]);
    const planar = chain(2, 'planar');
    const moved = driveMates(planar.assembly, { [planar.mates[0]]: { tx: 5, ty: -7, tz: 100 } });
    expect(position(moved, planar.ids[1])).toEqual([105, -7, 0]);
  });
});

describe('limits', () => {
  const limits = { translationMm: [-10, 30] as [number, number], rotationRad: [-1, 2] as [number, number] };

  it.each([['revolute', 'rz', -1, 2], ['slider', 'tz', -10, 30], ['cylindrical', 'rz', -1, 2], ['cylindrical', 'tz', -10, 30], ['planar', 'tx', -10, 30], ['planar', 'ty', -10, 30]] as const)('holds a %s mate %s inside its range', (kind, dof, low, high) => {
    const { assembly, mates } = chain(2, kind, limits);
    for (const [asked, held] of [[-500, low], [500, high], [0.5, 0.5]]) {
      const next = driveMates(assembly, { [mates[0]]: { [dof]: asked } });
      expect(mateValues(next, next.mates[0])[dof]).toBeCloseTo(held);
    }
  });

  it('reads a range that reaches past a half turn', () => {
    const { assembly, mates } = chain(2, 'revolute', { translationMm: null, rotationRad: [0, 1.5 * Math.PI] });
    const next = driveMates(assembly, { [mates[0]]: { rz: 1.4 * Math.PI } });
    expect(mateValues(next, next.mates[0]).rz).toBeCloseTo(1.4 * Math.PI);
  });

  it('moves a joint into limits set after the fact', () => {
    const { assembly, mates } = chain(2);
    const turned = driveMates(assembly, { [mates[0]]: { rz: 1.5 } });
    const limited = setMateLimits(turned, mates[0], { translationMm: null, rotationRad: [-0.5, 0.5] });
    expect(mateValues(limited, limited.mates[0]).rz).toBeCloseTo(0.5);
    // A new mate whose range excludes zero starts at the nearest end.
    const started = chain(2, 'slider', { translationMm: [15, 40], rotationRad: null });
    expect(position(started.assembly, started.ids[1])).toEqual([100, 0, 15]);
  });
});

describe('recorded mates', () => {
  it('keeps the saved placement of a mate with no connectors, then records them when it moves', () => {
    const { assembly, ids } = build(bar('a'), bar('b'));
    const loose = structuredClone(assembly);
    loose.mates.push({ id: 'm', name: 'Imported', kind: 'revolute', ends: [{ instanceId: ids[0], portId: null, frame: null }, { instanceId: ids[1], portId: null, frame: null }], motion: null, limits: null, metadata: {} });
    expect(driveMates(loose).instances).toEqual(loose.instances);
    const turned = driveMates(loose, { m: { rz: quarter } });
    expect(turned.mates[0].ends.every(end => end.frame)).toBe(true);
    // It turned about its own origin, where the mate sits.
    expect(position(turned, ids[1])).toEqual(position(loose, ids[1]));
    expect(mateValues(turned, turned.mates[0]).rz).toBeCloseTo(quarter);
  });

  it('ignores an unspecified connection', () => {
    const { assembly } = chain(2);
    assembly.mates[0].kind = 'unspecified';
    expect(mobility(assembly).dof).toBe(6);
    expect(mateTree(assembly).joints).toEqual([]);
  });

  it('drops the mates and unused snapshot of a removed component', () => {
    const { assembly, ids } = chain(3);
    const next = removeInstance(assembly, ids[1]);
    expect(next.instances.map(item => item.id)).toEqual([ids[0], ids[2]]);
    expect(next.mates).toEqual([]);
    expect(next.parts).toHaveLength(2);
  });
});

describe('a proposed motor joint', () => {
  const accepted = () => {
    const proposed = proposeDocument('motor-joint', 'A joint with a NEMA 17 motor mount', 'Joint') as AssemblyDocument;
    return proposalsOf(proposed).reduce((document, item) => acceptProposal(document, item.id), proposed);
  };
  // Proposals saved before mates had connectors named ports a clearance gap apart.
  const unframed = (assembly: AssemblyDocument): AssemblyDocument =>
    ({ ...assembly, mates: assembly.mates.map(mate => ({ ...mate, ends: mate.ends.map(end => ({ ...end, frame: null })) as typeof mate.ends })) });

  it('still refuses to reopen once its joint is deleted, instead of forgetting it added one', () => {
    const assembly = accepted(), joint = proposalsOf(assembly).find(item => item.changes.some(change => change.collection === 'mates'))!;
    const deleted = removeMate(assembly, assembly.mates[0].id);
    expect(proposalsOf(deleted).find(item => item.id === joint.id)!.changes).toEqual(joint.changes);
    expect(() => reopenProposal(deleted, joint.id)).toThrow();
  });

  it.each([['records its connectors', accepted], ['saved without connectors', () => unframed(accepted())]])('turns about the shaft and keeps its clearance when it %s', (_, build) => {
    const assembly = build(), mate = assembly.mates[0];
    const link = mate.ends[1].instanceId;
    expect(mateValues(assembly, mate).rz).toBeCloseTo(0, 9);
    const turned = driveMates(assembly, { [mate.id]: { rz: quarter } });
    expect(position(turned, link)).toEqual(position(assembly, link));
    expect(at(turned, link).rotationRad).not.toEqual(at(assembly, link).rotationRad);
    expect(mateValues(turned, turned.mates[0]).rz).toBeCloseTo(quarter, 6);
  });
});

describe('dragging', () => {
  it('drives the nearest joint that can move', () => {
    const base = chain(2);
    const extra = insertComponent(base.assembly, bar('Motor', [20, 20, 20]));
    const { assembly } = addMate(extra.assembly, { kind: 'fastened', axis: 'Z', limits: null, base: { instanceId: base.ids[1], anchorId: '+Z' }, moving: { instanceId: extra.instanceId, anchorId: '-Z' } });
    expect(drivenJoint(assembly, extra.instanceId)!.mate.id).toBe(base.mates[0]);
    expect(drivenJoint(assembly, base.ids[0])).toBeNull();
  });

  it('turns the grabbed side the way it was pulled, whichever end it is', () => {
    const still = { tx: 0, ty: 0, tz: 0, rz: 0 };
    expect(movedValues({ ...still, rz: 0.2 }, { ...still, rz: 0.3 }, false).rz).toBeCloseTo(0.5);
    expect(movedValues({ ...still, rz: 0.2 }, { ...still, rz: 0.3 }, true).rz).toBeCloseTo(-0.1);
    expect(movedValues({ ...still, tz: 5 }, { ...still, tz: 3 }, true).tz).toBeCloseTo(2);
  });
});

describe('exploded view and mass', () => {
  it('pulls each component away from its joint, carried by the chain', () => {
    const { assembly } = chain(3);
    const [first, second, third] = documentSolids(assembly).map(solid => solid.separation);
    expect(first).toEqual([0, 0, 0]);
    expect(second[0]).toBeGreaterThan(10);
    expect(second.slice(1)).toEqual([0, 0]);
    expect(third[0]).toBeCloseTo(second[0] * 2);
  });

  it('rolls mass and center of mass up from part materials, and says what it left out', () => {
    const steel = bar('steel', [10, 10, 10], 'mat-low-carbon-steel'), plastic = bar('pla', [10, 10, 10], 'mat-pla-generic');
    const { assembly } = build(steel, plastic, bar('unknown'));
    assembly.instances[1].positionMm = [30, 0, 0];
    const mass = massRollUp(assembly);
    expect(mass.massKg).toBeCloseTo(0.00785 + 0.00124);
    // At x = 0 and 30 (10 mm wide, 20 mm apart).
    expect(mass.centerMm![0]).toBeCloseTo(30 * 0.00124 / 0.00909);
    expect(mass).toMatchObject({ counted: 2, missing: ['unknown'] });
    expect(massRollUp(build(bar('none')).assembly)).toMatchObject({ massKg: 0, centerMm: null });
  });

  it('centers an off-center extruded profile where its volume is', () => {
    const part = newPart('wedge'), plane = part.datumPlanes[0].id;
    part.features = [
      { id: 's', kind: 'sketch', name: 'Sketch', planeId: plane, dimensions: [], constraints: [], metadata: {},
        points: [{ id: 'a', uv: [0, 0] }, { id: 'b', uv: [30, 0] }, { id: 'c', uv: [0, 30] }],
        entities: [{ id: '1', kind: 'line', start: 'a', end: 'b' }, { id: '2', kind: 'line', start: 'b', end: 'c' }, { id: '3', kind: 'line', start: 'c', end: 'a' }] },
      { id: 'e', kind: 'extrude', name: 'Extrude', sketchId: 's', depthMm: 6, metadata: {} },
    ];
    part.body = { id: 'body', featureId: 'e', color: '#356caa' };
    part.material = { materialId: 'mat-pla-generic', name: 'PLA' };
    const { assembly } = build(part);
    const center = massRollUp(assembly).centerMm!;
    expect(center.map(value => Math.round(value * 1000) / 1000)).toEqual([10, 10, 3]);
  });

  it('offers the middle and six faces as mate points', () => {
    const { assembly, ids } = build(bar('a'));
    const anchors = anchorsOf(assembly, ids[0]);
    expect(anchors.map(item => item.id)).toEqual(['center', '-X', '+X', '-Y', '+Y', '-Z', '+Z']);
    expect(new Vector3(...anchors[2].originMm).applyMatrix4(poseMatrix(assembly.instances[0])).toArray()).toEqual([50, 0, 0]);
  });
});

describe('mates beside a system tree', () => {
  it('keeps the empty parts its nodes refer to when a component is removed', () => {
    const brief = buildBrief({
      statement: 'A prosthetic arm', domain: { id: 'arm', chosen: true }, kind: { id: 'human', chosen: true }, entries: {},
    });
    const proposed = proposeSystemTree({ ...newAssembly('Design'), brief });
    const treed = acceptProposals(proposed, acceptableIds(proposed));
    expect(treed.parts.length).toBeGreaterThan(0);
    const { assembly, instanceId } = insertComponent(treed, bar('Link'));
    const removed = removeInstance(assembly, instanceId);
    expect(removed.parts).toEqual(treed.parts);
    const saved = JSON.parse(JSON.stringify(saveDocument(removed))) as unknown;
    expect(openDocument(saved).document).toMatchObject({ nodes: treed.nodes, instances: [] });
  });

  /** Two joint motors chosen for tree nodes, the second snapped onto the first, both then reopened. */
  const reopenedPair = () => {
    const brief = buildBrief({
      statement: 'A robot arm', domain: { id: 'arm', chosen: true }, kind: { id: 'industrial', chosen: true }, entries: {},
    });
    const proposed = proposeSystemTree({ ...newAssembly('Design'), brief });
    let assembly = acceptProposals(proposed, acceptableIds(proposed));
    const nodes = assembly.nodes.filter(node => templateItemOf(node) === 'joint-motor').slice(0, 2);
    for (const node of nodes) assembly = choosePart(assembly, node.id, 'motor-nema17-17hs19-2004s1');
    const [baseId, movingId] = nodes.map(node => nodeInstanceId(node.id));
    const mated = addMate(assembly, { kind: 'fastened', axis: 'Z', limits: null, base: { instanceId: baseId, anchorId: '+X' }, moving: { instanceId: movingId, anchorId: '-X' } });
    assembly = recordPlacement(recordPlacement(mated.assembly, baseId), movingId, mated.mateId);
    const [base, moving] = nodes.map(node => assembly.proposals.find(item => item.changes.some(change => change.collection === 'nodes' && change.after?.id === node.id))!.id);
    return { assembly: reopenProposal(reopenProposal(assembly, moving), base), base, moving, mateId: mated.mateId };
  };

  it('accepts a reopened node without its snap mate when what it was snapped to is not there, and reopens it again', () => {
    const { assembly, moving } = reopenedPair();
    const accepted = acceptProposal(assembly, moving);
    expect(accepted.instances).toHaveLength(1);
    expect(accepted.mates).toEqual([]);
    const again = reopenProposal(accepted, moving);
    expect(again.instances).toEqual([]);
    expect(acceptProposal(again, moving).instances).toEqual(accepted.instances);
  });

  it('keeps the snap mate when both parts are accepted together, in either order', () => {
    const { assembly, base, moving, mateId } = reopenedPair();
    for (const ids of [[base, moving], [moving, base]]) expect(acceptProposals(assembly, ids).mates.map(mate => mate.id)).toEqual([mateId]);
  });
});


describe('carrying a part and mating it where it lands', () => {
  const floating = (count: number) => {
    const { assembly, ids } = chain(count);
    return { assembly: setGrounded(assembly, ids[0], false), ids };
  };

  it('says why an anchored part, or one mated to it, is not carried', () => {
    const { assembly, ids } = chain(3);
    expect(carryRefusal(assembly, ids[0])).toContain('is anchored');
    // What hangs from the anchored part stays put with it.
    expect(carryRefusal(assembly, ids[2])).toContain('what is mated to it');
    expect(carryRefusal(setGrounded(assembly, ids[0], false), ids[2])).toBeNull();
    expect(groupOf(assembly, ids[1])).toEqual(expect.arrayContaining(ids));
  });

  it('carries a part with everything mated to it and leaves the joints as they were', () => {
    const { assembly, ids } = floating(3);
    const before = assembly.mates.map(mate => mateValues(assembly, mate));
    const moved = carryGroup(assembly, ids[1], new Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 0, 40));
    for (const id of ids) {
      const was = assembly.instances.find(item => item.id === id)!.positionMm;
      const now = moved.instances.find(item => item.id === id)!.positionMm;
      [-was[1], was[0], 40].forEach((value, axis) => expect(now[axis]).toBeCloseTo(value, 6));
    }
    moved.mates.forEach((mate, i) => {
      const now = mateValues(moved, mate);
      for (const dof of ['tx', 'ty', 'tz', 'rz'] as const) expect(now[dof]).toBeCloseTo(before[i][dof], 6);
    });
  });

  it('turns and places a part, then mates it there with the joint at zero, moving as its kind says', () => {
    const { assembly, ids } = build(bar('Base'), bar('Block', [10, 10, 10]));
    const base = setGrounded(assembly, ids[0], true);
    // The block, lifted 5 mm off the base's top face and turned a quarter about Z, meets it at its top.
    const top = anchorsOf(base, ids[0]).find(item => item.id === '+Z')!.originMm;
    const transform = new Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 0, 0);
    const frame = new Matrix4().setPosition(top[0], top[1], top[2]);
    const next = addSnapMate(base, { baseId: ids[0], movingId: ids[1], kind: 'planar', transform, frame });
    expect(next.assembly.mates).toHaveLength(1);
    expect(next.assembly.mates[0]).toMatchObject({ kind: 'planar', motion: null, name: 'Planar 1' });
    // It rests there free to slide and turn; fixed, the same placement leaves nothing free.
    expect(mobility(next.assembly).dof).toBe(3);
    const fixed = addSnapMate(base, { baseId: ids[0], movingId: ids[1], kind: 'fastened', transform, frame, mateId: next.mateId });
    expect(fixed.assembly.mates[0]).toMatchObject({ id: next.mateId, kind: 'fastened', name: 'Fastened 1' });
    expect(fixed.assembly.instances).toEqual(next.assembly.instances);
    expect(mobility(fixed.assembly).dof).toBe(0);
    const values = mateValues(next.assembly, next.assembly.mates[0]);
    for (const dof of ['tx', 'ty', 'tz', 'rz'] as const) expect(values[dof]).toBeCloseTo(0, 6);
    expect(next.assembly.instances[1].rotationRad[2]).toBeCloseTo(Math.PI / 2, 6);
    expect(() => addSnapMate(next.assembly, { baseId: ids[0], movingId: ids[1], kind: 'planar', transform, frame })).toThrow('already connected');
  });

  it('refuses to anchor a part whose group is already held', () => {
    const { assembly, ids } = chain(2);
    expect(anchorRefusal(assembly, ids[1])).toContain('already held by anchored Link 1');
    expect(anchorRefusal(assembly, ids[0])).toBeNull();
  });
});
