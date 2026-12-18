/* A screw and its holes: remembered as one joint, judged against each other, and changed together in one review. */
import { describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import { statedNeeds, requiredSafetyFactor } from '../checks/needs';
import type { CheckInput } from '../checks/types';
import { describeProposal } from '../precision/describeProposal';
import { openDocument, saveDocument } from '../precision/documentFile';
import {
  newAssembly, referenceTo, resolvePart, type AssemblyDocument, type CadDocument, type PartDocument,
} from '../precision/documents';
import { withExport } from '../precision/exports';
import { acceptProposal, proposeDocument, reopenProposal } from '../precision/proposals';
import type { KnownFaces } from '../precision/studies';
import { METRIC, US_CUSTOMARY } from '../units/units';
import { holesOf, proposeStandardParts, withHoleDiameter } from './fasteners';
import { holeFor } from './holeSizes';
import { jointsOf, misfits, proposeThreadChange, savedPartEdits, SCREW_RECIPE, threadsFitting } from './joints';
import { LOADS_FROM, LOADS_FROM_SIZING, LOADS_SCREW } from './loadMark';
import { sharedView } from './view';

const reopened = <T extends CadDocument>(document: T) => openDocument(JSON.parse(JSON.stringify(saveDocument(document)))).document as T;
const accept = <T extends CadDocument>(document: T) => document.proposals.reduce((current, proposal) => proposal.status === 'pending' ? acceptProposal(current, proposal.id) : current, document) as T;

const plate = (screw: string) => {
  const document = proposeDocument('mounting-plate', `plate 80 x 60 x 5 mm with ${screw} holes`, 'Base plate') as PartDocument;
  return acceptProposal(document, document.proposals[0].id);
};

/** Two plates one above the other, fastened with M5 screws, washers and nuts. */
function fastened(): AssemblyDocument {
  const part = plate('M5');
  const stack = { ...newAssembly('Stack'), parts: [part], instances: [0, 5].map((z, i) => ({
    id: `plate-${i}`, name: `Plate ${i + 1}`, reference: referenceTo(part),
    positionMm: [0, 0, z] as [number, number, number], rotationRad: [0, 0, 0] as [number, number, number], grounded: i === 0, metadata: {},
  })) };
  return accept(proposeStandardParts(stack));
}

/** The assembly with every hole of its plate widened to `diameterMm`, as "Update to revision" does after the part is edited. */
function widened(assembly: AssemblyDocument, diameterMm: number): AssemblyDocument {
  const before = resolvePart(assembly, assembly.instances[0].reference);
  let after = before;
  for (const hole of holesOf(before)) after = withHoleDiameter(after, hole.ref, diameterMm);
  after = { ...after, revision: before.revision + 1, versionId: `${before.versionId}-next` };
  return {
    ...assembly, parts: assembly.parts.map(part => part === before ? after : part),
    instances: assembly.instances.map(instance => instance.reference.versionId === before.versionId ? { ...instance, reference: referenceTo(after) } : instance),
  };
}

const noFaces = () => ({ faces: [], known: { keys: new Set<string>() } as KnownFaces, solid: null });
const input = (document: CadDocument, extra: Partial<CheckInput> = {}): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
  stated: statedNeeds(document, null), facesOf: noFaces as unknown as CheckInput['facesOf'], solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0, ...extra,
});
const jointChecks = (document: AssemblyDocument, extra: Partial<CheckInput> = {}) => runChecks(input(document, extra)).checks.filter(check => check.id.startsWith('joint:'));
const diameters = (assembly: AssemblyDocument) => [...new Set(assembly.instances.flatMap(instance => holesOf(resolvePart(assembly, instance.reference)).map(hole => hole.diameterMm)))];
const names = (assembly: AssemblyDocument) => assembly.instances.map(instance => instance.name);

