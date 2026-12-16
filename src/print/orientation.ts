/* Which way up to print. Each way is judged by the same rules the part is checked
 * against: does it fit the printer, how much hangs over past what the process holds,
 * how much of it rests on the bed, and how tall it stands, which sets its layers. */

import { isPrintSetup, type PartDocument } from '../precision/documents';
import type { CheckedSolid } from '../precision/findings';
import type { Vec3 } from '../precision/model';
import { bedContactMm2, buildFit, overhangs } from '../precision/printChecks';
import { estimatePrint, sameDirection, setSetup, type PrintEstimate } from '../precision/printing';
import { machineFor } from '../precision/processRules';

export interface Orientation {
  name: string;
  direction: Vec3;
  current: boolean;
  fits: boolean;
  /** On the bed, and above it. */
  sizeMm: Vec3;
  /** Area needing support, and the space under it down to the bed. Zero where none is needed. */
  supportMm2: number;
  supportMm3: number;
  bedMm2: number;
  layers: number;
  estimate: PrintEstimate | null;
}

/** Support under this area is nothing to plan for, as the overhang rule reads it. */
const NEGLIGIBLE_MM2 = 0.5;

/** Fits first, then least support, then the widest footing, then the fewest layers. */
function better(a: Orientation, b: Orientation): number {
  const coarse = (value: number) => Math.round(value / 10);
  return Number(b.fits) - Number(a.fits)
    || Number(a.supportMm2 > NEGLIGIBLE_MM2) - Number(b.supportMm2 > NEGLIGIBLE_MM2)
    || coarse(a.supportMm3) - coarse(b.supportMm3)
    || coarse(a.bedMm2) * -1 + coarse(b.bedMm2)
    || a.layers - b.layers;
}

/** Every way up offered for a part, best first. Equal ways keep the order given, after
 * the current one. */
export function orientationsFor(part: PartDocument, solid: CheckedSolid, ways: { name: string; unit: Vec3 }[]): Orientation[] {
  const setup = part.manufacturing;
  if (!isPrintSetup(setup)) return [];
  const { limits } = machineFor(setup);
  const volume = limits.buildVolumeMm?.value ?? [1e9, 1e9, 1e9] as const;
  const lean = limits.maxOverhangDeg?.value ?? null;
  return ways.map(({ name, unit }): Orientation => {
    const turned = setSetup(part, { ...setup, buildDirection: unit });
    const { sizeMm, fits } = buildFit(solid.mesh, unit, volume);
    const hanging = lean === null ? null : overhangs(solid.mesh, unit, lean);
    return {
      name, direction: unit, fits, sizeMm, current: sameDirection(unit, setup.buildDirection),
      supportMm2: hanging?.areaMm2 ?? 0, supportMm3: hanging?.columnMm3 ?? 0,
      bedMm2: bedContactMm2(solid.mesh, unit),
      layers: Math.max(1, Math.ceil(sizeMm[2] / setup.layerHeightMm - 1e-6)),
      estimate: estimatePrint(turned, solid),
    };
  }).sort((a, b) => better(a, b) || Number(b.current) - Number(a.current));
}

/** What to say about the way the part stands now, against the others. */
export function orientationAdvice(options: Orientation[]): string {
  const best = options[0], current = options.find(item => item.current);
  if (!best?.fits) return 'It does not fit the printer any of these ways up. Split it, or choose a larger printer.';
  if (current && better(current, best) === 0) return `${current.name} is as good as any way up checked.`;
  const gain = !current ? 'It is set at an angle not compared here.'
    : !current.fits ? 'This way up does not fit the printer.'
      : current.supportMm2 > NEGLIGIBLE_MM2 && best.supportMm2 <= NEGLIGIBLE_MM2 ? 'This way up needs support.'
        : current.supportMm3 > best.supportMm3 + 5 ? 'This way up needs more support.'
          : current.bedMm2 < best.bedMm2 - 5 ? 'This way up rests on less of the bed.'
            : 'This way up takes more layers.';
  return `${gain} Try ${best.name}.`;
}
