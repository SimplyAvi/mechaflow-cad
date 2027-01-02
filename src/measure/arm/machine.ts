/* The machine of the arm assist standard, drawn from a person's sizes the way src/test/lightArm.ts draws the 5 kg arm study by
 * hand: an upper arm and a forearm level at the shoulder's height, the forearm cuff's place on the forearm, a palm hook at the
 * hand's centre, two motors at the back each winding a cable round its drum: the shoulder's over a guide pulley onto a sector
 * at the shoulder, the elbow's in a sheath across the shoulder and along the upper arm, then onto a sector at the elbow.
 * It is only drawing: every figure the standard reads off it comes from the layout, load and mass code already in the app.
 * See docs/arm-assist-standard.md. */
import { armSideOf } from '../../body/sides';
import { HEIGHT_OF } from '../../body/proportions';
import { itemById, type LibraryItem } from '../../library/catalog';
import { personArm, SEGMENTS } from '../../library/lifting';
import { setMotorDrive } from '../../library/motorTorque';
import { insertItem } from '../../library/part';
import { standardItem } from '../../library/standards';
import { materialById } from '../../layout/hollow';
import { addBox, addCable, addLink, addPoint, ropeOf, updateCable, updateFitting, updatePoint, updateStandIn, windBy } from '../../layout/edit';
import { layoutOf, pointOf, standInOf } from '../../layout/geometry';
import { mountOn } from '../../layout/mounts';
import { editDocument } from '../../precision/documentFile';
import { newAssembly, type AssemblyDocument, type MeasuredReference, type PersonBrief } from '../../precision/documents';
import { withReference } from '../reference';

/** The motor and the reduction one joint is driven through. */
export interface MotorChoice { itemId: string; ratio: number }

/** What the machine is made of. A standard part of the library, so its figures are the library's. */
export const ARM_CABLE_ITEM = 'cable-amsteel-blue-1-8';
/** A tube the links are drawn as until the lightest walls are found: aluminium, 25 mm across the upper arm and 22 mm the
 * forearm. The study's 32 and 28 mm stood too far out for a coat sleeve to go over the bar on its cuff. */
export const TUBES = { upper: { outerMm: 25, wallMm: 3 }, fore: { outerMm: 22, wallMm: 3 } } as const;
export const LINK_MATERIAL_ID = 'mat-aluminum-6061-t6';
/** The pulleys, mm across, and the drums each motor winds on: the study's, but the shoulder's and the elbow's are sectors
 * each cable ends on, the shoulder's 120 mm across so the largest arm's shoulder motor holds it with the library's motors. */
export const PULLEYS = { shoulderMm: 120, elbowMm: 100, guideMm: 40 } as const;
export const DRUM_MM = 50;
/** The elbow cable's sheath, from its end on the back frame across the shoulder and along the upper arm to its stop on the
 * upper arm's bar, this far before the elbow: the elbow's pulley and the room the cable takes to climb onto it. A cable in a
 * sheath turns nothing the sheath crosses, since the sheath bears what the cable pulls; where it bends, the cable rubs it.
 * Its friction is a guide's, e^-μθ over each bend, μ from the push-pull cable Grosu et al. measured for powered orthoses
 * (Front. Robot. AI 2018, 5:105): 40% of the pull passed at 720° of bend, μ = ln(2.5)/4π. */
export const SHEATH = { friction: 0.073, stopBeforeElbowMm: PULLEYS.elbowMm / 2 + 30 } as const;
/** Where the shoulder cable is tied on its sector, mm from the shoulder and degrees above the arm's line: in front, above,
 * just past the rim, so the cable comes over the sector's top onto its front and lifts the arm with the sector's radius.
 * Tied below the line, the sector's rim would reach 60 mm down the arm, into the upper arm's cuff where a coat sleeve goes
 * round it; tied here the sector and the tie end 46 mm down it, above where the cuff starts for a person 1750 mm tall.
 * With the arm raised forward past about 128°, the cable leaves the sector and pulls on the tie in a straight line, still
 * as far from the shoulder as the rim or further up to 160°. */
