/* The process chosen on a custom part and, for 3D printing, what that means for its
 * strength in each direction and roughly how long it takes and costs. Only the choice is
 * stored. Everything else is worked out here from the document and rests on the generic
 * assumptions in data/print-processes.seed.json. What the part must satisfy to be made is
 * in findings.ts. */

import data from '../../data/print-processes.seed.json';
import { editDocument } from './documentFile';
import {
  isMoldSetup, isPrintSetup, type MachineProfile, type ManufacturingSetup, type PartDocument, type PrintProcess, type PrintSetup, type ProcessId,
} from './documents';
import type { CheckedSolid } from './findings';
import { materialOptions } from './massProperties';
import type { Vec3 } from './model';
import { buildFit, overhangs, volumeAndArea } from './printChecks';
import { filamentMm3 } from './printedMaterial';
import { isMoldProcess, machineFor, moldRules } from './processRules';

interface MaterialAssumption {
  usdPerKg: number[]; acrossStrength: number; acrossStiffness: number;
  /** How fast filament goes down, as a share of the process's usual flow: a soft one is slower. */
  flowShare?: number;
}
export interface ProcessProfile {
  name: string;
  shortName: string;
  layerHeightsMm: number[];
  defaultLayerHeightMm: number;
  secondsPerLayer: number[];
  setupMinutes: number[];
  /** Multiplier for path planning time omitted by a volume-only flow estimate. */
  motionOverhead?: number[];
  machineUsdPerHour: number[];
  materials: Record<string, MaterialAssumption>;
  shellMm?: number;
  defaultInfillPercent?: number;
  supportDensity?: number;
  depositMm3PerS?: number[];
  powderPerPartVolume?: number[];
}
export const printProcesses: Record<PrintProcess, ProcessProfile> = data.processes;
export const printProcessIds = Object.keys(printProcesses) as PrintProcess[];
export const infillChoices = [10, 15, 20, 30, 40, 60, 80, 100];
/** The layer height the filament flow is stated for. */
const FLOW_LAYER_MM = 0.2;

/* The choice on the part */

const save = (part: PartDocument, manufacturing: ManufacturingSetup | undefined): PartDocument => editDocument(part, draft => {
  if (manufacturing) draft.manufacturing = manufacturing;
  else delete draft.manufacturing;
});

/** Choose or clear the process. The direction is kept; everything else starts from the new
 * process's own generic choices, and a mold starts from the part's material where it has rules. */
export function setProcess(part: PartDocument, process: ProcessId | null): PartDocument {
  if (!process) return save(part, undefined);
  const buildDirection = part.manufacturing?.buildDirection ?? [0, 0, 1] as Vec3;
  if (isMoldProcess(process)) {
    const { feedstocks } = moldRules(process);
    const feedstock = feedstocks.find(item => item.materialIds.includes(part.material?.materialId ?? '')) ?? feedstocks[0];
    return save(part, { process, buildDirection, feedstock: feedstock.id });
  }
  if (process === 'cnc-milling' || process === 'sheet-metal') return save(part, { process, buildDirection });
  const profile = printProcesses[process];
  const base = { buildDirection, layerHeightMm: profile.defaultLayerHeightMm };
  return save(part, process === 'fdm' ? { ...base, process, infillPercent: profile.defaultInfillPercent! } : { ...base, process });
}

export const setSetup = (part: PartDocument, setup: ManufacturingSetup): PartDocument => save(part, setup);

/** Check the part against another machine or shop. Null goes back to the generic profile. A
 * print's layer height is brought inside what the machine prints. */
export function setMachine(part: PartDocument, machine: MachineProfile | null): PartDocument {
  const setup = part.manufacturing;
  if (!setup || isMoldSetup(setup)) return part;
  const { machine: _previous, ...rest } = setup;
  const next = machine ? { ...rest, machine: structuredClone(machine) } : rest;
  const range = machine?.limits.layerHeightMm?.value;
  if (range && isPrintSetup(next)) next.layerHeightMm = Math.min(range[1], Math.max(range[0], next.layerHeightMm));
  return save(part, next);
}

/** The layer heights offered for a print: the usual ones the machine can lay, and its ends. */
export function layerChoices(setup: PrintSetup): number[] {
  const usual = printProcesses[setup.process].layerHeightsMm, range = machineFor(setup).limits.layerHeightMm?.value;
  if (!range) return usual;
  const within = usual.filter(value => value >= range[0] && value <= range[1]);
  return within.length ? within : [...new Set(range)];
}

