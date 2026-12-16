/* Whether a part fits the printers the user has access to. A printer is one of the user's
 * own machine profiles for a printing process; the built-in profiles are not assumed to be
 * anyone's. Nothing here is stored: it is worked out from the part's solid, its print setup
 * and the profiles. Lengths are millimetres. */

import { isPrintSetup, type MachineProfile, type PartDocument, type PrintProcess } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { buildFit, type Mesh } from '../precision/printChecks';
import { axisDirections, printProcesses, sameDirection } from '../precision/printing';
import { defaultProfile, machineFor } from '../precision/processRules';
import type { AuthoringUnit } from '../types';

export const isPrinter = (profile: MachineProfile): boolean => profile.process in printProcesses;

/** One side of the part that is longer than the printer has room for. */
export interface Excess { axis: 'X' | 'Y' | 'Z'; sizeMm: number; limitMm: number }

export interface SizeCheck {
  /** As set; only if turned on the bed or stood another way up; or in no way checked. */
  status: 'fits' | 'rotated' | 'no';
  /** The print setup has to stand it another way up. A turn on the bed alone needs no change. */
  restand: boolean;
  /** The turn that makes it fit, when it fits only rotated. */
  how: string;
  /** Along the bed's X and Y, and up: in the placement that fits, or as set when none does. */
  sizeMm: Vec3;
  volumeMm: Vec3;
  /** Empty unless the status is `no`. */
  excess: Excess[];
  /** The fewest pieces, cut square to the part's sides, that would each be within the volume. */
  pieces: number;
}

const UNBOUNDED: Vec3 = [1e9, 1e9, 1e9];
const EPSILON = 1e-6;
const turnText = (degrees: number) => `turned ${Number(degrees.toFixed(0))}° on the bed`;
const ratio = (size: Vec3, volume: Vec3) => Math.max(size[0] / volume[0], size[1] / volume[1], size[2] / volume[2]);

/** Every way up checked: as set, then along each axis of the part. */
const waysUp = (up: Vec3) => [up, ...axisDirections.map(axis => axis.unit).filter(unit => !sameDirection(unit, up))];
const upName = (up: Vec3) => axisDirections.find(axis => sameDirection(axis.unit, up))?.name ?? 'as set';

/** Tilting a part across a corner of the volume is not tried. */
export function sizeCheck(mesh: Mesh, up: Vec3, volumeMm: Vec3): SizeCheck {
  // As modeled, or with the bed's X and Y swapped: what the part's own sides measure.
  const square = waysUp(up).map(way => {
    const [width, depth, height] = buildFit(mesh, way, UNBOUNDED).sizeMm;
    const straight: Vec3 = [width, depth, height], swapped: Vec3 = [depth, width, height];
    return ratio(swapped, volumeMm) < ratio(straight, volumeMm) - EPSILON ? swapped : straight;
  });
  const pieces = Math.min(...square.map(size => size.reduce((total, side, i) => total * Math.max(1, Math.ceil(side / volumeMm[i] - EPSILON)), 1)));
  const result = { volumeMm, pieces, excess: [] as Excess[], how: '', restand: false };

  const asSet = buildFit(mesh, up, volumeMm);
  if (asSet.fits) {
    return asSet.turnedDeg
      ? { ...result, status: 'rotated', how: turnText(asSet.turnedDeg), sizeMm: asSet.sizeMm }
      : { ...result, status: 'fits', sizeMm: asSet.sizeMm };
  }
  for (const way of waysUp(up).slice(1)) {
    const turned = buildFit(mesh, way, volumeMm);
    if (turned.fits) {
      return {
        ...result, status: 'rotated', restand: true, sizeMm: turned.sizeMm,
        how: `stood ${upName(way)} up${turned.turnedDeg ? ` and ${turnText(turned.turnedDeg)}` : ''}`,
      };
    }
  }
  // Nothing fits, so the sides are named as the part is set, which is what the user sees.
  const [set] = square;
  return {
    ...result, status: 'no', sizeMm: set,
    excess: (['X', 'Y', 'Z'] as const).flatMap((axis, i) => set[i] > volumeMm[i] + EPSILON ? [{ axis, sizeMm: set[i], limitMm: volumeMm[i] }] : []),
  };
}