export const SECTOR_END = { mm: PULLEYS.shoulderMm / 2 + 3, aboveDeg: 50 } as const;
/** Where the elbow cable is tied on the elbow's sector, which turns with the forearm, mm from the elbow and degrees below the
 * forearm's line: in front, below, just past the rim, so the cable stays on the sector to the elbow's full bend. Tied on
 * the forearm beyond the sector, the cable would need a block there clear of the hand assist as the forearm turns,
 * standing it and the forearm's bar out from the arm. */
export const ELBOW_END = { mm: PULLEYS.elbowMm / 2 + 3, belowDeg: 30 } as const;
/** The study's hardware beyond the person's size, kg: the elbow joint, and the hand end the palm hook hangs from. */
export const HARDWARE_KG = { elbow: 0.125, handEnd: 0.135 } as const;
/** The guard over the elbow's hinge, mm: two flat plates of aluminium sheet on the hinge's pin, between the upper arm's
 * fork and the forearm's bar, so a finger cannot get between the bars where, bent fully, they close to a gap that crushes
 * it. Each is a quarter of a disc `reachMm` out from the pin, and a strip past its own bar to `stripMm` from the bar's
 * middle line: the upper arm's quarter from its bar toward the way the forearm bends, the forearm's from its bar toward the
 * upper arm, so between them they fill the angle between the bars at every bend. They pass each other `gapMm` apart, too
 * close for a fingertip.
 * docs/arm-assist-standard.md, design decision 13, gives the reasons. */
export const ELBOW_GUARD = { reachMm: 100, plateMm: 1.5, gapMm: 1.5, stripMm: TUBES.upper.outerMm / 2 + 2, materialId: LINK_MATERIAL_ID } as const;
/** The elbow hinge's pin across, mm: the guard's plates, its sleeve and its shim are drilled for it. */
export const HINGE_PIN_MM = 12;
/** What holds each of the elbow guard's plates to its own bar, so the plate turns with that bar and keeps its place along
 * the hinge's pin, mm. The upper arm's plate stands off the fork's outer cheek, clear of what turns with the forearm under
 * it, and by at least `leastStandMm`: an aluminium sleeve on the pin fills that space, and beside it a pillar `upperAtMm`
 * along the bar from the pin takes the plate's screw. The pillar's M3 stud, `studMm` long, is screwed into the cheek, which
 * is as thick, so it ends at the cheek's inner face. The forearm bar's hinge boss rests on the forearm's plate, or on a shim
 * where the bar stands further out, and a screw `foreAtMm` along the forearm bar from the pin holds the plate to the boss.
 * Both screws are countersunk, so each head is flush with its plate's face toward the other plate, which passes it `gapMm`
 * away. The upper one reaches 4.5 mm past its plate, so at the least stand it ends 1.5 mm short of the cheek: nothing comes
 * through the cheek into the elbow's sector, which turns 1 mm inside it. The mass budget counts the sleeve, and the pillar
 * as solid, `mostStandMm` long, rounded up from the 13.8 mm the longest of the six simulated arms needs so that it takes in
 * the stud too, and the shim `mostShimMm` thick, rounded up from the 1.8 mm the thickest of them needs.
 * docs/arm-assist-standard.md, design decision 13, gives the reasons. */
