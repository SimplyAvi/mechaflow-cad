/* Where along its travel a slide loads a motor most. A slider or planar mate is dragged to test a design,
 * so a torque read from where it happens to stand would change with every drag. Instead the slides that
 * move something beyond a joint are tried over their whole travel and the largest torque is kept, with the
 * position that gave it. A slide only shifts things in a straight line, and every term of the torque is
 * convex in that shift, so the largest is at an end of the travel: trying every combination of ends is
 * exact. Sliders on one pinion move together, so they are tried as one travel. A tension cable's pull is
 * not convex, so where one crosses the joint a few places along each travel are tried instead, and the
 * result is the largest of those. With too many combinations to try them all, there is no result. See
 * docs/motor-torque.md. */
import { Vector3 } from 'three';
import type { AssemblyDocument, Mate } from '../precision/documents';
import { coupledTravelMm, jointSweep, mateDofs, movedBy, partOf, type Dof } from '../precision/mates';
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
  /** What each of those ends is read from. */
  basis: { from: TravelBasis; to: TravelBasis };
  /** What moves it: itself, over its own travel, or the pinion it follows, over the pinion's turn in radians.
   * Travels with the same mover move together. */
  mover: { id: string; mmPer: number; range: readonly [number, number] };
  /** The component it slides on. */
  baseId: string;
  baseName: string;
  /** What it carries along. */
  moves: ReadonlySet<string>;
}

const slideDofs = (mate: Mate): Exclude<Dof, 'rz'>[] =>
  mate.motion === 'static' ? [] : mateDofs(mate.kind).filter((dof): dof is Exclude<Dof, 'rz'> => dof !== 'rz');

type Range = [number, number];
const ordered = (a: number, b: number): Range => a <= b ? [a, b] : [b, a];
const within = (value: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, value));
const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** The travel the design states for a slide itself, or null when it states none. */
function statedTravel(mate: Mate): { range: Range; basis: TravelBasis } | null {
  const limits = mate.limits?.translationMm, drive = mate.drive?.translationMm;
  return limits ? { range: limits, basis: 'limits' } : drive ? { range: drive, basis: 'drive' } : null;
}

