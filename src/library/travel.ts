/* Where along its travel a slide loads a motor most. A slider or planar mate is dragged to test a design,
 * so a torque read from where it happens to stand would change with every drag. Instead each slide that
 * moves something beyond a joint is tried over its whole travel and the largest torque is kept, with the
 * position that gave it. A slide only shifts things in a straight line, and every term of the torque is
 * convex in that shift, so the largest is at an end of the travel: trying the ends is exact. See
 * docs/motor-torque.md. */
import { Vector3 } from 'three';
import type { AssemblyDocument, Mate } from '../precision/documents';
import { jointSweep, mateDofs, movedBy, partOf, type Dof } from '../precision/mates';
import { partExtent, type Rebuilt } from '../precision/partSolid';
import { componentBounds, componentSpanAlong } from '../precision/useAssembly';
import type { Units } from '../units/units';

/** Marks a mate a layout made, as `layout/mounts.ts` writes it. */
const MADE_BY_LAYOUT = 'layoutJoint';

/** What a slide's travel is read from: its limits, the travel its drive states, the turn of the pinion it
 * follows or, with none of those, as far as it stays on the part it is mated to. */
export type TravelBasis = 'limits' | 'drive' | 'pinion' | 'face';

export interface Travel {
  mateId: string;
  name: string;
  dof: Exclude<Dof, 'rz'>;
  /** World movement, mm, for each mm the mate's value goes up. */
  step: Vector3;
  /** The mate's value as it stands now, and the two ends it can go to, mm from where it was made. */
  current: number; from: number; to: number;
  basis: TravelBasis;
  /** The component it slides on. */
  baseId: string;
  baseName: string;
  /** What it carries along. */
  moves: ReadonlySet<string>;
}

const slideDofs = (mate: Mate): Exclude<Dof, 'rz'>[] =>
  mate.motion === 'static' ? [] : mateDofs(mate.kind).filter((dof): dof is Exclude<Dof, 'rz'> => dof !== 'rz');

/** The travel the design states for a slide, or null when it states none. */
function statedTravel(assembly: AssemblyDocument, mate: Mate): { range: [number, number]; basis: TravelBasis } | null {
  const limits = mate.limits?.translationMm, drive = mate.drive?.translationMm;
  if (limits) return { range: limits, basis: 'limits' };
  if (drive) return { range: drive, basis: 'drive' };
  const { coupling } = mate;
  const leader = coupling && assembly.mates.find(item => item.id === coupling.mateId);
  const turn = leader ? leader.limits?.rotationRad ?? leader.drive?.rotationRad : null;
  if (!coupling || !turn) return null;
  const sign = coupling.opposite ? -1 : 1;
  const ends = turn.map(angle => sign * coupling.pinionRadiusMm * angle);
  return { range: [Math.min(...ends), Math.max(...ends)], basis: 'pinion' };
}

/** Every slide of the assembly that can stand in more than one place, read from where things are now. */
export function travelsOf(assembly: AssemblyDocument, rebuilt?: Rebuilt): Travel[] {
  if (!assembly.mates.some(mate => slideDofs(mate).length)) return [];
  // A follower is stepped on its own here, so its coupling is set aside for the sweep.
  const free = { ...assembly, mates: assembly.mates.map(({ coupling: _coupling, ...mate }) => mate) };
  const sweep = jointSweep(free), still = sweep.at(new Map());
  return sweep.links.flatMap(link => {
    const mate = assembly.mates.find(item => item.id === link.mate.id)!;
    const stated = statedTravel(assembly, mate);
    // A slide the layout made stands where it is drawn unless a travel is stated for it.
    if (!stated && mate.metadata[MADE_BY_LAYOUT] !== undefined) return [];
    const moves = new Set(movedBy(sweep.tree, link));
    const name = (id: string) => assembly.instances.find(item => item.id === id)!.name;
    return slideDofs(mate).flatMap(dof => {
      const current = link.values[dof];
      const moved = sweep.at(new Map([[mate.id, { ...link.values, [dof]: current + 1 }]]));
      const step = new Vector3().setFromMatrixPosition(moved.get(link.childId)!).sub(new Vector3().setFromMatrixPosition(still.get(link.childId)!));
      let range = stated?.range;
      // A part still being built has no size to stay on, so it is left where it was made.
      if (!range && [link.parentId, link.childId].some(id => !partExtent(partOf(assembly, id), rebuilt))) range = [0, 0];
      if (!range) {
        // As far as the middle of what slides stays on what it slides on, and where it was made.
        const direction = step.clone().normalize();
        const [low, high] = componentSpanAlong(assembly, link.parentId, direction, rebuilt);
        const middle = componentBounds(assembly, link.childId, rebuilt).getCenter(new Vector3()).dot(direction);
        range = [Math.min(0, current + low - middle), Math.max(0, current + high - middle)];
      }
      if (Math.abs(range[1] - range[0]) < 1e-9 && Math.abs(range[0] - current) < 1e-9) return [];
      return [{
        mateId: mate.id, name: mate.name, dof, step, current, from: range[0], to: range[1],
        basis: stated?.basis ?? 'face' as const, baseId: link.parentId, baseName: name(link.parentId), moves,
      }];
    });
  });
}