export interface PrinterFit {
  printer: MachineProfile;
  /** Null when its build volume is not stated. */
  check: SizeCheck | null;
}

const RANK = { fits: 0, rotated: 1, no: 2 };
const order = ({ check }: PrinterFit): number => !check ? 4 : RANK[check.status] + (check.restand ? 0.5 : 0);
/** By how much the worst side is too long. */
const over = ({ check }: PrinterFit): number => check?.status === 'no' ? ratio(check.sizeMm, check.volumeMm) : 0;

/** The part against each printer, those that take it most readily first. */
export function checkPrinters(mesh: Mesh, up: Vec3, printers: readonly MachineProfile[]): PrinterFit[] {
  return printers.filter(isPrinter).map(printer => {
    const volume = printer.limits.buildVolumeMm?.value;
    return { printer, check: volume ? sizeCheck(mesh, up, volume) : null };
  }).sort((a, b) => order(a) - order(b) || over(a) - over(b));
}

export interface PartSize {
  /** The profile the part is checked against. */
  printer: MachineProfile;
  /** Null when that profile states no build volume. */
  check: SizeCheck | null;
  /** `chosen` under print setup, the best of `yours`, or the `generic` one assumed. */
  source: 'chosen' | 'yours' | 'generic';
  /** Every printer of the user's own. */
  printers: PrinterFit[];
}

/** Which printer a part is checked against, and how it sits on it. A part with no printer
 * chosen is held against whichever of the user's printers of its process takes it best,
 * with the generic limits for whatever that printer does not state. */
export function partSize(part: PartDocument, mesh: Mesh, own: readonly MachineProfile[]): PartSize | null {
  const setup = part.manufacturing;
  if (!isPrintSetup(setup)) return null;
  const printers = checkPrinters(mesh, setup.buildDirection, own);
  const best = setup.machine ? undefined : printers.find(item => item.check && item.printer.process === setup.process);
  const generic = defaultProfile(setup.process);
  const printer = best ? {
    ...best.printer,
    materials: best.printer.materials.length ? best.printer.materials : generic.materials,
    limits: { ...generic.limits, ...best.printer.limits },
  } : machineFor(setup);
  const volume = printer.limits.buildVolumeMm?.value;
  return {
    printer, printers,
    check: best?.check ?? (volume ? sizeCheck(mesh, setup.buildDirection, volume) : null),
    source: best ? 'yours' : setup.machine && setup.machine.id !== generic.id ? 'chosen' : 'generic',
  };
}

/** The part as it is checked: unchanged, or carrying the printer picked for it. For
 * reading only, never to be saved. */
export function onPrinter(part: PartDocument, size: PartSize | null): PartDocument {
  if (size?.source !== 'yours' || !isPrintSetup(part.manufacturing)) return part;
  return { ...part, manufacturing: { ...part.manufacturing, machine: size.printer } };
}

/* Wording, shared by the findings, the panel and the report */

const UNIT_MM: Record<AuthoringUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };
const rounded = (value: number) => value < 100 ? Number(value.toPrecision(3)) : Math.round(value);
export const mmText = (mm: number): string => `${rounded(mm)} mm`;
export const boxText = (size: readonly number[]): string => `${size.map(rounded).join(' × ')} mm`;
/** Millimetres, with the part's own unit after it when it is another one. */
export const sizeInText = (size: readonly number[], units: AuthoringUnit): string => units === 'mm' ? boxText(size)
  : `${boxText(size)} (${size.map(value => Number((value / UNIT_MM[units]).toPrecision(3))).join(' × ')} ${units})`;

export const excessText = ({ axis, sizeMm, limitMm }: Excess): string =>
  `${axis}${axis === 'Z' ? ' (height)' : ''} is ${mmText(sizeMm)}, ${mmText(sizeMm - limitMm)} over the ${mmText(limitMm)} available`;

export const statusText = (check: SizeCheck | null): string => !check ? 'Build volume not stated'
  : check.status === 'fits' ? 'Fits' : check.status === 'rotated' ? 'Fits only rotated' : 'Does not fit';

export const processName = (process: PrintProcess): string => printProcesses[process].shortName;