/** Every slide of the assembly that can stand in more than one place, read from where things are now. */
export function travelsOf(assembly: AssemblyDocument, rebuilt?: Rebuilt): Travel[] {
  if (!assembly.mates.some(mate => slideDofs(mate).length)) return [];
  // A follower is stepped on its own here, so its coupling is set aside for the sweep.
  const free = { ...assembly, mates: assembly.mates.map(({ coupling: _coupling, ...mate }) => mate) };
  const sweep = jointSweep(free), still = sweep.at(new Map());
  const slides = sweep.links.flatMap(link => {
    const mate = assembly.mates.find(item => item.id === link.mate.id)!;
    const pinion = mate.coupling && assembly.mates.find(item => item.id === mate.coupling!.mateId);
    // A pinion held static holds its racks.
    if (pinion?.motion === 'static') return [];
    const turn = pinion && (pinion.limits?.rotationRad ?? pinion.drive?.rotationRad);
    const moves = new Set(movedBy(sweep.tree, link));
    return slideDofs(mate).map(dof => {
      const current = link.values[dof];
      const moved = sweep.at(new Map([[mate.id, { ...link.values, [dof]: current + 1 }]]));
      const step = new Vector3().setFromMatrixPosition(moved.get(link.childId)!).sub(new Vector3().setFromMatrixPosition(still.get(link.childId)!));
      const staysOn = (): Range => {
        // A part still being built has no size to stay on, so it is left where it was made.
        if ([link.parentId, link.childId].some(id => !partExtent(partOf(assembly, id), rebuilt))) return [0, 0];
        // As far as the middle of what slides stays on what it slides on, and where it was made.
        const direction = step.clone().normalize();
        const [low, high] = componentSpanAlong(assembly, link.parentId, direction, rebuilt);
        const middle = componentBounds(assembly, link.childId, rebuilt).getCenter(new Vector3()).dot(direction);
        return [Math.min(0, current + low - middle), Math.max(0, current + high - middle)];
      };
      // A slide the layout made stands where it is drawn unless a travel is stated for it.
      const own = statedTravel(mate) ?? (turn || (pinion && mate.metadata[MADE_BY_LAYOUT] !== undefined) ? null
        : { range: mate.metadata[MADE_BY_LAYOUT] !== undefined ? [0, 0] as Range : staysOn(), basis: 'face' as const });
      return { link, mate, dof, current, step, moves, pinion, turn, own, mmPer: mate.coupling ? coupledTravelMm(mate.coupling, 1) : 1 };
    });
  });

  /** How far a pinion turns: its own range, else as far as the travel stated for its racks takes it or, with
   * none stated, as far as all of them stay on. Racks of the layout alone stand where they are drawn. */
  const turnOf = (pinion: Mate): Range => {
    const racks = slides.filter(slide => slide.pinion === pinion);
    if (racks[0]!.turn) return racks[0]!.turn;
    const turns = (stated: boolean) => racks.flatMap(({ own, mmPer }) => own && (own.basis !== 'face') === stated ? [ordered(own.range[0] / mmPer, own.range[1] / mmPer)] : []);
    const said = turns(true), kept = turns(false);
    if (said.length) return [Math.min(...said.map(([low]) => low)), Math.max(...said.map(([, high]) => high))];
    return kept.length ? [Math.max(...kept.map(([low]) => low)), Math.min(...kept.map(([, high]) => high))] : [0, 0];
  };
  const name = (id: string) => assembly.instances.find(item => item.id === id)!.name;
  return slides.flatMap(({ link, mate, dof, current, step, moves, pinion, own, mmPer }): Travel[] => {
    const range = pinion ? turnOf(pinion) : own!.range;
    const limits = mate.limits?.translationMm ?? [-Infinity, Infinity] as const;
    const [from, to] = ordered(range[0] * mmPer, range[1] * mmPer).map(value => within(value, limits)) as Range;
    if (same(from, to) && same(from, current)) return [];
    const basisAt = (end: number) => own && (!pinion || own.range.some(value => same(value, end))) ? own.basis : 'pinion';
    return [{
      mateId: mate.id, name: mate.name, dof, step, current, from, to, basis: { from: basisAt(from), to: basisAt(to) },
      mover: { id: pinion?.id ?? `${mate.id} ${dof}`, mmPer, range }, baseId: link.parentId, baseName: name(link.parentId), moves,
    }];
  });
}

/** The slides that bear on what a joint has to give: those that move some of `parts` and leave the others, where `parts`
 * are what the joint's place goes with, all it carries and the ends of the cables across it. */
export const bearingOn = (travels: readonly Travel[], parts: readonly string[]): Travel[] =>
  travels.filter(({ moves }) => parts.some(id => moves.has(id)) && !parts.every(id => moves.has(id)));

/** Where one slide stands in the worst case. */
export interface SlidePosition {
  mateId: string;
  name: string;
  /** Which way a planar mate slid; null for a slide along its own axis. */
  axis: 'X' | 'Y' | null;
  /** The mate's value, mm from where it was made. */
  valueMm: number;
  /** Whether that is an end of its travel. */
  atEnd: boolean;
  basis: TravelBasis;
  baseName: string;
  /** Whether only some places along the travel were tried, so that a place between them could be worse. */
  sampled: boolean;
}

/** How far everything named has been carried by the slides, mm. */
export type Shift = (id: string) => Vector3;
export const unshifted: Shift = () => new Vector3();

/** The most combinations of positions tried. */
const MOST_TRIED = 4096;
export const tooManySlides = (jointName: string): string =>
  `Too many slides bear on ${jointName} to try every combination of their travels, so what it has to give is not worked out.`;
export const HOLD_SLIDES = 'Set the slides that stay put while it turns to Static.';

/** `run` with the slides where `score` of its result is largest, or null where there are too many combinations
 * to try them all. Only the ends of each travel are tried, which is exact for a score convex in the shift.
 * With `between`, for one that is not, so are that many places spaced between them and where it was made. */
