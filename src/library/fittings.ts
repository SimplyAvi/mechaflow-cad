/* Whether a heat-set insert stays in, a blind rivet holds, a die spring is pressed too far and a jaw coupling
 * takes its torque, at the project's required safety factor. A rivet, spring and coupling are judged by their
 * cited figures; an insert's pull-out is an estimate from the part it is pressed into, since no standard rates
 * one. See docs/standard-parts.md. */
import { Euler, Vector3 } from 'three';
import type { CheckEntry, NeedId, ShowTarget } from '../checks/types';
import { faceKey } from '../kernel/references';
import { isFittingHole, isInsertHole, resolvePart, type AssemblyDocument, type AssemblyInstance, type InsertHoleStandard, type InsertReference, type RivetReference, type SpringReference, type CouplingReference, type PartDocument } from '../precision/documents';
import { solidFeature, type Rebuilt } from '../precision/partSolid';
import type { Units } from '../units/units';
import type { LibraryItem } from './catalog';
import { listed } from './bolts';
import { dowelRuns, holeKey, holesOf, holeStandard, JOINT, LINE_TOLERANCE_MM, rivetMisfit, shankReaches, stacks, type Hole, type JointMemory } from './fasteners';
import { couplingMaxSpeedRpm, fittingOfItemId, insertSize, rivetGrip, rivetGrips, rivetSize, spiderRating, springSize } from './fittingStandards';
import { holeAlong, lineThrough } from './pinJoints';
import { judge, partYield, type Judgement, type Strength } from './shaftCheck';
import { shearYield } from './shaftStandards';
import { analyzeFasteners, type FastenerAnalysis } from './sizing';
import { followsStandard, referenceName } from './standards';
import { itemFor, type LibraryView } from './view';

export const INSERT_SOURCE = 'Estimated pull-out: the part shearing round the insert, half its outer surface bearing, shear yield 0.577 of tensile (von Mises)';
export const RIVET_SOURCE = 'ISO 15977 least shear load of the rivet';
export const SPRING_SOURCE = 'ISO 10243 spring rate and the maker\'s deflection limits';
export const COUPLING_SOURCE = 'The maker\'s nominal torque of the spider';
/** The share of an insert's outer surface taken to bear, since its knurls and grooves do not all fill. */
const INSERT_BEARING_SHARE = 0.5;
/** A spring longer than this many times its hole can buckle if nothing guides it. */
const SLENDER = 3.5;

export function insertPullOutN({ thread, lengthMm }: Pick<InsertReference, 'thread' | 'lengthMm'>, yieldMpa: number): number | undefined {
  const size = insertSize(thread, lengthMm);
  return size && INSERT_BEARING_SHARE * Math.PI * size.outerMm * size.lengthMm * shearYield.share * yieldMpa;
}
/** The yield strength an insert's pull-out is judged by: the one stated on its hole, else the part's own. */
export const insertStrength = (part: PartDocument, hole: InsertHoleStandard): Strength | undefined =>
  hole.check?.strengthMpa !== undefined ? { mpa: hole.check.strengthMpa, from: 'As stated' } : partYield(part);

export function judgeInsert({ units, factor, insert, loadN, own }: { units: Units; factor: number; insert: Pick<InsertReference, 'thread' | 'lengthMm'>; loadN: number; own: Strength | undefined }): Judgement | undefined {
  if (!(loadN > 0) || !insertSize(insert.thread, insert.lengthMm)) return undefined;
  if (!own) return { state: 'not-checked', why: 'The part it is pressed into has no yield strength, so its pull-out is not judged. Give the part a material, or state its strength.' };
  const result = judge(units, 'force', loadN, factor, [{ name: 'Pull-out', limit: insertPullOutN(insert, own.mpa)!, note: `${own.from}, ${units.text('stress', own.mpa)} yield` }], null, { holds: 'The insert holds', fails: 'The insert pulls out' });
  return {
    ...result,
    ...result.state === 'fail' && { fix: 'Use a longer or larger insert, a stronger material, or lower the load. A screw right through to a nut holds more than any insert.' },
    ...result.state === 'pass' && { caution: 'An estimate: the real pull-out depends on how well the insert is pressed in, and on the print\'s walls and infill.' },
  };
}

