/* 3D printing a custom part: the process chosen on it, what that means for its strength
 * in each direction, whether its solid can be printed, and roughly how long it takes and
 * costs. Only the choice is stored. Everything else is worked out here from the document
 * and rests on the generic assumptions in data/print-processes.seed.json. */

import data from '../../data/print-processes.seed.json';
import type { KernelFace } from '../kernel/types';
import { faceKey } from '../kernel/references';
import { editDocument } from './documentFile';
import type { PartDocument, PrintProcess, PrintSetup } from './documents';
import { materialOptions } from './massProperties';
import { createGeometry, type Vec3 } from './model';
import { needsKernel, solidFeature, type Rebuilt } from './partSolid';
import { buildFit, overhangs, thinnestWall, volumeAndArea, type Mesh } from './printChecks';

interface MaterialAssumption { usdPerKg: number[]; acrossStrength: number; acrossStiffness: number }
export interface ProcessProfile {
  name: string;
  shortName: string;
  machine: string;
  buildVolumeMm: number[];
  layerHeightsMm: number[];
  defaultLayerHeightMm: number;
  minWallMm: number;
  /** How far from vertical a surface may lean without support. Null needs no support. */
  maxOverhangDeg: number | null;
  secondsPerLayer: number[];
  setupMinutes: number[];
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

const save = (part: PartDocument, manufacturing: PrintSetup | undefined): PartDocument => editDocument(part, draft => {
  if (manufacturing) draft.manufacturing = manufacturing;
  else delete draft.manufacturing;
});

/** Choose or clear the process. The way up is kept; layer height and infill are the process's own. */
export function setPrintProcess(part: PartDocument, process: PrintProcess | null): PartDocument {
  if (!process) return save(part, undefined);
  const profile = printProcesses[process];
  const base = { buildDirection: part.manufacturing?.buildDirection ?? [0, 0, 1] as Vec3, layerHeightMm: profile.defaultLayerHeightMm };
  return save(part, process === 'fdm' ? { ...base, process, infillPercent: profile.defaultInfillPercent! } : { ...base, process });
}

export const setPrintSetup = (part: PartDocument, setup: PrintSetup): PartDocument => save(part, setup);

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

/** Why the part's material cannot be used for its process, or nothing. */
export function printMaterialProblem(part: PartDocument): string | undefined {
  const process = part.manufacturing?.process;
  if (!process || !part.material || printsWith(part.material.materialId, process)) return undefined;
  return `${part.material.name} is not a material ${printProcesses[process].shortName} printing uses here. Choose one that is, or change the process.`;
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
  const assumed = setup && material && printProcesses[setup.process].materials[material.materialId];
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

/* The solid to check */

export interface PrintSolid {
  mesh: Mesh;
  /** The kernel's named faces and their triangles, where it has built them. */
  faces: KernelFace[];
}

/** The part's solid as triangles, or why there is none to check. */
export function printSolid(part: PartDocument, rebuilt: Rebuilt): PrintSolid | { problem: string } | { building: true } {
  if (!part.body) return { problem: 'Model this part to check it and estimate the print.' };
  const base = part.features.find(feature => feature.id === part.body!.featureId);
  if (base?.kind === 'imported-primitive' && base.primitive.kind === 'stack') return { problem: 'This imported shape is made of overlapping pieces, so it cannot be checked.' };
  const exact = rebuilt(part);
  if (exact) return { mesh: exact.solid, faces: exact.solid.faces };
  if (needsKernel(part) || base?.kind === 'extrude') return { building: true };
  const geometry = createGeometry(solidFeature(part)!);
  const mesh = { positions: geometry.getAttribute('position').array.slice(), indices: geometry.getIndex()?.array.slice() ?? null };
  geometry.dispose();
  return { mesh, faces: [] };
}

/* Printability */

export interface PrintFinding {
  id: 'fit' | 'wall' | 'overhang';
  title: string;
  state: 'ok' | 'warning' | 'not-needed';
  detail: string;
  /** Keys of the faces concerned, the largest first. */
  faces: string[];
}

const mm = (value: number) => `${Number(value.toPrecision(3))} mm`;
const box = (size: readonly number[]) => `${size.map(value => Number(value.toPrecision(3))).join(' × ')} mm`;

function facesAt(solid: PrintSolid, triangles: number[]): string[] {
  return solid.faces.filter(face => triangles.some(triangle => triangle >= face.triangleStart && triangle < face.triangleStart + face.triangleCount))
    .sort((a, b) => b.areaMm2 - a.areaMm2).map(face => faceKey(face.ref));
}

export function printFindings(solid: PrintSolid, setup: PrintSetup): PrintFinding[] {
  const profile = printProcesses[setup.process];
  const { sizeMm, fits } = buildFit(solid.mesh, setup.buildDirection, profile.buildVolumeMm as unknown as Vec3);
  const size: PrintFinding = {
    id: 'fit', title: 'Fits the printer', state: fits ? 'ok' : 'warning', faces: [],
    detail: fits
      ? `${box(sizeMm)} this way up, inside ${box(profile.buildVolumeMm)}.`
      : `${box(sizeMm)} this way up does not fit ${box(profile.buildVolumeMm)}. Turn it, split it or use a larger printer.`,
  };

  const thin = thinnestWall(solid.mesh);
  // The mesh sits a hair inside curved surfaces.
  const tooThin = thin !== null && thin.thicknessMm < profile.minWallMm - 0.005;
  const wall: PrintFinding = {
    id: 'wall', title: 'Wall thickness', state: tooThin ? 'warning' : 'ok', faces: tooThin ? facesAt(solid, [thin.triangle]) : [],
    detail: tooThin
      ? `About ${mm(thin.thicknessMm)} at the thinnest, under the ${mm(profile.minWallMm)} assumed for ${profile.shortName}. It may not print, or may break.`
      : `No wall under ${mm(profile.minWallMm)} found${thin ? `; the thinnest sampled is ${mm(thin.thicknessMm)}` : ''}.`,
  };

  if (profile.maxOverhangDeg === null) {
    return [size, wall, { id: 'overhang', title: 'Overhangs', state: 'not-needed', faces: [], detail: `${profile.shortName} prints in a bed of powder, which holds overhangs without supports.` }];
  }
  const hanging = overhangs(solid.mesh, setup.buildDirection, profile.maxOverhangDeg);
  const needs = hanging.areaMm2 > 0.5;
  return [size, wall, {
    id: 'overhang', title: 'Overhangs', state: needs ? 'warning' : 'ok', faces: needs ? facesAt(solid, hanging.triangles) : [],
    detail: needs
      ? `${Number(hanging.areaMm2.toPrecision(3))} mm² leans more than ${profile.maxOverhangDeg}° from vertical and needs support, or another way up.`
      : `Nothing leans more than ${profile.maxOverhangDeg}° from vertical, so no support is expected.`,
  }];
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
const cm3 = (mm3: number) => `${Number((mm3 / 1000).toPrecision(3))} cm³`;
const supportText = (mm3: number) => mm3 > 0 ? `${cm3(mm3)} of support` : 'no support';

/** One copy printed alone. Null when it does not fit the printer, so cannot be printed whole. */
export function estimatePrint(part: PartDocument, solid: PrintSolid): PrintEstimate | null {
  const setup = part.manufacturing!, profile = printProcesses[setup.process];
  const { sizeMm, fits } = buildFit(solid.mesh, setup.buildDirection, profile.buildVolumeMm as unknown as Vec3);
  if (!fits) return null;
  const { volumeMm3, areaMm2 } = volumeAndArea(solid.mesh);
  const layers = Math.max(1, Math.ceil(sizeMm[2] / setup.layerHeightMm - 1e-6));
  const support = profile.maxOverhangDeg === null ? 0
    : overhangs(solid.mesh, setup.buildDirection, profile.maxOverhangDeg).columnMm3 * profile.supportDensity!;
  const [perLayer, warmUp] = [profile.secondsPerLayer, profile.setupMinutes];

  let printed: [number, number], seconds: [number, number], how: string[];
  if (setup.process === 'fdm') {
    const shell = Math.min(volumeMm3, areaMm2 * profile.shellMm!);
    const deposit = shell + (volumeMm3 - shell) * setup.infillPercent / 100 + support;
    const [low, high] = profile.depositMm3PerS!;
    const flow = setup.layerHeightMm / FLOW_LAYER_MM;
    printed = [deposit, deposit];
    seconds = range(end => deposit / ([high, low][end] * flow) + layers * perLayer[end] + warmUp[end] * 60);
    how = [
      `About ${cm3(deposit)} of filament laid: a ${mm(profile.shellMm!)} solid shell, ${setup.infillPercent}% infill inside and ${supportText(support)}.`,
      `${low} to ${high} mm³/s at ${FLOW_LAYER_MM} mm layers, in proportion to layer height, plus ${perLayer[0]} to ${perLayer[1]} s a layer and ${warmUp[0]} to ${warmUp[1]} min to heat and level.`,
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
      `One copy, printed alone on ${profile.machine} with a ${box(profile.buildVolumeMm)} build volume.`,
      `${layers} ${layers === 1 ? 'layer' : 'layers'} of ${setup.layerHeightMm} mm, building toward ${directionText(setup.buildDirection)}.`,
      ...how,
      assumed ? `${material.name} at $${assumed.usdPerKg[0]} to $${assumed.usdPerKg[1]} per kg, and machine time at $${profile.machineUsdPerHour[0]} to $${profile.machineUsdPerHour[1]} an hour.`
        : `Cost needs a material that ${profile.shortName} printing uses.`,
      'Leaves out labor, cleaning, curing and finishing, failed prints, shipping, tax and any markup.',
    ],
  };
}
