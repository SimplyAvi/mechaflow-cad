import type { AssemblyDocument } from '../precision/documents';

/** Why the car lab cannot open on this design, or nothing if it can. */
export const carLabProblem = (assembly: AssemblyDocument | null): string | undefined =>
  assembly?.brief?.templateId === 'car-combustion' ? undefined : 'The car lab holds the MF-1, a gasoline car. Start a combustion car with New design.';