export function judgeRivet({ units, factor, rivet, loadN }: { units: Units; factor: number; rivet: Pick<RivetReference, 'diameterMm' | 'strengthClass'>; loadN: number }): Judgement | undefined {
  const size = rivetSize(rivet.diameterMm);
  if (!(loadN > 0) || !size) return undefined;
  const result = judge(units, 'force', loadN, factor, [{ name: 'Rivet shear', limit: size.shearN[rivet.strengthClass], note: `Class ${rivet.strengthClass}, one shear plane` }], null, { holds: 'The rivet holds', fails: 'The rivet shears' });
  return {
    ...result,
    ...result.state === 'fail' && { fix: 'Use a larger rivet or class H, add rivets, or lower the load.' },
    ...result.state === 'pass' && { caution: 'Only one shear plane is counted. Tearing and crushing of the parts round the rivet are not checked.' },
  };
}

export function judgeSpring({ units, factor, spring, loadN }: { units: Units; factor: number; spring: Omit<SpringReference, 'component'>; loadN: number }): Judgement | undefined {
  const size = springSize(spring);
  if (!(loadN > 0) || !size) return undefined;
  const pressed = loadN / size.rateNmm, length = (mm: number) => units.text('length', mm);
  const result = judge(units, 'force', loadN, factor, [{ name: 'Most deflection', limit: size.rateNmm * size.maxMm, note: `${length(size.maxMm)} at ${size.rateNmm} N/mm` }], null,
    { holds: `Pressed ${length(pressed)} of its ${length(size.lengthMm)}, the spring holds`, fails: `The spring would be pressed ${length(pressed)}, past what it takes` });
  const notes = [
    pressed > size.longLifeMm ? `Past ${length(size.longLifeMm)} the maker gives it a shorter life.` : '',
    size.lengthMm / size.holeMm > SLENDER ? 'A spring this long for its width can buckle: guide it on a rod.' : '',
  ].filter(Boolean).join(' ');
  return {
    ...result,
    ...result.state === 'fail' && { fix: 'Use a heavier series, a longer or wider spring, add springs, or lower the load.' },
    ...result.state === 'pass' && notes && { caution: notes },
  };
}

export function judgeCoupling({ units, factor, coupling, torqueNm }: { units: Units; factor: number; coupling: Pick<CouplingReference, 'sizeMm' | 'spider'>; torqueNm: number }): Judgement | undefined {
  const rating = spiderRating(coupling.spider, coupling.sizeMm);
  if (!(torqueNm > 0) || !rating) return undefined;
  const result = judge(units, 'torque', torqueNm, factor, [{ name: 'Spider', limit: rating.nominalNm, note: `${coupling.spider} spider, nominal torque` }], null, { holds: 'The coupling takes it', fails: 'The coupling is overloaded' });
  return {
    ...result,
    ...result.state === 'fail' && { fix: 'Use a larger coupling or a harder spider, or lower the torque.' },
    ...result.state === 'pass' && { caution: `Shock and reversing loads are not counted; the coupling’s maker adds a service factor for them. It turns at ${couplingMaxSpeedRpm.toLocaleString('en-US')} rpm at most, and whether its clamps hold these shafts is not checked.` },
  };
}

/* The checks of a design */

export interface FittingInput {
  document: AssemblyDocument | PartDocument;
  /** The custom parts holes are looked for in, with the component each is, when it is placed. */
  parts: readonly { part: PartDocument; instanceId: string | null }[];
  library: LibraryView;
  units: Units;
  factor: number;
  rebuilt?: Rebuilt;
}

