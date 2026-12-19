/* Whether a heat-set insert stays in, a blind rivet holds, a die spring is pressed too far and a jaw coupling
 * takes its torque, at the project's required safety factor. A rivet, spring and coupling are judged by their
 * cited figures; an insert's pull-out is an estimate from the part it is pressed into, since no standard rates
 * one. See docs/standard-parts.md. */
import { Euler, Vector3 } from 'three';
import type { CheckEntry, NeedId, ShowTarget } from '../checks/types';
import { faceKey } from '../kernel/references';
import { isFittingHole, resolvePart, type AssemblyDocument, type AssemblyInstance, type FittingHoleStandard, type FittingReference, type InsertReference, type RivetReference, type SpringReference, type CouplingReference, type PartDocument } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { Units } from '../units/units';
import type { LibraryItem } from './catalog';
import { JOINT, type JointMemory } from './fasteners';
import { couplingMaxSpeedRpm, fittingOfItemId, insertSize, rivetSize, spiderRating, springSize } from './fittingStandards';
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

export function insertShearOutN({ thread, lengthMm }: Pick<InsertReference, 'thread' | 'lengthMm'>, shearMpa: number): number | undefined {
  const size = insertSize(thread, lengthMm);
  return size && INSERT_BEARING_SHARE * Math.PI * size.outerMm * size.lengthMm * shearMpa;
}
export const insertPullOutN = (insert: Pick<InsertReference, 'thread' | 'lengthMm'>, yieldMpa: number): number | undefined =>
  insertShearOutN(insert, shearYield.share * yieldMpa);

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
const row = (base: Row, judged: Judgement, from = ''): CheckEntry => ({
  ...base, ...judged, why: [judged.why, from].filter(Boolean).join(' '), needs: judged.figures ? ['safety-factor'] as NeedId[] : [],
});
const unjudged = (base: Row, why: string, fix: string): CheckEntry => ({ ...base, state: 'not-checked', why, fix, needs: [] });

const holesOfMemory = (instance: AssemblyInstance) => (instance.metadata[JOINT] as unknown as JointMemory | undefined)?.holes ?? [];

/** The first hole a placed part remembers that is still there, with what it is made for. */
function hostHole(assembly: AssemblyDocument, instance: AssemblyInstance, component: FittingHoleStandard['component']) {
  for (const { instanceId, ref } of holesOfMemory(instance)) {
    const host = assembly.instances.find(item => item.id === instanceId);
    if (!host || ref.kind !== 'hole') continue;
    const part = resolvePart(assembly, host.reference), feature = part.features.find(item => item.id === ref.featureId);
    if (feature?.kind === 'hole' && feature.standard?.component === component) return { part, host, standard: feature.standard as FittingHoleStandard };
  }
  return undefined;
}

/** Whether a placed insert, rivet or spring is still the one its hole is made for. */
function suitsHole(part: FittingReference, hole: FittingHoleStandard): boolean {
  switch (part.component) {
    case 'insert': return hole.component === 'insert' && hole.thread === part.thread && hole.lengthMm === part.lengthMm;
    case 'rivet': return hole.component === 'rivet' && hole.diameterMm === part.diameterMm && hole.strengthClass === part.strengthClass
      && (hole.lengthMm === null || hole.lengthMm === part.lengthMm);
    case 'spring': return hole.component === 'spring' && hole.series === part.series && hole.holeMm === part.holeMm && hole.lengthMm === part.lengthMm;
    case 'coupling': return false;
  }
}

