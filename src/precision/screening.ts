/* A hand calculation for one narrow case: a plain rectangular block held at one end
 * and pushed or pulled. It is an estimate for comparing options, never analysis, and
 * it declines anything it would have to guess about. Millimetres, newtons, MPa. */
import { faceKey } from '../kernel/references';
import type { KernelSolid } from '../kernel/types';
import type { StudyFixture, StudyLoad, StudyTarget } from './documents';
import type { Vec3 } from './model';

export interface BlockSubject {
  solid: KernelSolid;
  loads: StudyLoad[];
  fixtures: StudyFixture[];
  massKg: number;
  modulusGpa: number;
  yieldMpa: number | null;
  /** A mate connector's origin in part coordinates, or null where it has no position. */
  mateOrigin: (mateId: string) => Vec3 | null;
  /** A load's vector turned from document coordinates into part coordinates. */
  toPart: (vector: Vec3) => Vec3;
}

export interface Screening {
  /** Bending and axial stress at the held end. */
  stressMpa: number;
  /** Movement of the free end across the block. */
  deflectionMm: number;
  /** Yield strength over that stress, where the material has one and there is stress. */
  yieldMargin: number | null;
  method: string;
}

const SLENDER = 3;
const AXES = [0, 1, 2] as const;
const axisNames = ['X', 'Y', 'Z'];
/** Anything closer than this is on the face. */
const ON_MM = 1e-3;

interface Plane { axis: number; end: 0 | 1 }

export function screenBlock({ solid, loads, fixtures, massKg, modulusGpa, yieldMpa, mateOrigin, toPart }: BlockSubject): Screening | { reason: string } {
  const [min, max] = solid.bounds;
  const size = AXES.map(i => max[i] - min[i]);
  const box = size[0] * size[1] * size[2];
  if (solid.faces.length !== 6 || solid.faces.some(face => !face.normal) || Math.abs(solid.volumeMm3 - box) > box * 1e-3) {
    return { reason: 'The part is not a plain rectangular block, so only a solver run of its study can give this.' };
  }
  const centerOf = (target: StudyTarget): Vec3 | null => target.kind === 'mate' ? mateOrigin(target.mateId)
    : solid.faces.find(face => faceKey(face.ref) === faceKey(target.face))?.center ?? null;
  /** The end plane a fixture holds, when it holds exactly one. */
  const planeOf = (target: StudyTarget): Plane | null => {
    if (target.kind === 'face') {
      const normal = solid.faces.find(face => faceKey(face.ref) === faceKey(target.face))?.normal;
      const axis = normal ? AXES.find(i => Math.abs(Math.abs(normal[i]) - 1) < 1e-6) : undefined;
      return axis === undefined ? null : { axis, end: normal![axis] > 0 ? 1 : 0 };
    }
    const origin = mateOrigin(target.mateId);
    if (!origin) return null;
    const planes = AXES.flatMap(axis => ([0, 1] as const)
      .filter(end => Math.abs(origin[axis] - (end ? max : min)[axis]) < ON_MM).map(end => ({ axis, end })));
    return planes.length === 1 ? planes[0] : null;
  };

  if (!fixtures.length) return { reason: 'The study has no fixture.' };
  const planes = fixtures.map(fixture => planeOf(fixture.target));
  const held = planes[0];
  if (!held || planes.some(plane => plane?.axis !== held.axis || plane?.end !== held.end)) {
    return { reason: 'The study does not hold exactly one end face of the block.' };
  }
  const forces = loads.filter(load => load.kind === 'force');
  if (loads.some(load => load.kind === 'moment' && !load.momentNm?.every(value => value === 0))) return { reason: 'This estimate does not cover torque loads.' };
  if (!forces.length) return { reason: 'The study has no force load.' };
  if (forces.some(load => !load.forceN)) return { reason: 'A force in the study has no size yet.' };

  const along = held.axis, [first, second] = AXES.filter(i => i !== along);
  const length = size[along];
  if (length < SLENDER * Math.max(size[first], size[second])) return { reason: `The block is too short along ${axisNames[along]} to treat as a beam.` };

  const fixedAt = (held.end ? max : min)[along];
  const E = modulusGpa * 1000;
  const second_moment = (across: number, other: number) => size[other] * size[across] ** 3 / 12;
  const I = { [first]: second_moment(first, second), [second]: second_moment(second, first) };
  const moment = { [first]: 0, [second]: 0 }, deflection = { [first]: 0, [second]: 0 };
  let axialN = 0;

  for (const load of forces) {
    const center = centerOf(load.target);
    if (!center) return { reason: `${load.name}: where it acts has no known position.` };
    const force = toPart(load.forceN!);
    const a = Math.abs(center[along] - fixedAt);
    axialN += force[along];
    for (const i of [first, second]) {
      moment[i] += force[i] * a;
      // Tip deflection of a cantilever with a point load at distance a.
      deflection[i] += force[i] * a * a * (3 * length - a) / (6 * E * I[i]);
    }
  }
  const gravity = loads.find(load => load.kind === 'gravity');
  if (gravity?.kind === 'gravity') {
    const weight = toPart(gravity.accelerationMS2).map(value => value * massKg);
    axialN += weight[along];
    for (const i of [first, second]) {
      moment[i] += weight[i] * length / 2;
      deflection[i] += weight[i] * length ** 3 / (8 * E * I[i]);
    }
  }

  const stressMpa = Math.abs(axialN) / (size[first] * size[second])
    + Math.abs(moment[first]) * size[first] / 2 / I[first]
    + Math.abs(moment[second]) * size[second] / 2 / I[second];
  return {
    stressMpa,
    deflectionMm: Math.hypot(deflection[first], deflection[second]),
    yieldMargin: yieldMpa !== null && stressMpa > 0 ? yieldMpa / stressMpa : null,
    method: `Hand calculation, not analysis: a ${size.map(value => Number(value.toPrecision(4))).join(' × ')} mm rectangular cantilever held at one ${axisNames[along]} end, `
      + `each force taken as a point load at the middle of where it acts${gravity ? ' and self-weight spread along it' : ', self-weight left out'}. `
      + 'It ignores stress concentrations, how much the joint itself gives and buckling.',
  };
}