type Row = Pick<CheckEntry, 'id' | 'title' | 'show' | 'components' | 'source'>;
const row = (base: Row, judged: Judgement, from = '', usesPayload = false): CheckEntry => ({
  ...base, ...judged, why: [judged.why, from].filter(Boolean).join(' '),
  needs: judged.state === 'not-checked' ? [] : ['safety-factor', ...usesPayload ? ['payload' as const] : []] as NeedId[],
});
const unjudged = (base: Row, why: string, fix: string): CheckEntry => ({ ...base, state: 'not-checked', why, fix, needs: [] });

type Seated = Exclude<ReturnType<typeof fittingOfItemId>, CouplingReference | undefined>;

/** The holes a placed part sits in: those it remembers from Add fasteners, or else, for one placed by hand, those where
 * it stands. An insert and a spring sit in one hole made for such a part; a rivet goes through every hole of its stack. */
function holesHeld(assembly: AssemblyDocument, instance: AssemblyInstance, reference: Seated, rebuilt: Rebuilt | undefined): JointMemory['holes'] {
  const memory = instance.metadata[JOINT] as Partial<JointMemory> | undefined;
  if (Array.isArray(memory?.holes)) return memory.holes;
  // A stack read before every part is built could be missing a hole.
  if (assembly.instances.some(item => {
    const part = resolvePart(assembly, item.reference);
    return part.features.some(feature => feature.kind === 'hole') && !solidFeature(part, rebuilt);
  })) return [];
  const { component, lengthMm } = reference, along = lineThrough(stacks(assembly, rebuilt), instance);
  const reached = along.filter(({ low, high }) => component === 'spring' ? shankReaches(lengthMm, -high, -low) : shankReaches(lengthMm, low, high));
  if (component === 'rivet') return dowelRuns(along.map(({ span }) => span)).filter(run => reached.some(({ span }) => run.includes(span))).flat();
  const off = ({ low, high }: (typeof reached)[number]) => Math.abs(component === 'spring' ? low : high);
  return reached.filter(({ span }) => span.standard?.component === component).sort((a, b) => off(a) - off(b)).slice(0, 1).map(({ span }) => span);
}

/** A hole a placed part went in or through: the component it is in, the hole as it is now and, once its part is built,
 * where it lies along the placed part. Each is there only while it still is in the design. */
interface HeldHole { host?: AssemblyInstance; part?: PartDocument; hole?: Pick<Hole, 'diameterMm' | 'standard'>; span?: ReturnType<typeof holeAlong> }

function heldHoles(assembly: AssemblyDocument, instance: AssemblyInstance, holes: JointMemory['holes'], rebuilt: Rebuilt | undefined): HeldHole[] {
  return holes.map(({ instanceId, ref }): HeldHole => {
    const host = assembly.instances.find(item => item.id === instanceId);
    if (!host) return {};
    const part = resolvePart(assembly, host.reference), wall = holesOf(part, rebuilt).find(hole => holeKey(hole.ref) === holeKey(ref));
    if (solidFeature(part, rebuilt)) return { host, part, ...wall && { hole: wall, span: holeAlong(instance, host, wall) } };
    // A hole feature is there before the part is built again, which its walls are not.
    const feature = ref.kind === 'hole' ? part.features.find(item => item.id === ref.featureId) : undefined;
    return { host, part, hole: feature?.kind === 'hole' ? { diameterMm: feature.diameterMm, standard: holeStandard(feature) } : wall };
  });
}

const mm = (value: number) => `${Number(value.toFixed(2))} mm`;

/** Why a placed part does not suit the purpose and size of one hole it was placed in, to read after "The hole in Base". */
function purposeMisfit(name: string, reference: Seated, hole: Pick<Hole, 'diameterMm' | 'standard'>): string | undefined {
  if (reference.component === 'rivet') return rivetMisfit(reference, hole);
  const { standard } = hole;
  const suits = reference.component === 'insert'
    ? standard?.component === 'insert' && standard.thread === reference.thread && standard.lengthMm === reference.lengthMm
    : standard?.component === 'spring' && standard.series === reference.series && standard.holeMm === reference.holeMm && standard.lengthMm === reference.lengthMm;
  return suits ? undefined : `is made for ${standard ? referenceName(standard) : 'no standard part'}, not for ${name}`;
}