export const GUARD_FIXING = {
  sleeveAcrossMm: 16, pillarAcrossMm: 7, shimAcrossMm: 28, studMm: 3, upperAtMm: 13.5, foreAtMm: 10.5, leastStandMm: 6, mostStandMm: 15, mostShimMm: 2,
  screws: { upper: 'screw~countersunk~M3x0.5~6~A2-70', fore: 'screw~countersunk~M3x0.5~8~A2-70' },
} as const;
/** What the two plates and what holds them weigh, kg: the screws at the library's mass. */
export function elbowGuardKg(): number {
  const { reachMm, plateMm, stripMm, materialId } = ELBOW_GUARD;
  const { sleeveAcrossMm, pillarAcrossMm, shimAcrossMm, mostStandMm, mostShimMm, screws } = GUARD_FIXING;
  const ring = (outerMm: number, boreMm: number) => Math.PI / 4 * (outerMm * outerMm - boreMm * boreMm);
  const platesMm3 = 2 * (Math.PI * reachMm * reachMm / 4 + reachMm * stripMm) * plateMm;
  const spacersMm3 = (ring(sleeveAcrossMm, HINGE_PIN_MM) + ring(pillarAcrossMm, 0)) * mostStandMm + ring(shimAcrossMm, HINGE_PIN_MM) * mostShimMm;
  const screwsKg = [screws.upper, screws.fore].reduce((sum, itemId) => {
    const g = standardItem(itemId)?.mass?.g;
    if (g === undefined) throw Error(`The parts library has no mass for ${itemId}`);
    return sum + g / 1000;
  }, 0);
  return (platesMm3 + spacersMm3) * 1e-9 * (materialById(materialId)?.densityKgM3 ?? 2700) + screwsKg;
}
/** The elbow guard the machine holds, or null where it was drawn without one. */
export const guardOf = (machine: AssemblyDocument, ids: MachineIds): typeof ELBOW_GUARD | null =>
  ids.elbowGuardBox && standInOf(layoutOf(machine), ids.elbowGuardBox) ? ELBOW_GUARD : null;
/** Which drawing of the standard's machine this is, kept with each drawn design: raise it whenever the same sizes would
 * draw a different machine, as moving the elbow's drum above the shoulder, giving the forearm cuff its ring bearing,
 * bringing the back unit forward, ending the forearm cuff short of the elbow, guarding the elbow's hinge, tying the
 * shoulder cable above the arm's line, weighing what holds the guard's plates, beginning the upper arm cuff where the
 * guard's plate ends, bringing the shoulder's drum below the head and standing the back frame nearer a shorter person's
 * shoulder did, so a design drawn by an earlier one reads as needing to be drawn again instead of keeping the old machine. */
export const MACHINE_DRAWING = 11;
/** Where the back frame stands from the shoulder for a person `BACK_FOR_MM` tall or taller, mm (x back, z up). The elbow's drum is above the shoulder under the
 * shoulder's drum, not the study's 250 mm below it, where the elbow and forearm go reaching behind the back. Everything
 * stands 80 to 90 mm behind the shoulder, not the study's 120 to 200 mm, in front of a mattress the person lies back on,
 * which is 121 mm behind it. The shoulder's drum is 250 mm above the shoulder: with its flange and its motor it reaches
 * 280 mm, under the top of the head, which is 318 mm above the shoulder of a person 1750 mm tall: anything above the
 * head meets a car's roof first as the person gets in. It is no lower because its motor is then nearer the forearm
 * brought up to comb the hair. `hinge` is where the elbow cable's sheath starts. The guide pulley's axle is as high as
 * the shoulder sector's top, so the shoulder cable comes off it onto the sector's top. */
export const BACK = {
  elbowDrum: [-80, 0, 130], hinge: [-90, 0, 30], shoulderDrum: [-80, 0, 250], guide: [-90, 0, PULLEYS.shoulderMm / 2],
} as const;
const BACK_FOR_MM = 1750;
/** The shortest person the frame comes nearer the shoulder for, mm: the shortest its places were read for, on six simulated
 * arms. A shorter person gets these places, and the bed was not read for them: their mattress is nearer than the frame
 * clears. The frame could follow them only to the share of a person about 1030 mm tall, where the guide pulley would
 * reach the shoulder's sector. */
