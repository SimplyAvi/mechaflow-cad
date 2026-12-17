/* How much material an FDM part is made of: a solid shell on every surface and infill inside.
 * One formula for the print estimate (time and cost) and for the part's printed weight, so
 * both say the same about the same part. The shell is the generic profile's, from
 * data/print-processes.seed.json. */

import data from '../../data/print-processes.seed.json';

/** The thickness of the solid skin the slicer lays on every surface, in millimetres. */
export const FDM_SHELL_MM: number = data.processes.fdm.shellMm;

/** Material laid for one copy, without support: the shell, and the infill share of what is inside. */
export function filamentMm3(volumeMm3: number, areaMm2: number, infillPercent: number): number {
  const shell = Math.min(volumeMm3, areaMm2 * FDM_SHELL_MM);
  return shell + (volumeMm3 - shell) * infillPercent / 100;
}