export function atWorst<T>(travels: readonly Travel[], run: (shift: Shift) => T, score: (result: T) => number, between = 0): { result: T; at: SlidePosition[] } | null {
  const movers = [...new Set(travels.map(travel => travel.mover.id))].map(id => {
    const moved = travels.filter(travel => travel.mover.id === id), [low, high] = moved[0]!.mover.range;
    const made = low <= 0 && high >= 0 ? 0 : null;
    const places = [
      ...between && made !== null ? [made] : [], low, high,
      // A rack that stops at its own limit before the pinion does bends the path there.
      ...moved.flatMap(travel => [travel.from / travel.mover.mmPer, travel.to / travel.mover.mmPer]).filter(value => value > low && value < high),
      ...Array.from({ length: between }, (_, i) => low + (high - low) * (i + 1) / (between + 1)),
    ];
    return { id, made, places: places.filter((value, i) => !places.slice(0, i).some(other => same(other, value))) };
  });
  if (movers.reduce((product, { places }) => product * places.length, 1) > MOST_TRIED) return null;

  const valueOf = (travel: Travel, values: readonly number[]) =>
    within(values[movers.findIndex(mover => mover.id === travel.mover.id)]! * travel.mover.mmPer, [travel.from, travel.to]);
  const tried = (values: number[]) => {
    const result = run(id => travels.reduce((sum, travel) =>
      travel.moves.has(id) ? sum.addScaledVector(travel.step, valueOf(travel, values) - travel.current) : sum, new Vector3()));
    return { values, result, score: score(result) };
  };
  let worst = tried(movers.map(mover => mover.places[0]!));
  const walk = (values: number[]) => {
    if (values.length < movers.length) { for (const value of movers[values.length]!.places) walk([...values, value]); return; }
    const next = tried(values);
    if (next.score > worst.score + 1e-9) worst = next;
  };
  if (movers.length) walk([]);

  const elsewhere = (i: number, value: number) => tried(worst.values.map((was, n) => n === i ? value : was));
  // A slide that changes nothing is left where it was made.
  movers.forEach(({ made }, i) => {
    if (made === null) return;
    const left = elsewhere(i, made);
    if (left.score >= worst.score - 1e-9) worst = left;
  });
  // Only the slides that the figure rests on are named.
  const named = new Set(movers.filter(({ made, places }, i) => [...made === null ? [] : [made], ...places].some(value => !same(elsewhere(i, value).score, worst.score))).map(mover => mover.id));
  const at = travels.filter(travel => named.has(travel.mover.id)).map((travel): SlidePosition => {
    const valueMm = valueOf(travel, worst.values), atTo = same(valueMm, travel.to);
    return {
      mateId: travel.mateId, name: travel.name, axis: travel.dof === 'tx' ? 'X' : travel.dof === 'ty' ? 'Y' : null, valueMm,
      atEnd: atTo || same(valueMm, travel.from), basis: atTo ? travel.basis.to : travel.basis.from, baseName: travel.baseName, sampled: between > 0,
    };
  });
  return { result: worst.result, at };
}

const ends: Record<TravelBasis, (baseName: string) => string> = {
  limits: () => 'at the end of its travel limit',
  drive: () => 'at the end of its stated travel',
  pinion: () => 'as far as its pinion turns',
  face: base => `no travel limit is set, so as far as it stays on ${base}`,
};
const reasonOf = ({ atEnd, basis, baseName, sampled }: SlidePosition): string =>
  `${atEnd ? ends[basis](baseName) : `between the ends of its travel${basis === 'face' ? ', with no travel limit set' : ''}`}${sampled ? '; the worst of the places tried' : ''}`;

/** Where the slides stand in the worst case, in words: "Slider 1 at −300 mm (at the end of its travel limit)". */
export function positionText(at: readonly SlidePosition[], units: Units): string {
  const mates = [...new Set(at.map(item => item.mateId))];
  return mates.map(id => {
    const mine = at.filter(item => item.mateId === id), reasons = new Set(mine.map(reasonOf));
    const places = mine.map(item => `${item.axis ? `${item.axis} ` : ''}${units.text('length', Math.round(item.valueMm * 10) / 10)}${reasons.size > 1 ? ` (${reasonOf(item)})` : ''}`);
    return `${mine[0]!.name} at ${places.join(', ')}${reasons.size > 1 ? '' : ` (${reasonOf(mine[0]!)})`}`;
  }).join(' and ');
}
