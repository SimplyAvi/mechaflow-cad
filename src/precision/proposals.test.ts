import { beforeAll, describe, expect, it } from 'vitest';
import { documentSolids } from './documentAdapter';
import { editDocument, openDocument, saveDocument } from './documentFile';
import type { AssemblyDocument, CadDocument, PartDocument, SketchFeature } from './documents';
import { createGeometry, featureSize, volumeMm3 } from './model';
import { extrudeSketch, setExtrusionDepth } from './partAuthoring';
import { closedProfile } from './profile';
import {
  acceptProposal, blockedReason, editProposal, pendingProposals, previewDocument, proposalsOf, proposeDocument,
  rejectProposal, reopenProposal,
} from './proposals';
import { mobility } from './mates';
import { matchRecipe, recipeById } from './recipes';
import { addPoint, finishSketch, newDraft, newSketch } from './sketchDraft';
import { profileOf } from './sketchGeometry';
import { loadSketchSolver, type SketchSolver } from './sketchSolver';

let solver: SketchSolver;
beforeAll(async () => { solver = await loadSketchSolver(); });

const plate = (prompt = 'mounting plate') => proposeDocument('mounting-plate', prompt, 'Plate') as PartDocument;
const joint = (prompt = 'joint with motor mount') => proposeDocument('motor-joint', prompt, 'Joint') as AssemblyDocument;
const ids = (document: CadDocument) => proposalsOf(document).map(item => item.id);
const statuses = (document: CadDocument) => proposalsOf(document).map(item => item.status);
const acceptAll = <T extends CadDocument>(document: T): T => ids(document).reduce((next, id) => acceptProposal(next, id), document);
const parameter = (document: CadDocument, index: number, name: string) => proposalsOf(document)[index].source.parameters.find(item => item.name === name);
/** The geometry and nothing of the queue. */
const model = (document: CadDocument) => ({ ...document, proposals: [] });
const sketches = (document: CadDocument): SketchFeature[] => proposalsOf(document).flatMap(item => item.changes).flatMap(change => {
  if (change.collection === 'features') return change.after?.kind === 'sketch' ? [change.after] : [];
  if (change.collection !== 'parts') return [];
  return change.after!.features.filter((feature): feature is SketchFeature => feature.kind === 'sketch');
});

/** Every edge is shared by exactly two triangles, in opposite directions. */
function expectWatertight(part: ReturnType<typeof documentSolids>[number]) {
  const geometry = createGeometry(part.feature);
  const position = geometry.getAttribute('position');
  const count = geometry.index?.count ?? position.count;
  const key = (i: number) => {
    const at = geometry.index ? geometry.index.getX(i) : i;
    return [position.getX(at), position.getY(at), position.getZ(at)].map(value => value.toFixed(3)).join();
  };
  const edges = new Map<string, number>();
  for (let i = 0; i < count; i += 3) {
    for (let side = 0; side < 3; side++) {
      const a = key(i + side), b = key(i + (side + 1) % 3);
      const [edge, turn] = a < b ? [`${a}|${b}`, 1] : [`${b}|${a}`, -1];
      edges.set(edge, (edges.get(edge) ?? 0) + turn);
    }
  }
  expect([...edges.values()].filter(balance => balance !== 0)).toEqual([]);
  geometry.dispose();
}

describe('a request', () => {
  it('is matched only when it plainly names a recipe', () => {
    expect(matchRecipe('A mounting plate with M4 holes')).toBe('mounting-plate');
    expect(matchRecipe('joint with motor mount')).toBe('motor-joint');
    expect(matchRecipe('a NEMA 17 motor mounting plate')).toBe('motor-joint');
    expect(matchRecipe('a robot arm that lifts 5 lb')).toBeNull();
  });

  it('keeps stated values apart from defaults', () => {
    const document = plate('A mounting plate 12 x 7 cm, 6 mm thick, M5.');
    expect(parameter(document, 0, 'plate.screw')).toMatchObject({ value: 'M5', basis: 'stated' });
    expect(parameter(document, 0, 'plate.width')).toMatchObject({ value: 120, basis: 'stated', unit: 'mm' });
    expect(parameter(document, 0, 'plate.height')).toMatchObject({ value: 70, basis: 'stated' });
    expect(parameter(document, 0, 'plate.thickness')).toMatchObject({ value: 6, basis: 'stated' });
    expect(parameter(document, 0, 'plate.inset')).toMatchObject({ value: 10, basis: 'defaulted' });
    expect(recipeById('mounting-plate')!.read('plate with 4 x 4.5 mm holes')).toEqual({});
    expect(recipeById('motor-joint')!.read('NEMA23 joint with a 6 in link')).toEqual({ 'mount.motor': 'NEMA 23', 'link.length': 152.4 });
  });

  it('says that a named load was not checked', () => {
    expect(proposalsOf(plate('plate for a 5 lb load'))[0].rationale.join(' ')).toContain('Nothing proposed here is sized or checked');
    expect(proposalsOf(plate())[0].rationale.join(' ')).not.toContain('checked');
  });
});