/** Where one slide stands in the worst case. */
export interface SlidePosition {
  mateId: string;
  name: string;
  /** Which way a planar mate slid; null for a slide along its own axis. */
  axis: 'X' | 'Y' | null;
  /** The mate's value, mm from where it was made. */
  valueMm: number;
  basis: TravelBasis;
  baseName: string;
}

/** How far everything named has been carried by the slides, mm. */
export type Shift = (id: string) => Vector3;
export const unshifted: Shift = () => new Vector3();

/** The most combinations of positions tried one by one; beyond it each slide is settled in turn. */
const EXHAUSTIVE = 4096;

/** `run` with the slides where `score` of its result is largest. `steps` is how many places are tried
 * from one end of a travel to the other: two, the ends, unless something besides the shift itself changes
 * along the way, as a tension cable's pull does. */
export function atWorst<T>(travels: readonly Travel[], run: (shift: Shift) => T, score: (result: T) => number, steps = 2): { result: T; at: SlidePosition[] } {
  if (!travels.length) return { result: run(unshifted), at: [] };
  const places = travels.map(travel => {
    const along = Array.from({ length: steps }, (_, i) => travel.from + (travel.to - travel.from) * i / (steps - 1));
    // Where it was made comes first, so a slide that changes nothing is left there.
    const made = travel.from <= 0 && travel.to >= 0 ? [0] : [];
    return [...new Set([...made, ...along])];
  });
  const shiftOf = (values: readonly number[]): Shift => id => travels.reduce((sum, travel, i) =>
    travel.moves.has(id) ? sum.addScaledVector(travel.step, values[i]! - travel.current) : sum, new Vector3());
  const tried = (values: number[]) => { const result = run(shiftOf(values)); return { values, result, score: score(result) }; };
  const better = (a: ReturnType<typeof tried>, b: ReturnType<typeof tried>) => b.score > a.score + 1e-9 ? b : a;

  let worst = tried(places.map(list => list[0]!));
  if (places.reduce((product, list) => product * list.length, 1) <= EXHAUSTIVE) {
    const walk = (values: number[]) => {
      if (values.length === places.length) { worst = better(worst, tried(values)); return; }
      for (const value of places[values.length]!) walk([...values, value]);
    };
    walk([]);
  } else {
    for (let before = -Infinity; worst.score > before + 1e-9;) {
      before = worst.score;
      places.forEach((list, i) => { for (const value of list) worst = better(worst, tried(worst.values.map((was, at) => at === i ? value : was))); });
    }
  }
  // Only the slides that the figure rests on are named.
  const at = travels.flatMap((travel, i) => places[i]!.every(value => Math.abs(score(run(shiftOf(worst.values.map((was, n) => n === i ? value : was)))) - worst.score) < 1e-9) ? [] : [{
    mateId: travel.mateId, name: travel.name, axis: travel.dof === 'tx' ? 'X' as const : travel.dof === 'ty' ? 'Y' as const : null,
    valueMm: worst.values[i]!, basis: travel.basis, baseName: travel.baseName,
  }]);
  return { result: worst.result, at };
}

const reasons: Record<TravelBasis, (baseName: string) => string> = {
  limits: () => 'at the end of its travel limit',
  drive: () => 'at the end of its stated travel',
  pinion: () => 'as far as its pinion turns',
  face: base => `no travel limit is set, so as far as it stays on ${base}`,
};

/** Where the slides stand in the worst case, in words: "Slider 1 at −300 mm (at the end of its travel limit)". */
export function positionText(at: readonly SlidePosition[], units: Units): string {
  const mates = [...new Set(at.map(item => item.mateId))];
  return mates.map(id => {
    const mine = at.filter(item => item.mateId === id);
    const places = mine.map(item => `${item.axis ? `${item.axis} ` : ''}${units.text('length', Math.round(item.valueMm * 10) / 10)}`);
    return `${mine[0]!.name} at ${places.join(', ')} (${reasons[mine[0]!.basis](mine[0]!.baseName)})`;
  }).join(' and ');
}
