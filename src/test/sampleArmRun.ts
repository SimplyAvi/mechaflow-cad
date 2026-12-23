/* One sample arm put through photo measuring as the app does it: its three rendered photos, the
 * printed squares read by OpenCV, the camera solved, the dots placed, the edges guessed and the
 * agreed ovals filled into a blank table. Nobody corrects a mark: a line the app is unsure of stays
 * blank. Then the forearm cuff is proposed on those numbers, accepted, built by the real kernel,
 * checked, and held against the true arm. */
import { createRequire } from 'node:module';
import { OcctKernel } from 'occt-wasm';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { runChecks } from '../checks/run';
import type { CheckState } from '../checks/types';
import { evaluatePart } from '../kernel/evaluate';
import { sharedView } from '../library/view';
import { armShape } from '../measure/armShape';
import { cuffLayout, cuffRecord, proposeCuff, type CuffLayout, type CuffRole, type CuffSettings } from '../measure/cuff';
import { applyPhotos, photoLines } from '../measure/photoValues';
import { withReference } from '../measure/reference';
import { agreedFits, filledValues, fitMarked, guessAll, photoProblems, placeArm } from '../measure/photo/reading';
import { advise, shrink, type Move, type Shot } from '../measure/photo/guide';
import { stanceOf } from '../measure/photo/viewpoint';
import { findMarkers, poseOf, ready, solveCameras, type OpenCv } from '../measure/photo/vision';
import { sizeAt } from '../measure/photo/scene';
import { AIMING, SAMPLE_BAR_MM, sampleDots, sampleObject, samplePhoto, trueSize, type SampleArm } from '../measure/sample/arms';
import { sampleReference } from '../measure/sample/reference';
import { newAssembly, resolvePart, type AssemblyDocument, type MeasuredReference, type Proposal } from '../precision/documents';
import { findingsFor } from '../precision/findings';
import { acceptProposals } from '../precision/proposals';
import type { PartCheck } from '../precision/useChecks';
import { METRIC } from '../units/units';

let opencv: Promise<{ cv: OpenCv }> | null = null;
export const loadOpenCv = (): Promise<{ cv: OpenCv }> => opencv ??= ready(createRequire(import.meta.url)('@techstark/opencv-js'));

export interface LineResult {
  distanceMm: number;
  trueAroundMm: number; trueWidthMm: number;
  /** Null where the line was not filled. */
  aroundMm: number | null; widthMm: number | null;
}

export interface MeasuredArm {
  reference: MeasuredReference;
  /** Anything that would have asked for a photo again. */
  problems: string[];
  /** What the live guidance says of each photo in turn. */
  guidance: Move[];
  moved: boolean;
  lines: LineResult[];
  /** The furthest the drawn arm is from the true one, between its first and last reading. */
  drawn: { aroundOffMm: number; widthOffMm: number } | null;
}

export async function measureSampleArm(arm: SampleArm): Promise<MeasuredArm> {
  const { cv } = await loadOpenCv();
  const photos = [0, 1, 2].map(index => {
    const photo = samplePhoto(arm, index);
    return { photo, markers: findMarkers(cv, photo) };
  });
  const views = photos.map(({ photo, markers }) => ({ width: photo.width, height: photo.height, markers }));
  const { cameras, errorPx } = solveCameras(cv, views, SAMPLE_BAR_MM);
  const aimed = photos.map(({ photo }) => {
    const view = { ...AIMING, markers: findMarkers(cv, shrink(photo, AIMING.width, AIMING.height)) };
    return { ...view, camera: poseOf(cv, view, SAMPLE_BAR_MM) };
  });
  const guidance = aimed.map((view, i) => advise(i as Shot, view, i === 2 && aimed[1]!.camera ? stanceOf(aimed[1]!.camera).side : 0).move);
  const marked = [0, 1, 2].map(index => sampleDots(arm, index));
  const { dots, angles } = placeArm(cameras, marked);
  if ('problem' in dots) throw Error(`${arm.id}: ${dots.problem}`);

  const reference = sampleReference(arm, '2026-12-19');
  const lines = photoLines(reference);
  const guesses = guessAll(photos, cameras, dots, marked, lines, 1);
  const fits = fitMarked(cameras, dots, lines, (photo, line, side) => guesses[photo]![line]?.[side] ?? null);
  applyPhotos(reference, filledValues(dots, fits));

  const agreed = agreedFits(fits);
  const shape = armShape(reference.readings);
  let drawn: MeasuredArm['drawn'] = null;
  if (shape && shape.readings.length > 1) {
    drawn = { aroundOffMm: 0, widthOffMm: 0 };
    for (let at = shape.fromMm; at <= shape.toMm; at += 5) {
      const oval = shape.sectionAt(at)!, truth = trueSize(arm, at);
      const around = oval.arcs.reduce((sum, arc) => sum + arc.radius * (arc.to - arc.from), 0);
      drawn.aroundOffMm = Math.max(drawn.aroundOffMm, Math.abs(around - truth.circumferenceMm));
      drawn.widthOffMm = Math.max(drawn.widthOffMm, Math.abs(2 * oval.halfWidth - truth.widthMm));
    }
  }
  return {
    reference,
    problems: [...photoProblems(cameras, errorPx, views), ...angles].filter(Boolean),
    guidance,
    moved: dots.moved,
    lines: lines.map(({ distanceMm }) => {
      const truth = trueSize(arm, distanceMm), fit = agreed.find(item => item.distanceMm === distanceMm);
      return {
        distanceMm, trueAroundMm: truth.circumferenceMm, trueWidthMm: truth.widthMm,
        aroundMm: fit?.circumferenceMm ?? null, widthMm: fit?.widthMm ?? null,
      };
    }),
    drawn,
  };
}