const BACK_NEAREST_FOR_MM = 1400;
/** Where the back frame stands from the shoulder for a person this tall, mm. A shorter person's back is less deep behind
 * the shoulder in the share they are shorter, and the mattress they lie back on that much nearer: 107.9 mm behind it at
 * 1550 mm, where the elbow drum's flange and the guide pulley's rim, 110 mm behind at `BACK`'s places, would be in it. The
 * drums, pulleys and motors are the same for everyone, so for them the frame stands nearer the shoulder in that share, to
 * the whole millimetre, and no further back for a taller person, whose back is deeper than the frame needs. Heights are
 * kept: the guide pulley's axle stays as high as the shoulder sector's top, so the shoulder cable still comes off it onto
 * the sector's top. */
export function backFor(heightMm: number): Record<keyof typeof BACK, [number, number, number]> {
  const nearer = Math.min(1, Math.max(heightMm, BACK_NEAREST_FOR_MM) / BACK_FOR_MM);
  const place = ([behind, across, up]: readonly [number, number, number]): [number, number, number] => [Math.round(behind * nearer), across, up];
  return { elbowDrum: place(BACK.elbowDrum), hinge: place(BACK.hinge), shoulderDrum: place(BACK.shoulderDrum), guide: place(BACK.guide) };
}
/** Whether the back frame stands at `BACK`'s own places for a person this tall: at `BACK_FOR_MM` or taller, and from
 * 1740.3 mm, where the nearer places still round to the same whole millimetres. */
const standsAtBack = (heightMm: number): boolean => {
  const now = backFor(heightMm);
  return (Object.keys(BACK) as (keyof typeof BACK)[]).every(place => now[place][0] === BACK[place][0]);
};
/** Whether the machine `drawing` drew for a person this tall is the one drawn now. Drawing 11 moved the back frame where
 * `backFor` stands it nearer the shoulder than `BACK` and changed nothing else, so drawing 10's machine for a person whose
 * frame stands at `BACK`'s places still stands: their design keeps its layout, moved by hand or not, and its export.
 * Comparing the number with 11 stops the type check at the next drawing, which changes the machine for more people and has
 * to drop or redraw this exception. */
export const drawnAsNow = (drawing: number | undefined, heightMm: number): boolean =>
  drawing === MACHINE_DRAWING || (MACHINE_DRAWING === 11 && drawing === 10 && standsAtBack(heightMm));
/** The forearm bar holds the forearm cuff this far along the forearm, as a share of it: where the study tied the elbow cable,
 * 120 mm of a 248 mm forearm. */
export const ANCHOR_SHARE = 0.48;

/** The sides of the pulleys a cable passes, as a pulley on the cable keyed `cable:pulley`: true is the far side. */
export type Sides = Readonly<Record<string, boolean>>;
export type Walls = Readonly<{ upper: number; fore: number; hand: number }>;
/** The pulleys the machine is drawn with, by their part in it. */
export const PULLEY_KEYS = ['elbow:elbow', 'shoulder:guide', 'shoulder:shoulder'] as const;
// The shoulder cable goes round the far side of its sector, over the top and the front, the side the drawing settles on.
const DRAWN_SIDES: Sides = { 'elbow:elbow': false, 'shoulder:guide': false, 'shoulder:shoulder': true };

export interface MachineInputs {
  reference: MeasuredReference;
  person: PersonBrief;
  shoulderMotor: MotorChoice;
  elbowMotor: MotorChoice;
  /** What each cuff weighs, kg, held as an allowance where it rides. */
  cuffKg: { upper: number; fore: number };
  /** What the device's joints beside the arm's own weigh, kg, held as an allowance where each rides: the forearm bar's ring
   * bearing round the forearm cuff. */
  bearingsKg?: { forearm?: number };
  /** The wall of each link's tube, mm, and the side each pulley is passed: what the standard chose, drawn again. */
  walls?: Walls;
  sides?: Sides;
  /** A design to draw the machine into, with no machine in it already: the machine of a new design when left out. */
  base?: AssemblyDocument;
}