describe('recipe geometry', () => {
  it('proposes a plate as a sketch and an extrusion with four through holes', () => {
    const accepted = acceptAll(plate('plate 80 x 60 x 5 mm with M4 holes'));
    expect(accepted.features.map(feature => feature.kind)).toEqual(['sketch', 'extrude']);
    const [solid] = documentSolids(accepted);
    expect(featureSize(solid.feature)).toEqual([80, 60, 5]);
    expect(volumeMm3(solid.feature)).toBeCloseTo((80 * 60 - 4 * Math.PI * 2.25 ** 2) * 5, 8);
    expectWatertight(solid);
    const profile = closedProfile(profileOf(accepted.features[0] as SketchFeature));
    expect(profile.holes).toHaveLength(4);
    expect(accepted.ports.map(port => port.frame!.originMm)).toEqual([[8, 8, 5], [72, 8, 5], [72, 52, 5], [8, 52, 5]]);
  });

  it('proposes a motor mount, a link and a joint between their ports', () => {
    const accepted = acceptAll(joint());
    expect(accepted.instances.map(instance => instance.name).filter(name => !name.startsWith('M3 '))).toEqual([
      'Motor mount plate', 'Output link', 'NEMA 17 stepper motor, 0.59 N·m (17HS19-2004S1)',
    ]);
    const [joined, ...others] = accepted.mates.filter(mate => mate.kind !== 'fastened');
    expect([joined, ...others]).toHaveLength(1);
    expect(joined).toMatchObject({ kind: 'revolute', motion: 'driven' });
    const [mount, link] = documentSolids(accepted);
    expect(featureSize(mount.feature)).toEqual([50.3, 50.3, 6]);
    expect(volumeMm3(mount.feature)).toBeCloseTo((50.3 ** 2 - Math.PI * 11.25 ** 2 - 4 * Math.PI * 1.7 ** 2) * 6, 6);
    expect(featureSize(link.feature)).toEqual([120, 20, 6]);
    expect(volumeMm3(link.feature)).toBeCloseTo((100 * 20 + Math.PI * 100 - Math.PI * 2.5 ** 2 - Math.PI * 2.75 ** 2) * 6, 6);
    // The link clears the washer and the M3 screw head on the mount.
    expect(link.position).toEqual([0, 0, 10.5]);
    expectWatertight(mount);
    expectWatertight(link);
    // The holes are on the NEMA 17 bolt square around the shaft.
    const profile = profileOf(accepted.parts[0].features[0] as SketchFeature);
    const centers = profile.entities.flatMap(entity => entity.kind === 'circle' && entity.radius === 1.7
      ? [profile.points.find(point => point.id === entity.center)!.uv] : []);
    expect(centers).toEqual([[-15.5, -15.5], [15.5, -15.5], [15.5, 15.5], [-15.5, 15.5]]);
  });

  it('proposes the motor and its screws as standard parts from the library', () => {
    const document = joint();
    const [mount, , , motor, screws] = proposalsOf(document);
    expect([motor.requires, screws.requires]).toEqual([[mount.id], [mount.id, motor.id]]);
    expect(screws.title).toBe('4 × M3 × 10 motor screws with washers');
    const accepted = acceptAll(document);
    const at = (prefix: string) => accepted.instances.filter(instance => instance.name.startsWith(prefix)).map(instance => instance.positionMm);
    // The motor sits under the mount; washers lie on it and screws seat on the washers.
    expect(at('NEMA 17')).toEqual([[0, 0, 0]]);
    expect(at('M3 plain washer').map(position => position[2])).toEqual(Array(4).fill(6));
    expect(at('M3 × 10').map(position => position[2])).toEqual(Array(4).fill(6.5));
    expect(accepted.parts.filter(part => part.source.kind === 'library')).toHaveLength(3);
    // Every piece of hardware is fastened to the mount, and the joint is the only freedom.
    const hardware = accepted.mates.filter(mate => mate.kind === 'fastened');
    expect(hardware.map(mate => mate.ends[0].instanceId)).toEqual(Array(9).fill(accepted.instances[0].id));
    expect(mobility(accepted)).toMatchObject({ dof: 1, loops: 0 });
  });

  it('leaves the screws out where the library motor has no known thread', () => {
    expect(proposalsOf(joint('NEMA 23 joint')).map(item => item.title).filter(title => title.includes('screw'))).toEqual([]);
  });

  it.each([
    ['mounting plate', () => plate()],
    ['NEMA 17 joint', () => joint()],
    ['NEMA 23 joint', () => joint('NEMA 23 joint')],
  ])('writes fully defined sketches the solver leaves where they are: %s', (_, build) => {
    for (const sketch of sketches(build())) {
      const analysis = solver.analyze(sketch);
      expect([sketch.name, analysis.state, analysis.dof, analysis.problem]).toEqual([sketch.name, 'full', 0, undefined]);
      for (const point of sketch.points) {
        const solved = analysis.sketch.points.find(item => item.id === point.id)!;
        expect(Math.hypot(solved.uv[0] - point.uv[0], solved.uv[1] - point.uv[1])).toBeLessThan(1e-5);
      }
    }
  });

  it.each([
    ['holes that do not fit', 'mounting plate 12 x 12 mm', 'mounting-plate' as const, 'do not fit'],
    ['a zero size', 'mounting plate 0 x 40 mm', 'mounting-plate' as const, 'more than zero'],
    ['a link too short for its holes', 'joint with a 4 mm link', 'motor-joint' as const, 'too short'],
  ])('refuses %s', (_, prompt, recipe, message) => {
    expect(() => proposeDocument(recipe, prompt, 'Refused')).toThrow(message);
  });
});

