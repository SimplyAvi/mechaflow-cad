/// <reference types="node" />
/* What the person wears, as the view draws it (WornLayer.ts).
 * Intent: a bug fixed with this test. The arm assist's sixth video closes the everyday activities while "Put on a coat"
 * plays and turns the person to the front straight away. The parts worn standing were drawn only some time after the
 * bar closed, so a turn made before then framed the coat's parts, the arm back and out, and the view was left too small
 * for the names the video points at next. The parts are simulated arm 12's on its wearer, as that video draws them. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Box3, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { carriedBy } from '../measure/arm/dayToDay';
import { everydayPose, prepareEveryday } from '../measure/arm/everyday';
import { drawArm, inputsOf, savedOf, withSimulatedArm } from '../measure/arm/progress';
import { armDesign } from '../measure/arm/standard';
import { wearerOf } from '../measure/arm/wearer';
import { wornArm } from '../measure/arm/worn';
import { SAMPLE_ARMS } from '../measure/sample/arms';
import { newAssembly } from '../precision/documents';
import { activitiesFor } from './activities';
import { bodySurface } from './bodySurface';
import { parseBodySkin } from './lifelike/body';
import { personBrief, withPerson } from './person';
import { WornLayer } from './WornLayer';
import type { WornPart } from './wornShapes';

const bytes = readFileSync(resolve(process.cwd(), 'public/body/skin.bin'));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const SAFETY = 2;

const drawn = drawArm(withSimulatedArm(withPerson(newAssembly('Arm 12'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), SAMPLE_ARMS.find(arm => arm.id === 'arm-12')!), SAFETY);
const design = armDesign(inputsOf(drawn, SAFETY)!), wearer = wearerOf(drawn, drawn.measuredReference!)!;
const standing = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design, wearer, surface: bodySurface(skin, wearer.posed) }).parts;
const prep = prepareEveryday({ skin, wearer, parts: standing, linerMm: design.forearmCuff.settings.gapMm, carriedKg: carriedBy(design.budget.totalKg).kg });
/** Half way through putting on a coat, the arm as far back and out as it goes. */
const coat = everydayPose(prep, activitiesFor('left').find(activity => activity.id === 'coat')!, 0.5).parts;

/** The corners of the box round every point of the parts, mm. */
const reach = (parts: readonly WornPart[]) => {
  const box = new Box3();
  for (const part of parts) for (const { mesh } of part.shapes) for (let i = 0; i < mesh.positions.length; i += 3) box.expandByPoint(new Vector3(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]));
  return [...box.min.toArray(), ...box.max.toArray()];
};

afterEach(() => document.body.replaceChildren());

describe('what the person wears, drawn in the view', () => {
  it('draws the parts worn standing as soon as an activity’s parts give way to them, for a fit of the view made straight after', () => {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const layer = new WornLayer(canvas, () => {});
    const design = { parts: () => standing, named: true };
    layer.set(design, skin);
    layer.set({ parts: () => coat, named: false, follow: true }, skin);
    layer.set(design, skin);
    const fitted = [...layer.bounds.min.toArray(), ...layer.bounds.max.toArray()];
    // The layer keeps its points as 32-bit floats, which hold a millimetre figure of this size to well under 0.01 mm.
    reach(standing).forEach((mm, i) => expect(fitted[i]).toBeCloseTo(mm, 2));
    layer.dispose();
  });
});