export const axisDirections: { name: string; unit: Vec3 }[] = [
  { name: '+Z', unit: [0, 0, 1] }, { name: '−Z', unit: [0, 0, -1] },
  { name: '+X', unit: [1, 0, 0] }, { name: '−X', unit: [-1, 0, 0] },
  { name: '+Y', unit: [0, 1, 0] }, { name: '−Y', unit: [0, -1, 0] },
];
export const sameDirection = (a: Vec3, b: Vec3): boolean => a.every((value, i) => Math.abs(value - b[i]) < 1e-6);
const short = (value: number) => Number(value.toFixed(3)) + 0;
export const directionText = (direction: Vec3): string =>
  axisDirections.find(axis => sameDirection(axis.unit, direction))?.name ?? `(${direction.map(short).join(', ')})`;

/* Strength by direction */

const materialOf = (part: PartDocument) => materialOptions.find(item => item.materialId === part.material?.materialId);
export const printsWith = (materialId: string, process: PrintProcess): boolean => materialId in printProcesses[process].materials;

/** Why the part's material cannot be used for its print process, or nothing. */
export function printMaterialProblem(part: PartDocument): string | undefined {
  const setup = part.manufacturing;
  if (!isPrintSetup(setup) || !part.material || printsWith(part.material.materialId, setup.process)) return undefined;
  return `${part.material.name} is not a material ${printProcesses[setup.process].shortName} printing uses here. Choose one that is, or change the process.`;
}

export interface Directional { stiffnessGpa: number; strengthMpa: number }
/** A printed material: the same in every direction within a layer, weaker from layer to layer. */
export interface PrintedMaterial {
  process: PrintProcess;
  name: string;
  /** Across the layers is along this direction, in the coordinates the material is stated in. */
  buildDirection: Vec3;
  inLayer: Directional;
  acrossLayers: Directional;
  poissonRatio: number;
  notes: string[];
}

export function printMaterial(part: PartDocument): PrintedMaterial | null {
  const setup = part.manufacturing, material = materialOf(part);
  if (!isPrintSetup(setup) || !material) return null;
  const assumed = printProcesses[setup.process].materials[material.materialId];
  if (!assumed) return null;
  const inLayer = { stiffnessGpa: material.elasticModulusGpa!, strengthMpa: material.tensileStrengthMpa! };
  return {
    process: setup.process, name: material.name, buildDirection: setup.buildDirection, inLayer,
    acrossLayers: { stiffnessGpa: short(inLayer.stiffnessGpa * assumed.acrossStiffness), strengthMpa: short(inLayer.strengthMpa * assumed.acrossStrength) },
    poissonRatio: material.poissonRatio!,
    notes: [
      'Assumed typical values for comparing designs, not test data. Use the supplier’s data or printed test pieces before relying on them.',
      ...setup.process === 'fdm' && setup.infillPercent < 100
        ? [`These are values for solid material. At ${setup.infillPercent}% infill the part is weaker and less stiff, by an amount not estimated here.`] : [],
    ],
  };
}

/* Time and cost, always as ranges */

export interface PrintEstimate {
  layers: number;
  hours: [number, number];
  /** Null without a material the process uses. */
  usd: [number, number] | null;
  assumptions: string[];
}