/** The torque of a motor whose shaft is on the line of a coupling, the most it can put through it. */
function motorTorque(assembly: AssemblyDocument, coupling: AssemblyInstance, library: LibraryView): { torqueNm: number; name: string } | undefined {
  const axisOf = (instance: AssemblyInstance) => new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));
  const axis = axisOf(coupling), at = new Vector3(...coupling.positionMm);
  for (const instance of assembly.instances) {
    const item = itemFor(resolvePart(assembly, instance.reference), library);
    const torque = item?.category === 'motor' ? item.ratings.find(rating => rating.quantity === 'torqueNm')?.limit : undefined;
    if (torque === undefined || Math.abs(axisOf(instance).dot(axis)) < 1 - 1e-6) continue;
    const offset = new Vector3(...instance.positionMm).sub(at);
    if (offset.addScaledVector(axis, -offset.dot(axis)).length() <= 0.5) return { torqueNm: torque, name: instance.name };
  }
  return undefined;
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
      return found ? { shearN: found.load.shearN } : { reason: unread || analysis?.unsized.find(entry => entry.screws.some(screw => screw.instance.id === id))?.reason || 'what it holds could not be worked out' };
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
      const host = hostHole(document, instance, reference.component);
      for (const held of holesOfMemory(instance)) if (held.ref.kind === 'hole') judged.add(`${held.instanceId}/${held.ref.featureId}`);
      // A hole changed since its part was placed is now made for another size.
      if (host && !suitsHole(reference, host.standard)) {
        entries.push({
          ...base, source: { insert: INSERT_SOURCE, rivet: RIVET_SOURCE, spring: SPRING_SOURCE }[reference.component], state: 'fail', needs: [],
          why: `The hole in ${host.host.name} is now made for ${referenceName(host.standard)}, not for ${instance.name}.`,
          fix: `Remove ${instance.name}, then add fasteners again.`,
        });
        continue;
      }
      const check = host?.standard.check;
      const stated = reference.component === 'rivet' ? instance.demand?.shearN : instance.demand?.axialN;
      const onHole = check && ('shearN' in check ? check.shearN : check.axialN);
      let loadN = stated ?? (onHole || undefined), from = stated !== undefined ? 'The load is the one stated on the part.' : loadN !== undefined ? `The load is the one stated on the hole in ${host!.host.name}.` : '';
      let reason = '';
      if (loadN === undefined && reference.component === 'rivet') {
        const worked = weighed(instance.id);
        if ('reason' in worked) reason = worked.reason!;
        else {
          loadN = worked.shearN;
          from = 'The load is worked out from the design: the weight of what it holds, taken all as shear. Forces that hold a part against turning are not counted.';
        }
      }
      if (reference.component === 'insert') {
        const source = { ...base, source: INSERT_SOURCE };
        const strength = check && 'strengthMpa' in check && check.strengthMpa !== undefined ? { mpa: check.strengthMpa, from: 'As stated' } : host ? partYield(host.part) : undefined;
        const result = judgeInsert({ units, factor: asked, insert: reference, loadN: loadN ?? 0, own: strength });
        entries.push(result ? row(source, result, from) : unjudged(source, 'No load is stated that would pull it out.', `${onPart}, on the placed insert, or on its hole.`));
      } else if (reference.component === 'rivet') {
        const source = { ...base, source: RIVET_SOURCE };
        const result = judgeRivet({ units, factor: asked, rivet: reference, loadN: loadN ?? 0 });
        entries.push(result ? row(source, result, from) : unjudged(source, reason ? `The load on it could not be worked out: ${reason.replace(/\.$/, '')}.` : 'No load is on it.', `${onPart}, on the placed rivet, or on its hole.`));
      } else {
        const source = { ...base, source: SPRING_SOURCE };
        const result = judgeSpring({ units, factor: asked, spring: reference, loadN: loadN ?? 0 });
        entries.push(result ? row(source, result, from) : unjudged(source, 'No force is stated that presses on it.', `${onPart}, on the placed spring, or on its hole.`));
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
      const strength = 'strengthMpa' in check && check.strengthMpa !== undefined ? { mpa: check.strengthMpa, from: 'As stated' } : partYield(part);
      const [result, source] = reference.component === 'insert' ? [judgeInsert({ units, factor, insert: reference, loadN, own: strength }), INSERT_SOURCE]
        : reference.component === 'rivet' ? [judgeRivet({ units, factor, rivet: reference, loadN }), RIVET_SOURCE]
          : [judgeSpring({ units, factor, spring: reference, loadN }), SPRING_SOURCE];
      if (result) entries.push(row({ ...base, source }, result));
    }
  }
  return entries;
}

/** A length for a rivet a hole names without one: what it is judged by does not depend on it. */
const itemLength = (standard: { diameterMm: number }): number => rivetSize(standard.diameterMm)!.grips[0].lengthMm;