describe('a fastened joint', () => {
  it('remembers its washer, nut and the hole in every part it joins', () => {
    const assembly = fastened();
    const joints = jointsOf(assembly);
    expect(joints).toHaveLength(4);
    for (const joint of joints) {
      expect(joint).toMatchObject({ thread: 'M5', remembered: true });
      expect(joint.washers).toHaveLength(1);
      expect(joint.nuts).toHaveLength(1);
      expect(joint.holes.map(hole => [hole.partName, hole.diameterMm, hole.role])).toEqual([['Plate 1', 5.5, 'clearance'], ['Plate 2', 5.5, 'clearance']]);
    }
    // It survives saving and reopening.
    expect(jointsOf(reopened(assembly)).map(joint => joint.holes.length)).toEqual([2, 2, 2, 2]);
  });

  it('is read from where the hardware sits when a design was made before joints remembered', () => {
    const assembly = fastened();
    const forgotten = { ...assembly, instances: assembly.instances.map(instance => ({ ...instance, metadata: {} })) };
    const joints = jointsOf(forgotten);
    expect(joints).toHaveLength(4);
    expect(joints.every(joint => !joint.remembered && joint.holes.length === 2 && joint.washers.length === 1 && joint.nuts.length === 1)).toBe(true);
  });

  it('passes while the holes are the standard size for the screw', () => {
    const checks = jointChecks(fastened());
    expect(checks.map(check => check.state)).toEqual(['pass', 'pass', 'pass', 'pass']);
    expect(checks[0].why).toBe('M5 × 16 socket head cap screw, class 8.8 through Ø5.5 mm holes in Plate 1 and Plate 2, the standard size for M5.');
  });
});

describe('a hole that no longer matches its screw', () => {
  it('fails in the Checks panel with the numbers, and offers a change of screw or of hole', () => {
    const assembly = widened(fastened(), 6.6);
    const checks = jointChecks(assembly);
    expect(checks.map(check => check.state)).toEqual(['fail', 'fail', 'fail', 'fail']);
    const [check] = checks;
    expect(check.why).toContain('Plate 1 has a Ø6.6 mm hole where M5 needs a Ø5.3 to 5.8 mm clearance hole, ISO 273 medium Ø5.5 mm.');
    expect(check.fix).toMatch(/Change the screw to M6/);
    expect(check.remedies?.map(remedy => remedy.label)).toEqual(['Review: change the screw to M6', 'Review: set the holes to M5 size']);
    expect(check.components).toEqual(expect.arrayContaining(['plate-0', 'plate-1']));
    // The panel counts and marks it.
    expect(runChecks(input(assembly)).toFix).toBe(4);
    expect(threadsFitting(jointsOf(assembly)[0])).toEqual(['M6']);
    expect(misfits(jointsOf(assembly)[0])).toHaveLength(2);
  });

  it('reads in US customary units', () => {
    const [check] = jointChecks(widened(fastened(), 6.6), { units: US_CUSTOMARY });
    expect(check.why).toContain('Ø0.26 in');
    expect(check.why).not.toMatch(/\d mm/);
  });

  it('accepts the standard sizes of the series, and no others', () => {
    expect([5.3, 5.5, 5.8].map(size => holeFor('M5', size))).toEqual(['clearance', 'clearance', 'clearance']);
    expect([5.2, 6, 6.6].map(size => holeFor('M5', size))).toEqual([undefined, undefined, undefined]);
    expect([4.2, 4.3].map(size => holeFor('M5', size))).toEqual(['tapped', 'tapped']);
  });
});