export const hoursText = (hours: number): string =>
  hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} h`;
export const usdText = (usd: number): string => `$${usd < 10 ? usd.toFixed(2) : Math.round(usd)}`;

const range = <T,>(of: (end: 0 | 1) => T): [T, T] => [of(0), of(1)];
const mm = (value: number) => `${Number(value.toPrecision(3))} mm`;
const box = (size: readonly number[]) => `${size.map(value => Number(value.toPrecision(3))).join(' × ')} mm`;
const cm3 = (mm3: number) => `${Number((mm3 / 1000).toPrecision(3))} cm³`;
const supportText = (mm3: number) => mm3 > 0 ? `${cm3(mm3)} of support` : 'no support';

/** One copy printed alone. Null when it does not fit the printer, so cannot be printed whole. */
export function estimatePrint(part: PartDocument, solid: CheckedSolid): PrintEstimate | null {
  const setup = part.manufacturing;
  if (!isPrintSetup(setup)) return null;
  const profile = printProcesses[setup.process], machine = machineFor(setup);
  const volume = machine.limits.buildVolumeMm?.value, lean = machine.limits.maxOverhangDeg?.value ?? null;
  const { sizeMm, fits } = buildFit(solid.mesh, setup.buildDirection, volume ?? [1e9, 1e9, 1e9]);
  if (!fits) return null;
  const { volumeMm3, areaMm2 } = volumeAndArea(solid.mesh);
  const layers = Math.max(1, Math.ceil(sizeMm[2] / setup.layerHeightMm - 1e-6));
  const support = lean === null ? 0
    : overhangs(solid.mesh, setup.buildDirection, lean).columnMm3 * profile.supportDensity!;
  const [perLayer, warmUp] = [profile.secondsPerLayer, profile.setupMinutes];

  let printed: [number, number], seconds: [number, number], how: string[];
  if (setup.process === 'fdm') {
    const deposit = filamentMm3(volumeMm3, areaMm2, setup.infillPercent) + support;
    const [low, high] = profile.depositMm3PerS!;
    const share = profile.materials[materialOf(part)?.materialId ?? '']?.flowShare ?? 1;
    const flow = share * setup.layerHeightMm / FLOW_LAYER_MM;
    printed = [deposit, deposit];
    const overhead = profile.motionOverhead ?? [1, 1];
    seconds = range(end => (deposit / ([high, low][end] * flow) + layers * perLayer[end]) * overhead[end] + warmUp[end] * 60);
    how = [
      `About ${cm3(deposit)} of filament laid: a ${mm(profile.shellMm!)} solid shell, ${setup.infillPercent}% infill inside and ${supportText(support)}.`,
      `${low} to ${high} mm³/s at ${FLOW_LAYER_MM} mm layers, in proportion to layer height${share < 1 ? `, at ${share * 100}% of that for this soft filament` : ''}, plus ${perLayer[0]} to ${perLayer[1]} s a layer and ${warmUp[0]} to ${warmUp[1]} min to heat and level.`,
      `Path-time allowance is ${overhead[0]}× to ${overhead[1]}× for perimeter and infill motion, travel and acceleration limits that a volume-only flow calculation cannot see.`,
    ];
  } else {
    seconds = range(end => layers * perLayer[end] + warmUp[end] * 60);
    if (setup.process === 'sla') {
      printed = [volumeMm3 + support, volumeMm3 + support];
      how = [
        `${perLayer[0]} to ${perLayer[1]} s to cure and peel each layer, plus ${warmUp[0]} to ${warmUp[1]} min to set up.`,
        `Resin for the part, with ${supportText(support)}.`,
      ];
    } else {
      const [low, high] = profile.powderPerPartVolume!;
      printed = [volumeMm3 * low, volumeMm3 * high];
      how = [
        `${perLayer[0]} to ${perLayer[1]} s a layer plus ${warmUp[0]} to ${warmUp[1]} min of warm-up. Cool-down, often hours, is not included.`,
        `Powder used is ${low} to ${high} times the part’s volume, counting what cannot be used again.`,
      ];
    }
  }
  const hours = range(end => seconds[end] / 3600);

  const material = materialOf(part);
  const assumed = material && profile.materials[material.materialId];
  const usd = assumed ? range(end => printed[end] * 1e-9 * material.densityKgM3 * assumed.usdPerKg[end] + hours[end] * profile.machineUsdPerHour[end]) : null;
  return {
    layers, hours, usd,
    assumptions: [
      `One copy, printed alone. Printer profile: ${machine.name}${volume ? `, ${box(volume)} build volume` : ''}.`,
      `${layers} ${layers === 1 ? 'layer' : 'layers'} of ${setup.layerHeightMm} mm, building toward ${directionText(setup.buildDirection)}.`,
      ...how,
      assumed ? `${material.name} at $${assumed.usdPerKg[0]} to $${assumed.usdPerKg[1]} per kg, and machine time at $${profile.machineUsdPerHour[0]} to $${profile.machineUsdPerHour[1]} an hour.`
        : `Cost needs a material that ${profile.shortName} printing uses.`,
      'Leaves out labor, cleaning, curing and finishing, failed prints, shipping, tax and any markup.',
    ],
  };
}
