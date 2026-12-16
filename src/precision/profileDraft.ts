/* What is typed into the profile editor, and the profile it makes. A value left as it was
 * keeps its source; a changed one is the user's own. */

import type { Limit, MachineLimits, MachineProfile } from './documents';
import { limitFields, type LimitField, type LimitKind } from './processRules';

export interface ProfileDraft {
  name: string;
  /** One text per number of a limit: three for a box, two for a range. */
  limits: Partial<Record<keyof MachineLimits, string[]>>;
  /** The overhang limit says no support is needed at all. */
  noSupport: boolean;
  materials: string[];
  /** What sizes of the whole machine (boxes) are typed in. Stored in millimetres either way. */
  boxUnit: BoxUnit;
}
export type BoxUnit = 'mm' | 'in';
const MM_PER: Record<BoxUnit, number> = { mm: 1, in: 25.4 };
const inUnit = (mm: number, unit: BoxUnit) => String(Number((mm / MM_PER[unit]).toFixed(4)));
/** Closer than this and a converted figure is the one that was stored. */
const SAME_MM = 0.002;

const counts: Record<LimitKind, number> = { number: 1, overhang: 1, range: 2, box: 3 };
const stored = (profile: MachineProfile, key: keyof MachineLimits) => profile.limits[key] as Limit<number | number[] | null> | undefined;

export function draftOf(profile: MachineProfile, boxUnit: BoxUnit = 'mm'): ProfileDraft {
  return {
    boxUnit,
    name: profile.name,
    materials: [...profile.materials],
    noSupport: profile.limits.maxOverhangDeg?.value === null,
    limits: Object.fromEntries(limitFields[profile.process].map(field => {
      const value = stored(profile, field.key)?.value;
      const values = value === undefined || value === null ? [] : [value].flat();
      return [field.key, Array.from({ length: counts[field.kind] }, (_, i) =>
        values[i] === undefined ? '' : field.kind === 'box' ? inUnit(values[i], boxUnit) : String(values[i]))];
    })),
  };
}

/** The same draft with its box sizes written in another unit. What is not a number stays. */
export function inBoxUnit(profile: MachineProfile, draft: ProfileDraft, boxUnit: BoxUnit): ProfileDraft {
  const limits = { ...draft.limits };
  for (const field of limitFields[profile.process]) {
    if (field.kind !== 'box') continue;
    limits[field.key] = limits[field.key]!.map(text => Number.isFinite(Number(text)) && text.trim() ? inUnit(Number(text) * MM_PER[draft.boxUnit], boxUnit) : text);
  }
  return { ...draft, boxUnit, limits };
}

/** The limit one field states, nothing if it is left empty, or what is wrong with it. */
export function limitFrom(profile: MachineProfile, draft: ProfileDraft, field: LimitField): Limit<unknown> | string | undefined {
  const texts = draft.limits[field.key]!.map(text => text.trim());
  const scale = field.kind === 'box' ? MM_PER[draft.boxUnit] : 1;
  let value: number | number[] | null;
  if (field.kind === 'overhang' && draft.noSupport) value = null;
  else if (texts.every(text => !text)) return undefined;
  else {
    const numbers = texts.map(text => text ? Number((Number(text) * scale).toFixed(4)) : NaN);
    const angle = field.kind === 'overhang';
    if (numbers.some(number => !(angle ? number >= 0 && number <= 90 : number > 0 && number <= 100_000))) {
      return angle ? `${field.label} is an angle from 0 to 90.`
        : `${field.label} needs ${numbers.length === 1 ? 'a number' : `${numbers.length} numbers`} above zero.`;
    }
    if (field.kind === 'range' && numbers[0] > numbers[1]) return `${field.label} runs from its lowest value to its highest.`;
    value = numbers.length === 1 ? numbers[0] : numbers;
  }
  const before = stored(profile, field.key);
  const same = field.kind === 'box' && Array.isArray(before?.value) && Array.isArray(value)
    ? value.every((side, i) => Math.abs(side - (before!.value as number[])[i]) < SAME_MM)
    : JSON.stringify(before?.value) === JSON.stringify(value);
  return before && same ? before : { value, source: null };
}

/** The profile the draft describes, or what is wrong with it. */
export function profileFrom(profile: MachineProfile, draft: ProfileDraft): MachineProfile | string {
  const name = draft.name.trim();
  if (!name) return 'Give the profile a name.';
  const limits: Partial<Record<keyof MachineLimits, Limit<unknown>>> = {};
  for (const field of limitFields[profile.process]) {
    const limit = limitFrom(profile, draft, field);
    if (typeof limit === 'string') return limit;
    if (limit) limits[field.key] = limit;
  }
  return { id: profile.id, name, process: profile.process, materials: draft.materials, limits: limits as MachineLimits };
}