/** The ids of what the machine is drawn from, which the standard finds again in a design by these. */
export interface MachineIds {
  shoulder: string; elbow: string; anchor: string; hook: string;
  upperLink: string; foreLink: string; handLink: string;
  /** Where the elbow cable's sheath stops on the upper arm, the upper arm's bar from there to the elbow, the sector the
   * shoulder cable ends on and its end, and the elbow's. A machine drawn before drawing 4 has none of them. */
  sheathStop?: string; upperEndLink?: string; sectorLink?: string; sectorEnd?: string; elbowSectorLink?: string; elbowEnd?: string;
  elbowDrum: string; shoulderDrum: string; hinge: string; guide: string;
  elbowCable: string; shoulderCable: string;
  elbowMotor: string; shoulderMotor: string;
  elbowBox: string; handBox: string; upperCuffBox: string; foreCuffBox: string;
  /** The elbow guard's plates, held as an allowance at the elbow. A machine drawn before drawing 6 has none. */
  elbowGuardBox?: string;
}

export interface Sizes {
  /** mm: the shoulder's height, the upper arm, the forearm to the forearm cuff's place and past it to the palm hook. */
  shoulderZMm: number; upperMm: number; foreMm: number; anchorMm: number; hookMm: number; handCentreMm: number;
}

/** The person's arm laid out: the upper arm, forearm and hand from the lengths the lift is worked with, so the machine and the load
 * on it are one arm. The hook is at the hand's centre, as the load is. */
export function sizesOf(reference: MeasuredReference, person: Pick<PersonBrief, 'heightMm'>): Sizes {
  const arm = personArm(reference, person.heightMm / 1000);
  const length = (name: 'upper arm' | 'forearm' | 'hand') => arm.segments.find(segment => segment.name === name)!.lengthM * 1000;
  const foreMm = Math.round(length('forearm')), handCentreMm = Math.round(SEGMENTS.hand.centre * length('hand'));
  const anchorMm = Math.round(foreMm * ANCHOR_SHARE);
  return {
    shoulderZMm: Math.round(HEIGHT_OF.shoulder * person.heightMm), upperMm: Math.round(length('upper arm')), foreMm, anchorMm,
    hookMm: foreMm - anchorMm + handCentreMm, handCentreMm,
  };
}

/** A cable's mass for each metre, kg, from the weight its library entry states ("7.4 g per metre"). */
export function ropeKgPerMetre(item: LibraryItem): number | null {
  const grams = Number(/([\d.]+)\s*g per metre/.exec(item.facts?.find(([name]) => name === 'Weight')?.[1] ?? '')?.[1]);
  return Number.isFinite(grams) && grams > 0 ? grams / 1000 : null;
}

const at = (origin: readonly number[], offset: readonly number[]): [number, number, number] => [origin[0]! + offset[0]!, origin[1]! + offset[1]!, origin[2]! + offset[2]!];

