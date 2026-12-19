/* The whole assembly as one STEP file: each part's exact geometry, named, standing where it stands.
 * It is the second kind of export beside a part's mesh, and says what it leaves out. */

import { wornStep } from '../measure/worn';
import { fileStem } from '../print/printFile';
import type { AssemblyDocument } from './documents';
import { fitComponents, type FitKernel } from './fit';

export interface AssemblyFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  /** How many components are in it. */
  parts: number;
  /** Components that could not be built, so are not in it. */
  left: { name: string; message: string }[];
}

/** A file of a `worn` design carries the clinician note. */
export async function assemblyStepFile(kernel: FitKernel, assembly: AssemblyDocument, worn: boolean): Promise<AssemblyFile> {
  if (!assembly.instances.length) throw Error('There are no components to export. Insert a part first.');
  const answer = await kernel.evaluateAssembly(fitComponents(assembly), { step: { name: assembly.name } });
  const names = new Map(assembly.instances.map(instance => [instance.id, instance.name]));
  const left = answer.failed.map(item => ({ name: names.get(item.id) ?? item.id, message: item.message }));
  if (answer.step === undefined) throw Error(`None of the components could be built. ${left[0]?.message ?? ''}`.trim());
  return { name: `${fileStem(assembly.name)}.step`, bytes: new TextEncoder().encode(worn ? wornStep(answer.step) : answer.step) as Uint8Array<ArrayBuffer>, parts: answer.built.length, left };
}