/** Why a placed part cannot do its job in one hole as it lies now, to read after "The hole in Base". */
function placeMisfit(name: string, reference: Seated, { low, high, open, aligned }: NonNullable<HeldHole['span']>): string | undefined {
  if (!aligned) return `is not in line with ${name}`;
  if (reference.component === 'rivet') return open?.blind ? `has a floor, so ${name} cannot set its tail behind the parts` : undefined;
  if (reference.component === 'spring' && !open?.blind) return `goes right through, so ${name} has nothing to sit on`;
  if (open?.blind && open.mouth === -1) return `opens the other way from ${name}`;
  if (reference.component === 'insert' && high - low < reference.lengthMm - 1e-6) return `is ${mm(high - low)} deep, less than ${name} is long`;
  return Math.abs(reference.component === 'insert' ? high : low) > LINE_TOLERANCE_MM ? `does not have ${name} at its ${reference.component === 'insert' ? 'mouth' : 'floor'}` : undefined;
}

/** What no longer agrees between a placed insert, rivet or spring and the holes it was placed in. */
function holeMisfits(name: string, reference: Seated, held: HeldHole[]): string[] {
  const misfits = held.flatMap(({ host, hole, span }) => {
    if (!host) return [`A part ${name} was placed in is no longer in the design.`];
    if (!hole) return [`The hole ${name} was placed in is no longer in ${host.name}.`];
    const misfit = purposeMisfit(name, reference, hole) ?? (span && placeMisfit(name, reference, span));
    return misfit ? [`The hole in ${host.name} ${misfit}.`] : [];
  });
  const spans = held.flatMap(({ span }) => span ?? []);
  if (misfits.length || reference.component !== 'rivet' || !spans.length || spans.length < held.length) return misfits;
  const top = Math.max(...spans.map(span => span.high)), thickMm = top - Math.min(...spans.map(span => span.low));
  if (!rivetGrips(reference.diameterMm, reference.lengthMm, thickMm)) {
    const { fromMm, toMm } = rivetGrip(reference.diameterMm, reference.lengthMm)!;
    return [`${name} does not grip the ${mm(thickMm)} it goes through: it grips ${fromMm} to ${mm(toMm)}.`];
  }
  return Math.abs(top) > LINE_TOLERANCE_MM ? [`The head of ${name} is not on the face of the parts it joins.`] : [];
}

/** The largest load stated on any of the holes, with the component it is in. */
function statedOnHoles(held: HeldHole[]): { loadN: number; hostName: string } | undefined {
  return held.flatMap(({ host, hole }) => {
    const check = isFittingHole(hole?.standard) ? hole.standard.check : undefined, loadN = check ? 'shearN' in check ? check.shearN : check.axialN : 0;
    return host && loadN > 0 ? [{ loadN, hostName: host.name }] : [];
  }).sort((a, b) => b.loadN - a.loadN)[0];
}

/** The most torque a motor whose shaft is on the line of a coupling can put through it, whichever motor that is. */
function motorTorque(assembly: AssemblyDocument, coupling: AssemblyInstance, library: LibraryView): { torqueNm: number; name: string } | undefined {
  const axisOf = (instance: AssemblyInstance) => new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));
  const axis = axisOf(coupling), at = new Vector3(...coupling.positionMm);
  return assembly.instances.flatMap(instance => {
    const item = itemFor(resolvePart(assembly, instance.reference), library);
    const torqueNm = item?.category === 'motor' ? item.ratings.find(rating => rating.quantity === 'torqueNm')?.limit : undefined;
    if (torqueNm === undefined || Math.abs(axisOf(instance).dot(axis)) < 1 - 1e-6) return [];
    const offset = new Vector3(...instance.positionMm).sub(at);
    return offset.addScaledVector(axis, -offset.dot(axis)).length() <= 0.5 ? [{ torqueNm, name: instance.name }] : [];
  }).sort((a, b) => b.torqueNm - a.torqueNm)[0];
}