/** The person's arm as a machine, drawn level at the shoulder's height with the arm out straight, and motors chosen for each joint. */
export function drawMachine(inputs: MachineInputs): { assembly: AssemblyDocument; ids: MachineIds; sizes: Sizes } {
  const { reference, person } = inputs, sizes = sizesOf(reference, person);
  const shoulderAt: [number, number, number] = [0, 0, sizes.shoulderZMm];
  const sides = { ...DRAWN_SIDES, ...inputs.sides };
  let a = inputs.base ?? withReference(editDocument(newAssembly(`Arm assist, ${armSideOf(person) ?? 'right'} arm`), draft => { draft.person = person; }), reference);

  // The upper arm's bar is two links in line: to the sheath's stop, and on to the elbow.
  const upper = addLink(a, { atMm: shoulderAt }, { atMm: [sizes.upperMm - SHEATH.stopBeforeElbowMm, 0, shoulderAt[2]] });
  const upperEnd = addLink(upper.assembly, { pointId: upper.toId }, { atMm: [sizes.upperMm, 0, shoulderAt[2]] });
  const lower = addLink(upperEnd.assembly, { pointId: upperEnd.toId }, { atMm: [sizes.upperMm + sizes.anchorMm, 0, shoulderAt[2]] });
  const hand = addLink(lower.assembly, { pointId: lower.toId }, { atMm: [sizes.upperMm + sizes.anchorMm + sizes.hookMm, 0, shoulderAt[2]] });
  const shoulder = layoutOf(upper.assembly).points[0]!.id, sheathStop = upper.toId, elbow = upperEnd.toId, anchor = lower.toId, hook = hand.toId;
  // The shoulder's sector turns with the upper arm about the shoulder, the elbow's with the forearm about the elbow; each
  // cable is tied on its own.
  const tiedAt = (mm: number, aboveDeg: number, fromMm: number): [number, number, number] => {
    const turn = aboveDeg * Math.PI / 180;
    return [fromMm + mm * Math.cos(turn), 0, shoulderAt[2] + mm * Math.sin(turn)];
  };
  const sector = addLink(hand.assembly, { pointId: shoulder }, { atMm: tiedAt(SECTOR_END.mm, SECTOR_END.aboveDeg, 0) });
  const elbowSector = addLink(sector.assembly, { pointId: elbow }, { atMm: tiedAt(ELBOW_END.mm, -ELBOW_END.belowDeg, sizes.upperMm) });
  const sectorEnd = sector.toId, elbowEnd = elbowSector.toId;
  a = elbowSector.assembly;
  a = updatePoint(updatePoint(updatePoint(updatePoint(a, shoulder, { name: 'Shoulder' }), elbow, { name: 'Elbow' }), anchor, { joint: null, name: 'Forearm cuff' }), hook, { name: 'Palm hook' });
  a = updatePoint(updatePoint(updatePoint(a, sheathStop, { joint: null, name: 'Sheath stop' }), sectorEnd, { joint: null, name: 'Shoulder cable end' }), elbowEnd, { joint: null, name: 'Elbow cable end' });
  const upperTube = { outerMm: TUBES.upper.outerMm, wallMm: inputs.walls?.upper ?? TUBES.upper.wallMm };
  const names: [string, string][] = [[upper.standInId, 'Upper arm'], [upperEnd.standInId, 'Upper arm, sheath stop to elbow'], [lower.standInId, 'Forearm to its cuff'], [hand.standInId, 'Forearm frame to the palm hook']];
  for (const [id, name] of names) a = updateStandIn(a, id, { name, materialId: LINK_MATERIAL_ID, hollow: id === upper.standInId || id === upperEnd.standInId ? upperTube : { outerMm: TUBES.fore.outerMm, wallMm: (id === lower.standInId ? inputs.walls?.fore : inputs.walls?.hand) ?? TUBES.fore.wallMm } });
  a = updateStandIn(a, sector.standInId, { name: 'Shoulder sector', materialId: LINK_MATERIAL_ID, hollow: upperTube });
  a = updateStandIn(a, elbowSector.standInId, { name: 'Elbow sector', materialId: LINK_MATERIAL_ID, hollow: { outerMm: TUBES.fore.outerMm, wallMm: inputs.walls?.fore ?? TUBES.fore.wallMm } });

  const envelope = (assembly: AssemblyDocument, pointId: string, name: string, kg: number) => {
    const box = addBox(assembly, { pointId }, [2, 2, 2]);
    return { assembly: updateStandIn(box.assembly, box.standInId, { name, massKg: kg, allowance: true }), id: box.standInId };
  };
  const elbowBox = envelope(a, elbow, 'Elbow joint hardware', HARDWARE_KG.elbow);
  const guardBox = envelope(elbowBox.assembly, elbow, 'Elbow guard', elbowGuardKg());
  const handBox = envelope(guardBox.assembly, hook, 'Hand end', HARDWARE_KG.handEnd);
  const upperCuff = envelope(handBox.assembly, elbow, 'Upper arm cuff', inputs.cuffKg.upper);
  const foreCuff = envelope(upperCuff.assembly, anchor, 'Forearm cuff', inputs.cuffKg.fore);
  a = foreCuff.assembly;
  if (inputs.bearingsKg?.forearm) a = envelope(a, anchor, 'Forearm ring bearing', inputs.bearingsKg.forearm).assembly;

  const back = backFor(person.heightMm);
  const elbowDrum = addPoint(a, at(shoulderAt, back.elbowDrum), { fixed: true, name: 'Elbow drum' });
  const hinge = addPoint(elbowDrum.assembly, at(shoulderAt, back.hinge), { fixed: true, name: 'Sheath end' });
  const shoulderDrum = addPoint(hinge.assembly, at(shoulderAt, back.shoulderDrum), { fixed: true, name: 'Shoulder drum' });
  const guide = addPoint(shoulderDrum.assembly, at(shoulderAt, back.guide), { fixed: true, name: 'Guide pulley' });

  const rope = itemById(ARM_CABLE_ITEM)!, ropeKg = ropeKgPerMetre(rope);
  // In its sheath the elbow cable passes through the shoulder's middle, so it turns nothing there.
  const elbowCable = addCable(guide.assembly, [elbowDrum.pointId, hinge.pointId, shoulder, sheathStop, elbow, elbowEnd], 1);
  a = updateCable(elbowCable.assembly, elbowCable.cableId, { name: 'Elbow cable', rope: ropeOf(rope), kgPerMetre: ropeKg });
  for (const pointId of [hinge.pointId, shoulder, sheathStop]) a = updateFitting(a, elbowCable.cableId, pointId, { kind: 'guide', friction: SHEATH.friction });
  a = updateFitting(a, elbowCable.cableId, elbow, { diameterMm: PULLEYS.elbowMm, otherSide: sides['elbow:elbow'] });
  a = updateCable(a, elbowCable.cableId, { drive: windBy(elbow, DRUM_MM) });
  const shoulderCable = addCable(a, [shoulderDrum.pointId, guide.pointId, shoulder, sectorEnd], 1);
  a = updateCable(shoulderCable.assembly, shoulderCable.cableId, { name: 'Shoulder cable', rope: ropeOf(rope), kgPerMetre: ropeKg });
  a = updateFitting(a, shoulderCable.cableId, guide.pointId, { diameterMm: PULLEYS.guideMm, efficiency: 0.96, otherSide: sides['shoulder:guide'] });
  a = updateFitting(a, shoulderCable.cableId, shoulder, { diameterMm: PULLEYS.shoulderMm, otherSide: sides['shoulder:shoulder'] });
  a = updateCable(a, shoulderCable.cableId, { drive: windBy(shoulder, DRUM_MM) });

  const motors = {} as Record<'elbow' | 'shoulder', string>;
  for (const [name, pointId, choice] of [['elbow', elbow, inputs.elbowMotor], ['shoulder', shoulder, inputs.shoulderMotor]] as const) {
    a = insertItem(a, choice.itemId);
    const id = a.instances.at(-1)!.id;
    a = setMotorDrive(mountOn(a, id, pointId, true), id, { mateId: '', gearRatio: choice.ratio, efficiency: 0.9, checked: null });
    motors[name] = id;
  }
  const ids: MachineIds = {
    shoulder, elbow, anchor, hook, upperLink: upper.standInId, foreLink: lower.standInId, handLink: hand.standInId,
    sheathStop, upperEndLink: upperEnd.standInId, sectorLink: sector.standInId, sectorEnd, elbowSectorLink: elbowSector.standInId, elbowEnd,
    elbowDrum: elbowDrum.pointId, shoulderDrum: shoulderDrum.pointId, hinge: hinge.pointId, guide: guide.pointId,
    elbowCable: elbowCable.cableId, shoulderCable: shoulderCable.cableId, elbowMotor: motors.elbow, shoulderMotor: motors.shoulder,
    elbowBox: elbowBox.id, handBox: handBox.id, upperCuffBox: upperCuff.id, foreCuffBox: foreCuff.id, elbowGuardBox: guardBox.id,
  };
  return { assembly: a, ids, sizes };
}

export const pointAt = (assembly: AssemblyDocument, pointId: string) => pointOf(layoutOf(assembly), pointId);
