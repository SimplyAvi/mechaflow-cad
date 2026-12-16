/* What the workspace asks the solver to do with a study, on real kernel faces. */
import { describe, expect, it } from 'vitest';
import { faceKey } from '../kernel/references';
import { kernelPart } from '../kernel/types';
import {
  newAssembly, newPart, type CadDocument, type FaceReference, type PartDocument, type StudyFixture, type StudyLoad,
} from '../precision/documents';
import { addMate } from '../precision/mates';
import { extrudeSketch } from '../precision/partAuthoring';
import { setPrintProcess, setPrintSetup } from '../precision/printing';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { createStudy, putFixture, putLoad, studyFor, type KnownFaces } from '../precision/studies';
import { faceLabels } from '../precision/topologyLabels';
import { insertComponent } from '../precision/useAssembly';
import { inProcessKernel } from '../test/inProcessKernel';
import { prepareStudy, type SolveSpec, type StudyFaces } from './spec';

/** A 100 × 20 × 10 mm aluminum bar. */
function bar(name: string): PartDocument {
  let part = newPart(name);
  let draft = newDraft(newSketch(part.datumPlanes[0].id));
  for (const uv of [[0, 0], [100, 0], [100, 20], [0, 20]] as [number, number][]) draft = addPoint(draft, uv, 'line');
  const { sketch } = closeLoop(draft);
  part = extrudeSketch(finishSketch(part, sketch), sketch.id, 10);
  return { ...part, material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } };
}

const kernel = inProcessKernel();
async function facesOf(part: PartDocument) {
  const { solid } = await kernel.evaluate(kernelPart(part));
  const faces = faceLabels(solid!, part);
  const known: KnownFaces = { keys: new Set(faces.map(face => face.key)) };
  const study: StudyFaces = { faces, known, solid };
  const face = (label: string): FaceReference => faces.find(item => item.label === label)!.item.ref;
  return { study, face };
}

const held = (target: StudyFixture['target']): StudyFixture =>
  ({ id: 'fix', name: 'Held', target, provenance: 'user-stated', reason: 'Set by you.' });
const push = (face: FaceReference, forceN: [number, number, number] = [0, 0, -12]): StudyLoad =>
  ({ id: 'push', name: 'Push', kind: 'force', target: { kind: 'face', face }, forceN, provenance: 'user-stated', reason: 'Set by you.' });

function prepare(document: CadDocument, instanceId: string | null, faces: StudyFaces) {
  return prepareStudy(document, studyFor(document, instanceId)!, faces);
}
const spec = (prepared: ReturnType<typeof prepare>): SolveSpec => {
  if (!prepared || !('spec' in prepared)) throw Error(`Not solvable: ${JSON.stringify(prepared)}`);
  return prepared.spec;
};

describe('solve specification', () => {
  it('is nothing until the study is defined, then names the faces, loads and material', async () => {
    const part = bar('Bar');
    const { study, face } = await facesOf(part);
    let document: CadDocument = createStudy(part, null).document;
    const { id } = studyFor(document, null)!;
    document = putFixture(document, id, held({ kind: 'face', face: face('Left face') }));
    expect(prepare(document, null, study)).toBeNull();

    document = putLoad(document, id, push(face('Right face')));
    const made = spec(prepare(document, null, study));
    expect(made.materialId).toBe('mat-aluminum-6061-t6');
    expect(made.fixtures).toMatchObject([{ face_key: faceKey(face('Left face')), face_label: 'Left face' }]);
    expect(made.loads).toMatchObject([{ kind: 'force', vector: [0, 0, -12], face_label: 'Right face', provenance: 'user-stated' }]);
    expect(made.faceKeys).toEqual([faceKey(face('Left face')), faceKey(face('Right face'))]);
    expect(made.notes).toEqual([]);

    // Anything that changes the answer changes the fingerprint, so the old result is out of date.
    const harder = putLoad(document, id, push(face('Right face'), [0, 0, -24]));
    expect(spec(prepare(harder, null, study)).fingerprint).not.toBe(made.fingerprint);
  });

  it('sends a printed part’s layers with the request, and notices when they change', async () => {
    const plain: PartDocument = { ...bar('Bar'), material: { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' } };
    const made = async (part: PartDocument) => {
      const { study, face } = await facesOf(part);
      let document: CadDocument = createStudy(part, null).document;
      const { id } = studyFor(document, null)!;
      document = putLoad(putFixture(document, id, held({ kind: 'face', face: face('Left face') })), id, push(face('Right face')));
      return spec(prepare(document, null, study));
    };
    const flat = setPrintProcess(plain, 'fdm');
    const upright = setPrintSetup(flat, { ...flat.manufacturing!, buildDirection: [1, 0, 0] });

    expect((await made(plain)).printing).toBeNull();
    expect((await made(flat)).printing).toEqual({ process: 'fdm', build_direction: [0, 0, 1], infill_percent: 20 });
    expect((await made(upright)).printing!.build_direction).toEqual([1, 0, 0]);
    expect(new Set([await made(plain), await made(flat), await made(upright)].map(item => item.fingerprint)).size).toBe(3);
  });

  it('turns load directions into a rotated component’s own axes, and says so', async () => {
    const part = bar('Link');
    const { study, face } = await facesOf(part);
    const inserted = insertComponent(newAssembly(), part);
    // A quarter turn about Z: the assembly's +X is the part's -Y.
    const turned = { ...inserted.assembly, instances: inserted.assembly.instances.map(item => ({ ...item, rotationRad: [0, 0, Math.PI / 2] as [number, number, number] })) };
    let document: CadDocument = createStudy(turned, inserted.instanceId).document;
    const { id } = studyFor(document, inserted.instanceId)!;
    document = putFixture(document, id, held({ kind: 'face', face: face('Left face') }));
    document = putLoad(document, id, push(face('Right face'), [5, 0, 0]));
    const made = spec(prepare(document, inserted.instanceId, study));
    expect(made.loads[0].vector).toEqual([0, -5, 0]);
    expect(made.notes).toEqual([expect.stringContaining('turned in the assembly')]);
  });

  it('holds the flat face a mate sits on, and refuses a mate that sits on no single face', async () => {
    const part = bar('Arm');
    const { study, face } = await facesOf(part);
    const base = insertComponent(newAssembly(), bar('Base'));
    const arm = insertComponent(base.assembly, part);
    const mated = (anchorId: string, loaded = 'Right face') => {
      const { assembly, mateId } = addMate(arm.assembly, {
        kind: 'revolute', axis: 'Y', motion: 'driven', limits: null,
        base: { instanceId: base.instanceId, anchorId: '+X' }, moving: { instanceId: arm.instanceId, anchorId },
      });
      let document: CadDocument = createStudy(assembly, arm.instanceId).document;
      const { id } = studyFor(document, arm.instanceId)!;
      document = putFixture(document, id, held({ kind: 'mate', mateId }));
      document = putLoad(document, id, push(face(loaded)));
      return prepare(document, arm.instanceId, study);
    };

    const made = spec(mated('-X'));
    expect(made.fixtures).toMatchObject([{ face_key: faceKey(face('Left face')) }]);
    expect(made.notes).toEqual([expect.stringMatching(/sits on the left face, so the whole face is held still, as if the joint were rigid/)]);

    // A load on the face the mate turns out to hold would do nothing.
    expect(mated('-X', 'Left face')).toEqual({ blocker: 'Push acts on a held face, so it would do nothing. Move or remove it.' });
    // The middle of the part is inside it, on no face.
    expect(mated('center')).toEqual({ blocker: expect.stringContaining('does not sit on one flat face of Arm') });
  });
});
