/* The process rule table and the built-in machine profiles, read from
 * data/process-rules.seed.json. Every limit there names the page it was read from; a limit
 * the user enters in a profile of their own has no source. Lengths are millimetres. */

import data from '../../data/process-rules.seed.json';
import materials from '../../schema/materials.json';
import type {
  Limit, LimitSource, MachineLimits, MachineProfile, ManufacturingSetup, MoldProcess, ProcessId, ProfileProcess,
} from './documents';

interface SeedLimit { value: unknown; source: string; note?: string }
const sources: Record<string, LimitSource> = data.sources;
const cited = <T,>({ value, source, note }: SeedLimit): Limit<T> => {
  if (!sources[source]) throw Error(`Unknown limit source: ${source}.`);
  return { value: value as T, source: sources[source], ...note ? { note } : {} };
};

export const builtInProfiles: MachineProfile[] = data.profiles.map(profile => ({
  id: profile.id, name: profile.name, process: profile.process as ProfileProcess, materials: [...profile.materials],
  limits: Object.fromEntries(Object.entries(profile.limits as unknown as Record<string, SeedLimit>).map(([key, limit]) => [key, cited(limit)])) as MachineLimits,
}));
export const isBuiltInProfile = (id: string): boolean => builtInProfiles.some(profile => profile.id === id);

export type ProcessFamily = 'print' | 'machine' | 'mold';
export interface ProcessInfo { name: string; shortName: string; family: ProcessFamily }
const table = data.processes as unknown as Record<ProcessId, ProcessInfo & {
  defaultProfile?: string;
  feedstockLabel?: string;
  draftDeg?: SeedLimit;
  maxSizeMm?: SeedLimit;
  feedstocks?: { id: string; name: string; materialIds: string[]; minWallMm: SeedLimit; maxWallMm?: SeedLimit; shrinkagePercent?: SeedLimit }[];
}>;
export const processes: Record<ProcessId, ProcessInfo> = table;
export const processIds = Object.keys(table) as ProcessId[];
export const isMoldProcess = (process: ProcessId): process is MoldProcess => table[process].family === 'mold';

/** What a process needs before a part can use it: the generic profile, or a feedstock. */
export const defaultProfile = (process: ProfileProcess): MachineProfile =>
  builtInProfiles.find(profile => profile.id === table[process].defaultProfile)!;

/** The limits that apply to a part: its chosen profile's, else the generic ones. */
export const machineFor = (setup: Exclude<ManufacturingSetup, { process: MoldProcess }>): MachineProfile =>
  setup.machine ?? defaultProfile(setup.process);

export interface Feedstock {
  id: string;
  name: string;
  /** Catalog materials this row is for. */
  materialIds: string[];
  minWallMm: Limit<number>;
  maxWallMm?: Limit<number>;
  shrinkagePercent?: Limit<[number, number]>;
}
export interface MoldRules {
  feedstockLabel: string;
  draftDeg: Limit<number>;
  maxSizeMm?: Limit<[number, number, number]>;
  feedstocks: Feedstock[];
}
export function moldRules(process: MoldProcess): MoldRules {
  const rules = table[process];
  return {
    feedstockLabel: rules.feedstockLabel!,
    draftDeg: cited(rules.draftDeg!),
    ...rules.maxSizeMm ? { maxSizeMm: cited(rules.maxSizeMm) } : {},
    feedstocks: rules.feedstocks!.map(item => ({
      id: item.id, name: item.name, materialIds: item.materialIds,
      minWallMm: cited(item.minWallMm),
      ...item.maxWallMm ? { maxWallMm: cited<number>(item.maxWallMm) } : {},
      ...item.shrinkagePercent ? { shrinkagePercent: cited<[number, number]>(item.shrinkagePercent) } : {},
    })),
  };
}

export const isMetal = (materialId: string): boolean => (data.metals as string[]).includes(materialId);
export const materialName = (materialId: string): string =>
  materials.find(item => item.materialId === materialId)?.name ?? materialId;

/* What a machine profile of each kind can state, for showing and editing it. */

export type LimitKind = 'number' | 'range' | 'box' | 'overhang';
export interface LimitField { key: keyof MachineLimits; label: string; unit: string; kind: LimitKind }

const field = (key: keyof MachineLimits, label: string, unit: string, kind: LimitKind = 'number'): LimitField => ({ key, label, unit, kind });
const volume = field('buildVolumeMm', 'Build volume', 'mm', 'box');
const layers = field('layerHeightMm', 'Layer height', 'mm', 'range');
const wall = field('minWallMm', 'Minimum wall', 'mm');
const overhang = field('maxOverhangDeg', 'Maximum overhang from vertical', '°', 'overhang');
const hole = field('minHoleMm', 'Smallest hole', 'mm');

export const limitFields: Record<ProfileProcess, LimitField[]> = {
  fdm: [volume, field('nozzleMm', 'Nozzle', 'mm'), layers, wall, overhang, hole],
  sla: [volume, field('xyResolutionMm', 'XY resolution', 'mm'), layers, wall, overhang, hole],
  sls: [volume, layers, wall, overhang, hole],
  'cnc-milling': [
    { ...volume, label: 'Work envelope' },
    field('minWallMetalMm', 'Minimum wall, metals', 'mm'),
    field('minWallPlasticMm', 'Minimum wall, plastics', 'mm'),
    hole,
    field('maxHoleDepthRatio', 'Hole depth', '× diameter'),
    field('cornerRadiusDepthRatio', 'Inside corner radius', '× depth'),
  ],
  'sheet-metal': [
    { ...volume, label: 'Largest flat blank and thickness' },
    field('thicknessMm', 'Sheet thickness', 'mm', 'range'),
    field('minHoleThicknessRatio', 'Smallest hole', '× thickness'),
    field('minFlangeThicknessRatio', 'Shortest flange', '× thickness'),
    field('bendRadiusMm', 'Smallest bend radius', 'mm'),
  ],
};

const short = (value: number) => Number(value.toPrecision(4));
/** A limit's value as a reader sees it. */
export function limitText(value: unknown, unit: string): string {
  if (value === null) return 'No support needed';
  const join = unit === '°' ? '' : ' ';
  if (!Array.isArray(value)) return `${short(value as number)}${join}${unit}`;
  return value.length === 2 ? `${short(value[0])} to ${short(value[1])}${join}${unit}` : `${value.map(short).join(' × ')}${join}${unit}`;
}