describe('the review queue', () => {
  it('changes nothing in the model until a proposal is accepted', () => {
    const document = joint();
    expect([document.parts, document.instances, document.mates]).toEqual([[], [], []]);
    expect(statuses(document)).toEqual(Array(5).fill('pending'));
    expect(documentSolids(plate())).toEqual([]);
    const file = saveDocument(document);
    expect(openDocument(JSON.parse(JSON.stringify(file)))).toEqual(file);
  });

  it('rejects without touching the model, and takes the decision back', () => {
    const document = plate();
    const rejected = rejectProposal(document, ids(document)[0]);
    expect(statuses(rejected)).toEqual(['rejected']);
    expect(model(rejected)).toEqual(model(document));
    expect(() => acceptProposal(rejected, ids(document)[0])).toThrow('already decided');
    expect(reopenProposal(rejected, ids(document)[0])).toEqual(document);
  });

  it('undoes an accepted proposal back to exactly the earlier document', () => {
    for (const document of [plate(), joint()]) {
      let next: CadDocument = acceptAll(document);
      for (const id of ids(document).reverse()) next = reopenProposal(next, id);
      expect(next).toEqual(document);
    }
  });

  it('holds a proposal until what it needs is accepted', () => {
    const document = joint();
    const [mount, link, mate] = ids(document);
    expect(() => acceptProposal(document, mate)).toThrow('Accept “Motor mount plate” first.');
    expect(blockedReason(document, proposalsOf(document)[1])).toBe('Accept “Motor mount plate” first.');
    expect(blockedReason(rejectProposal(document, mount), proposalsOf(document)[1])).toBe('Needs “Motor mount plate”, which you rejected.');
    const accepted = acceptProposal(acceptProposal(document, mount), link);
    expect(() => reopenProposal(accepted, mount)).toThrow('Undo “Output link” first.');
  });

  it('will not undo over a later change to what it added', () => {
    const document = plate();
    const accepted = acceptProposal(document, ids(document)[0]);
    const extrude = accepted.features[1];
    const changed = setExtrusionDepth(accepted, extrude.id, 9);
    expect(() => reopenProposal(changed, ids(document)[0])).toThrow('changed since');
    expect(blockedReason(changed, proposalsOf(changed)[0])).toContain('changed since');
  });

  it('will not add a proposal over a sketch or solid the user made', () => {
    let document = plate();
    let draft = newDraft(newSketch(document.datumPlanes[0].id));
    for (const uv of [[0, 0], [10, 10]] as [number, number][]) draft = addPoint(draft, uv, 'rectangle');
    document = finishSketch(document, draft.sketch);
    expect(() => acceptProposal(document, ids(document)[0])).toThrow('already has a sketch');
    const solid = extrudeSketch(document, draft.sketch.id, 4);
    expect(() => acceptProposal(solid, ids(document)[0])).toThrow('already has a solid');
  });

  it('still takes a proposal that adds no sketch after a cut has added one', () => {
    let document = plate();
    document = acceptProposal(document, ids(document)[0]);
    let draft = newDraft(newSketch(document.datumPlanes[0].id));
    for (const uv of [[20, 20], [30, 30]] as [number, number][]) draft = addPoint(draft, uv, 'rectangle');
    document = finishSketch(document, draft.sketch);
    const port = { ...document.ports[0], id: 'extra-port', name: 'Extra' };
    document = editDocument(document, next => {
      next.proposals = [...next.proposals, {
        id: 'extra', title: 'Extra port', status: 'pending', requires: [], rationale: [],
        source: proposalsOf(next)[0].source, changes: [{ collection: 'ports', before: null, after: port }],
      }];
    });
    expect(acceptProposal(document, 'extra').ports.map(item => item.name)).toContain('Extra');
  });

  it('rebuilds a proposal with edited values and marks them', () => {
    const document = plate('mounting plate 80 x 60 mm');
    const edited = editProposal(document, ids(document)[0], { 'plate.width': 100, 'plate.screw': 'M6', 'plate.height': 60 });
    expect(parameter(edited, 0, 'plate.width')).toMatchObject({ value: 100, basis: 'edited' });
    // An untouched value keeps its origin, and a default follows the value it depends on.
    expect(parameter(edited, 0, 'plate.height')).toMatchObject({ value: 60, basis: 'stated' });
    expect(parameter(edited, 0, 'plate.inset')).toMatchObject({ value: 12, basis: 'defaulted' });
    expect(proposalsOf(edited)[0].title).toBe('Mounting plate with M6 holes');
    const [solid] = documentSolids(acceptAll(edited));
    expect(volumeMm3(solid.feature)).toBeCloseTo((100 * 60 - 4 * Math.PI * 3.3 ** 2) * 5, 8);
    expect(() => editProposal(document, ids(document)[0], { 'plate.width': 5 })).toThrow('do not fit');
  });

  it('carries an edit through the undecided proposals that depend on it', () => {
    const document = joint();
    const [mount, link] = ids(document);
    const edited = editProposal(document, mount, { 'mount.motor': 'NEMA 23', 'mount.thickness': 10 });
    expect(parameter(edited, 1, 'link.bore')).toMatchObject({ value: 6.35, basis: 'defaulted' });
    const accepted = acceptAll(edited);
    expect(accepted.instances[1].positionMm).toEqual([0, 0, 17]);
    // With the mount in the model, editing the link leaves the mount alone.
    const after = editProposal(acceptProposal(edited, mount), link, { 'link.length': 60 });
    expect(after.instances[0]).toEqual(accepted.instances[0]);
    expect(featureSize(documentSolids(acceptAll({ ...after, proposals: after.proposals.slice(1).map(item => ({ ...item, requires: [] })) }))[1].feature)[0]).toBe(80);
  });

  it('previews only what could be accepted, without deciding anything', () => {
    const document = joint();
    const preview = previewDocument(document);
    // Two made parts, the motor, and four screws on four washers.
    expect(documentSolids(preview)).toHaveLength(11);
    expect(statuses(document)).toEqual(Array(5).fill('pending'));
    const rejected = rejectProposal(document, ids(document)[0]);
    expect(pendingProposals(rejected)).toHaveLength(4);
    expect(documentSolids(previewDocument(rejected))).toEqual([]);
  });
});