/** A row for each placed insert, rivet, spring and coupling, and for each load stated on a hole made for one that
 * has none placed. */
export function fittingRows({ document, parts, library, units, factor, rebuilt }: FittingInput): CheckEntry[] {
  const entries: CheckEntry[] = [], judged = new Set<string>();
  if (document.kind === 'assembly') {
    let analysis: FastenerAnalysis | undefined, unread = '';
    /** The weight a rivet holds, worked out as a pin's is. */
    const weighed = (id: string) => {
      if (!analysis && !unread) {
        try {
          analysis = analyzeFasteners(document, rebuilt, library, 'rivet');
        } catch (cause) {
          unread = cause instanceof Error ? cause.message : String(cause);
        }
      }
      const found = analysis?.sized.find(entry => entry.joint.screws.some(screw => screw.instance.id === id));
      return found ? { load: found.load, carried: found.carried } : { reason: unread || analysis?.unsized.find(entry => entry.screws.some(screw => screw.instance.id === id))?.reason || 'what it holds could not be worked out' };
    };
    for (const instance of document.instances) {
      const item: LibraryItem | undefined = itemFor(resolvePart(document, instance.reference), library);
      const reference = item && fittingOfItemId(item.itemId);
      if (!reference) continue;
      const base: Row = { id: `fitting:${instance.id}`, title: instance.name, show: { kind: 'component', instanceId: instance.id } as ShowTarget, components: [instance.id], source: '' };
      const asked = Math.max(factor, instance.demand?.safetyFactor ?? 0);
      const onPart = 'State it under Standard parts, Check';
      if (reference.component === 'coupling') {
        const motor = instance.demand?.torqueNm === undefined ? motorTorque(document, instance, library) : undefined;
        const torqueNm = instance.demand?.torqueNm ?? motor?.torqueNm ?? 0;
        const result = judgeCoupling({ units, factor: asked, coupling: reference, torqueNm });
        const source = { ...base, source: COUPLING_SOURCE };
        entries.push(result ? row(source, result, motor ? `The torque is the most ${motor.name}, on its line, gives.` : 'The torque is the one stated on the coupling.')
          : unjudged(source, 'No torque is stated for it, and no motor is on its line.', `${onPart}, on the placed coupling.`));
        continue;
      }
      const holes = holesHeld(document, instance, reference, rebuilt);
      for (const { instanceId, ref } of holes) if (ref.kind === 'hole') judged.add(`${instanceId}/${ref.featureId}`);
      const held = heldHoles(document, instance, holes, rebuilt), misfits = holeMisfits(instance.name, reference, held);
      if (misfits.length) {
        entries.push({
          ...base, source: { insert: INSERT_SOURCE, rivet: RIVET_SOURCE, spring: SPRING_SOURCE }[reference.component], state: 'fail', needs: [],
          why: units.prose([...new Set(misfits)].join(' ')), fix: `Put the holes and parts back as they were, or remove ${instance.name}, then add fasteners again.`,
        });
        continue;
      }
      const noHole = held.length ? '' : `No hole made for ${instance.name} is found where it stands, or it is still being built.`;
      const stated = reference.component === 'rivet' ? instance.demand?.shearN : instance.demand?.axialN, onHole = statedOnHoles(held);
      let loadN = stated ?? onHole?.loadN, from = stated !== undefined ? 'The load is the one stated on the part.' : onHole ? `The load is the one stated on the hole in ${onHole.hostName}.` : '';
      if (reference.component === 'insert') {
        const source = { ...base, source: INSERT_SOURCE }, [seat] = held;
        if (!seat) {
          entries.push(unjudged(source, `${noHole} What it would pull out of is not known.`, `Move ${instance.name} into a hole made for it, or remove it and add fasteners.`));
          continue;
        }
        const strength = seat.part && isInsertHole(seat.hole?.standard) ? insertStrength(seat.part, seat.hole.standard) : undefined;
        const result = judgeInsert({ units, factor: asked, insert: reference, loadN: loadN ?? 0, own: strength });
        entries.push(result ? row(source, result, from) : unjudged(source, 'No load is stated that would pull it out.', `${onPart}, on the placed insert, or on its hole.`));
      } else if (reference.component === 'rivet') {
        const source = { ...base, source: RIVET_SOURCE }, stateIt = `${onPart}, on the placed rivet, or on its hole.`;
        let reason = '', unweighed = '', usesPayload = false;
        if (loadN === undefined) {
          const worked = weighed(instance.id);
          if ('reason' in worked) reason = `The load on it could not be worked out: ${worked.reason!.replace(/\.$/, '')}.`;
          else {
            const { load, carried } = worked;
            loadN = load.shearN;
            usesPayload = Boolean(load.payload);
            unweighed = listed(load.unweighed);
            const floor = unweighed ? `Left out, mass unknown: ${unweighed}, so the load is only a floor.` : '';
            if (!(loadN > 0)) reason = floor;
            from = [
              `The load is worked out from the design: the weight of what ${load.weighed.length > 1 || carried.length > 1 ? 'these rivets hold' : 'it holds'}${load.payload ? ` and the ${load.payload.text} payload` : ''}, taken all as shear.`,
              floor, 'Forces that hold a part against turning are not counted.',
            ].filter(Boolean).join(' ');
          }
        }
        const result = judgeRivet({ units, factor: asked, rivet: reference, loadN: loadN ?? 0 });
        const weigh = `Give ${unweighed} a material, or state the load across this rivet in Standard parts, so the whole load is known.`;
        if (!result) entries.push(unjudged(source, [noHole, reason || 'No load is on it.'].filter(Boolean).join(' '), unweighed ? weigh : stateIt));
        else entries.push(row(source, unweighed && result.state === 'pass' ? { ...result, state: 'not-checked', fix: weigh } : result, [noHole, from].filter(Boolean).join(' '), usesPayload));
      } else {
        const source = { ...base, source: SPRING_SOURCE };
        const result = judgeSpring({ units, factor: asked, spring: reference, loadN: loadN ?? 0 });
        entries.push(result ? row(source, result, [noHole, from].filter(Boolean).join(' ')) : unjudged(source, [noHole, 'No force is stated that presses on it.'].filter(Boolean).join(' '), `${onPart}, on the placed spring, or on its hole.`));
      }
    }
  }
  for (const { part, instanceId } of parts) {
    for (const feature of part.features) {
      if (feature.kind !== 'hole' || !isFittingHole(feature.standard) || !feature.standard.check || !followsStandard(feature.diameterMm, feature.standard)) continue;
      if (judged.has(`${instanceId}/${feature.id}`)) continue;
      const { standard } = feature, check = feature.standard.check;
      const loadN = 'shearN' in check ? check.shearN : check.axialN;
      const reference = standard.component === 'rivet' ? { ...standard, lengthMm: standard.lengthMm ?? itemLength(standard) } : standard;
      const base: Row = {
        id: `fitting-hole:${part.id}:${feature.id}`, title: `${part.name}, ${feature.name}: ${referenceName(standard)}`,
        show: { kind: 'face', partId: part.id, instanceId, faceKey: faceKey({ featureId: feature.id, face: 'wall' }) } as ShowTarget,
        components: instanceId ? [instanceId] : [], source: '',
      };
      const [result, source] = reference.component === 'insert' ? [judgeInsert({ units, factor, insert: reference, loadN, own: insertStrength(part, reference) }), INSERT_SOURCE]
        : reference.component === 'rivet' ? [judgeRivet({ units, factor, rivet: reference, loadN }), RIVET_SOURCE]
          : [judgeSpring({ units, factor, spring: reference, loadN }), SPRING_SOURCE];
      if (result) entries.push(row({ ...base, source }, result));
    }
  }
  return entries;
}

/** A length for a rivet a hole names without one: what it is judged by does not depend on it. */
const itemLength = (standard: { diameterMm: number }): number => rivetSize(standard.diameterMm)!.grips[0].lengthMm;
