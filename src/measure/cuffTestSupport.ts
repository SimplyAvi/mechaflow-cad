/* The measured arm and the makers the cuff's test files share. */
import { OcctKernel } from 'occt-wasm';
import { expect } from 'vitest';
import { evaluatePart } from '../kernel/evaluate';
import type { KernelPart, MeshTolerance } from '../kernel/types';
import { newAssembly, newPart, resolvePart, type AssemblyDocument, type BodyReading, type MeasuredReference, type PartDocument, type Proposal } from '../precision/documents';
import { acceptProposals } from '../precision/proposals';
import { armShape, AROUND_STEPS, ovalPoint } from './armShape';
import { CUFF_DEFAULTS, cuffLayout, cuffPart, cuffSettingsOf, placedCuff, proposeCuff, type CuffRole, type CuffSettings } from './cuff';
import { newReference, withReference } from './reference';

let kernel: OcctKernel;
export async function startKernel(): Promise<void> { kernel = await OcctKernel.init(); }

export const reading = (id: string, distanceMm: number, circumferenceMm: number, widthMm: number): BodyReading => ({ id, distanceMm, circumferenceMm, widthMm, method: 'calipers' });
/** An adult forearm, the one the scout report built a cuff from. */
export const measured: MeasuredReference = {
  ...newReference('2026-12-19'), id: 'arm', arm: 'right',
  readings: [reading('a', 15, 176, 62), reading('b', 60, 200, 67), reading('c', 105, 232, 74), reading('d', 150, 262, 82), reading('e', 195, 285, 90)],
};
export const arm = () => withReference(newAssembly('Arm'), measured);
export const piece = (role: CuffRole, settings: Partial<CuffSettings> = {}, reference = measured): PartDocument => {
  const values = { ...CUFF_DEFAULTS, ...settings };
  return cuffPart(newPart(), reference.id, role, values, cuffLayout(reference, values));
};
export const built = (part: PartDocument) => {
  const { solid, failure } = evaluatePart(kernel, structuredClone(part));
  expect(failure).toBeNull();
  return solid!;
};
/** A print file's mesh, built from the features up as the worker builds it. */
export const meshSolid = async (part: KernelPart, tolerance: MeshTolerance) => evaluatePart(kernel, structuredClone(part), { tolerance });
export const proposals = (assembly: AssemblyDocument) => assembly.proposals as Proposal[];
export const accept = (assembly: AssemblyDocument) => acceptProposals(assembly, proposals(assembly).filter(item => item.status === 'pending').map(item => item.id));
export const accepted = () => accept(proposeCuff(arm()));
export const parts = (assembly: AssemblyDocument) => assembly.instances.map(instance => resolvePart(assembly, instance.reference));
export const change = (values: Partial<BodyReading>, id = 'c'): MeasuredReference => ({ ...measured, readings: measured.readings.map(item => item.id === id ? { ...item, ...values } : item) });
export const settingsOf = (assembly: AssemblyDocument) => cuffSettingsOf(assembly, placedCuff(assembly, 'arm', []));

/** How far each point of a mesh is from the measured skin of its own section, outside positive. */
export function standOff(positions: ArrayLike<number>, liftMm: number): number[] {
  const shape = armShape(measured.readings)!;
  const outlines = new Map<number, [number, number][]>();
  const outline = (x: number) => {
    const key = Math.round(x * 10) / 10;
    let points = outlines.get(key);
    if (!points) {
      const oval = shape.sectionAt(Math.min(shape.toMm, Math.max(shape.fromMm, key)))!;
      points = Array.from({ length: AROUND_STEPS * 10 }, (_, k) => ovalPoint(oval, k * Math.PI / (AROUND_STEPS * 5)));
      outlines.set(key, points);
    }
    return points;
  };
  const found: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, u = positions[i + 1]!, v = positions[i + 2]! - liftMm, points = outline(x);
    let nearest = Infinity, inside = false;
    for (let k = 0; k < points.length; k++) {
      const [a, b] = [points[k]!, points[(k + 1) % points.length]!];
      nearest = Math.min(nearest, Math.hypot(a[0] - u, a[1] - v));
      if ((a[1] > v) !== (b[1] > v) && u < a[0] + (v - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) inside = !inside;
    }
    found.push(inside ? -nearest : nearest);
  }
  return found;
}

/** The lines where a solid's mesh crosses a distance along the arm, across and up from its middle line. */
export function slice(solid: { positions: ArrayLike<number>; indices: ArrayLike<number> }, atMm: number, liftMm: number): [[number, number], [number, number]][] {
  return Array.from({ length: solid.indices.length / 3 }, (_, i) => {
    const corners = [0, 1, 2].map(k => [0, 1, 2].map(axis => solid.positions[solid.indices[i * 3 + k]! * 3 + axis]!));
    return corners.flatMap((a, k) => {
      const b = corners[(k + 1) % 3]!;
      if ((a[0]! < atMm) === (b[0]! < atMm)) return [];
      const t = (atMm - a[0]!) / (b[0]! - a[0]!);
      return [[a[1]! + t * (b[1]! - a[1]!), a[2]! + t * (b[2]! - a[2]!) - liftMm] as [number, number]];
    });
  }).filter((cross): cross is [[number, number], [number, number]] => cross.length === 2);
}