describe('changing the screw', () => {
  it('proposes every hole, hardware and drawing callout change in one review and changes nothing until accepted', () => {
    const before = fastened();
    const proposed = proposeThreadChange(before, [jointsOf(before)[0].id], 'M6');
    expect(proposed.instances).toEqual(before.instances);
    expect(proposed.parts).toEqual(before.parts);
    const [review] = proposed.proposals.filter(item => item.status === 'pending');
    expect(review.source.recipeId).toBe(SCREW_RECIPE);
    // The four joints share a hole size, so all four are in the one review.
    expect(review.title).toMatch(/^Change 4 screws from M5 to M6 × \d+, with their holes and drawings$/);
    const lines = describeProposal(proposed, review, 'mm');
    const text = JSON.stringify(lines);
    expect(text).toContain('“Plate 1”');
    expect(text).toContain('4 holes: Ø5.5 becomes Ø6.6 mm');
    // One plate is placed twice, so it is one part that changes, with the four holes its own line counts.
    expect(review.rationale![0]).toContain('changes holes in 1 part, the hardware of 4 joints and the drawings');
    expect(text).toContain('Its drawing: hole callout 4× Ø5.5 THRU becomes 4× Ø6.6 THRU (mm)');
    // Four screws change the same way, so they read as one line each.
    expect(lines.map(line => line.text)).toEqual(expect.arrayContaining([
      '4 × “M5 plain washer”: ISO 7089 M5 becomes ISO 7089 M6',
      expect.stringMatching(/^4 × “M5 × 16 socket head cap screw, class 8\.8”: ISO 4762 M5 × 16 8\.8 becomes ISO 4762 M6 × 20 8\.8, moved/),
      expect.stringMatching(/^4 × “M5 hex nut, class 8”: ISO 4032 M5 8 becomes ISO 4032 M6 8, moved/),
      '“Plate 1”, “Plate 2” follow the revised part to revision 2',
    ]));
  });

  it('on one accept updates the parts, the assembly and the hardware, and the checks pass again', () => {
    const before = fastened();
    const accepted = accept(proposeThreadChange(before, [jointsOf(before)[0].id], 'M6'));
    expect(diameters(accepted)).toEqual([6.6]);
    expect(names(accepted).filter(name => /^M\d/.test(name)).every(name => /^M6/.test(name))).toBe(true);
    // The part carries the next revision, in the assembly and under every instance of it.
    const revised = resolvePart(accepted, accepted.instances[0].reference);
    expect(revised.revision).toBe(resolvePart(before, before.instances[0].reference).revision + 1);
    expect(accepted.instances.filter(instance => instance.name.startsWith('Plate')).every(instance => instance.reference.versionId === revised.versionId)).toBe(true);
    expect(accepted.parts.filter(part => part.id === revised.id)).toHaveLength(1);
    expect(jointChecks(accepted).map(check => check.state)).toEqual(['pass', 'pass', 'pass', 'pass']);
    expect(jointsOf(accepted).every(joint => joint.thread === 'M6' && joint.remembered && joint.washers[0].item.thread === 'M6' && joint.nuts[0].item.thread === 'M6')).toBe(true);
    expect(accepted.parts.some(part => part.name.startsWith('M5'))).toBe(false);
    // The joints that fasten them carry the new names too.
    expect(accepted.mates.map(mate => mate.name).some(name => name.startsWith('M5'))).toBe(false);
    expect(accepted.mates.filter(mate => mate.name.startsWith('M6'))).toHaveLength(12);
    expect(reopened(accepted)).toEqual(accepted);
  });

  it('keeps the parts clamped: the washer where it was, the nut against the plates, the screw long enough', () => {
    const before = fastened();
    const accepted = accept(proposeThreadChange(before, [jointsOf(before)[0].id], 'M6'));
    const at = (assembly: AssemblyDocument, prefix: string) => assembly.instances.filter(instance => instance.name.startsWith(prefix)).map(instance => instance.positionMm[2]);
    // Two 5 mm plates 5 mm apart: washer on top at 10, 1.6 mm thick, nut 5.2 mm thick below.
    expect(at(accepted, 'M6 plain washer')).toEqual([10, 10, 10, 10]);
    expect(at(accepted, 'M6 hex nut')).toEqual([-5.2, -5.2, -5.2, -5.2]);
    const screw = jointsOf(accepted)[0];
    const [head] = at(accepted, 'M6 × ');
    // The head sits on the washer, and the shank is a thread diameter longer than washer and plates.
    expect(head).toBeCloseTo(10 + screw.washers[0].item.lengthMm!, 6);
    expect(screw.item.lengthMm!).toBeGreaterThanOrEqual(10 + screw.washers[0].item.lengthMm! + 6);
  });

  it('can be taken back with one undo, which puts every hole, part and screw as it was', () => {
    const before = fastened();
    const proposed = proposeThreadChange(before, [jointsOf(before)[0].id], 'M6');
    const accepted = accept(proposed);
    const undone = reopenProposal(accepted, proposed.proposals.at(-1)!.id);
    const byVersion = (parts: PartDocument[]) => [...parts].sort((a, b) => a.versionId.localeCompare(b.versionId));
    expect([undone.instances, byVersion(undone.parts), undone.nodes]).toEqual([before.instances, byVersion(before.parts), before.nodes]);
  });

  it('sets the holes back to the screw instead, as the other fix of a failing joint', () => {
    const widenedAssembly = widened(fastened(), 6.6);
    const accepted = accept(proposeThreadChange(widenedAssembly, [jointsOf(widenedAssembly)[0].id], 'M5'));
    expect(diameters(accepted)).toEqual([5.5]);
    // Only the holes change: the screws, washers and nuts are already M5.
    const hardware = (assembly: AssemblyDocument) => assembly.instances.filter(instance => /^M5/.test(instance.name)).map(instance => [instance.reference.versionId, instance.positionMm]);
    expect(hardware(accepted)).toEqual(hardware(widenedAssembly));
    expect(jointChecks(accepted).map(check => check.state)).toEqual(['pass', 'pass', 'pass', 'pass']);
  });

  it('changes the screw to the size the holes already are, without touching the parts', () => {
    const assembly = widened(fastened(), 6.6);
    const proposed = proposeThreadChange(assembly, [jointsOf(assembly)[0].id], 'M6');
    const review = proposed.proposals.at(-1)!;
    expect(review.changes.some(change => change.collection === 'parts' && change.before && change.after)).toBe(false);
    expect(review.rationale![0]).toContain('Accepting this changes the hardware of 4 joints, in one step.');
    const accepted = accept(proposed);
    expect(accepted.parts.some(part => part.name === 'Base plate' && part.revision > 2)).toBe(false);
    expect(jointChecks(accepted).map(check => check.state)).toEqual(['pass', 'pass', 'pass', 'pass']);
  });

  it('refuses a second review while one waits, a size that is already so, and a size without hardware', () => {
    const before = fastened();
    const id = jointsOf(before)[0].id;
    const proposed = proposeThreadChange(before, [id], 'M6');
    expect(() => proposeThreadChange(proposed, [id], 'M4')).toThrow('already waiting');
    expect(() => proposeThreadChange(before, [id], 'M5')).toThrow('already has M5');
    expect(() => proposeThreadChange(before, [id], 'M7')).toThrow('no M7');
    expect(() => proposeThreadChange(before, ['gone'], 'M6')).toThrow('no longer in the assembly');
  });

  it('says what it makes out of date: the study, screw loads recorded by Size fasteners, and downloaded files', () => {
    let assembly = fastened();
    const screw = assembly.instances.find(instance => /^M5 × 16/.test(instance.name))!;
    const part = resolvePart(assembly, assembly.instances[0].reference);
    const exported = withExport(part, 'pdf', 'base-plate-drawing.pdf', '2026-12-01T10:00:00.000Z');
    assembly = {
      ...assembly, parts: assembly.parts.map(item => item === part ? exported : item),
      instances: assembly.instances.map(instance => instance.id === screw.id
        ? { ...instance, demand: { safetyFactor: 2, axialN: 20 }, metadata: { ...instance.metadata, [LOADS_FROM]: LOADS_FROM_SIZING, [LOADS_SCREW]: screw.reference.versionId && 'iso4762-m5x16-8.8' } }
        : instance.reference.versionId === part.versionId ? { ...instance, reference: referenceTo(exported) } : instance),
    };
    const proposed = proposeThreadChange(assembly, [screw.id], 'M6');
    const why = proposed.proposals.at(-1)!.rationale.join(' ');
    expect(why).toContain('Out of date after this');
    expect(why).toContain('screw loads Size fasteners recorded');
    expect(why).toContain('downloaded files: Base plate drawing PDF');
    const accepted = accept(proposed);
    // The recorded loads were worked out for the M5 screw; this is an M6 one.
    const report = runChecks(input(accepted, { parts: [{ part: resolvePart(accepted, accepted.instances[0].reference), instanceId: 'plate-0' }] }));
    expect(report.checks.find(check => check.id === `rating:${screw.id}`)).toMatchObject({ state: 'out-of-date' });
    expect(report.checks.find(check => check.id.startsWith('download:'))).toMatchObject({ state: 'out-of-date', title: 'Base plate: downloaded drawing PDF' });
    expect(report.checks.find(check => check.id.startsWith('download:'))!.why).toContain('base-plate-drawing.pdf was downloaded on 2026-12-01');
  });

});

describe('the saved part follows the review', () => {
  it('is edited the same way, and put back when the review is undone, but not when it has moved on', () => {
    const before = fastened();
    const proposed = proposeThreadChange(before, [jointsOf(before)[0].id], 'M6');
    const review = proposed.proposals.at(-1)!;
    const original = resolvePart(before, before.instances[0].reference);
    const [edited] = savedPartEdits(review, [original], 'apply');
    expect(holesOf(edited).map(hole => hole.diameterMm)).toEqual([6.6, 6.6, 6.6, 6.6]);
    expect(edited.revision).toBe(original.revision);
    const [restored] = savedPartEdits(review, [edited], 'revert');
    expect(restored.features).toEqual(original.features);
    // A copy someone changed since is left alone.
    const moved = withHoleDiameter(original, holesOf(original)[0].ref, 5);
    expect(savedPartEdits(review, [moved], 'apply')).toEqual([]);
  });
});
