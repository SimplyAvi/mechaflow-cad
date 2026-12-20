/* The measured arm and the makers the cuff's test files share. */
import { OcctKernel } from 'occt-wasm';
import { expect } from 'vitest';
import { evaluatePart } from '../kernel/evaluate';
import type { KernelPart, MeshTolerance } from '../kernel/types';
import { newAssembly, newPart, resolvePart, type AssemblyDocument, type BodyReading, type MeasuredReference, type PartDocument, type Proposal } from '../precision/documents';
import { acceptProposals } from '../precision/proposals';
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