let occt: Promise<OcctKernel> | null = null;
export const loadKernel = (): Promise<OcctKernel> => occt ??= OcctKernel.init();

export interface ProposedCuff { assembly: AssemblyDocument; settings: CuffSettings; layout: CuffLayout }

/** The app's cuff for a measured reference, proposed and accepted. Throws what the app would say. */
export function proposeSampleCuff(arm: SampleArm, reference: MeasuredReference, stated: Partial<Pick<CuffSettings, 'openOn'>> = {}): ProposedCuff {
  const proposed = proposeCuff(withReference(newAssembly(arm.id), structuredClone(reference)), stated);
  const assembly = acceptProposals(proposed, (proposed.proposals as Proposal[]).map(item => item.id));
  const { settings } = cuffRecord(resolvePart(assembly, assembly.instances[0]!.reference))!;
  return { assembly, settings, layout: cuffLayout(reference, settings) };
}

export interface BuiltCuff {
  pieces: { role: CuffRole; /** The nearest any point of the built solid comes to the true arm, outside positive. */ clearanceMm: number }[];
  checks: { id: string; title: string; state: CheckState; why: string }[];
}

/** The solids of an accepted cuff from the real kernel, held against the true arm, and the Checks panel's rows. */
export async function buildSampleCuff(arm: SampleArm, { assembly }: ProposedCuff): Promise<BuiltCuff> {
  const kernel = await loadKernel();
  const parts = assembly.instances.map(instance => ({ part: resolvePart(assembly, instance.reference), instanceId: instance.id }));
  const partChecks = new Map<string, PartCheck>();
  const pieces = parts.map(({ part }) => {
    const { solid, failure } = evaluatePart(kernel, structuredClone(part));
    if (failure || !solid) throw Error(`${part.name} could not be built: ${failure?.message ?? 'no solid'}`);
    const checked = { mesh: solid, faces: solid.faces };
    partChecks.set(part.versionId, { state: 'checked', solid: checked, findings: findingsFor(part, checked), part, size: null });
    const { role, liftMm } = cuffRecord(part)!;
    return { role, clearanceMm: clearance(arm, solid.positions, liftMm) };
  });
  const report = runChecks({
    document: assembly, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
    stated: statedNeeds(assembly, null), facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }),
    solvedRun: () => undefined, parts, partChecks, unchosen: 0,
  });
  return { pieces, checks: report.checks.map(({ id, title, state, why }) => ({ id, title, state, why })) };
}

/** Points round each true section, for measuring how far off it a mesh is. */
const AROUND = 360;

/** How near a cuff's mesh comes to the true arm, point by point against the true section at that
 * distance from the wrist: below zero it is inside the arm. */
function clearance(arm: SampleArm, positions: ArrayLike<number>, liftMm: number): number {
  const object = sampleObject(arm);
  const round = Array.from({ length: AROUND }, (_, k) => [Math.cos(2 * Math.PI * k / AROUND), Math.sin(2 * Math.PI * k / AROUND)] as const);
  let nearest = Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const { halfWidth: a, halfDepth: b } = sizeAt(object, positions[i]!);
    const u = positions[i + 1]!, v = positions[i + 2]! - liftMm;
    const inside = (u / a) ** 2 + (v / b) ** 2 < 1;
    let off = Infinity;
    for (const [cos, sin] of round) off = Math.min(off, (a * cos - u) ** 2 + (b * sin - v) ** 2);
    off = Math.sqrt(off);
    nearest = Math.min(nearest, inside ? -off : off);
  }
  return nearest;
}
