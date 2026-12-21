/* The simulated forearms in data/sample-arms.json, and each as something to photograph: what lies on
 * the sheet, where the phone stood and the two pen dots. None is a real person. The data file is
 * written by scripts/generate_sample_arms.py, which names its sources. */

import data from '../../../data/sample-arms.json' with { type: 'json' };
import type { AroundArm, BodyPointKind } from '../../precision/documents';
import type { Pixel } from '../photo/camera';
import { PAGES } from '../photo/layout';
import { aroundOval, dotPlaces, render, seenAt, sizeAt, type RenderedPhoto, type Rgb, type Shot, type TestObject } from '../photo/scene';

export interface SampleShot { elevationDegrees: number; azimuthDegrees: number; rollDegrees: number; distanceMm: number; slidMm: number[] }

export interface SampleArm {
  id: string;
  name: string;
  /** Whose percentiles the length and girth are. */
  sex: 'female' | 'male';
  side: 'left' | 'right';
  lengthPercentile: number;
  girthPercentile: number;
  forearmLengthMm: number;
  /** From the wrist crease to the tip of the middle finger, and across the knuckles. */
  handLengthMm: number;
  handBreadthMm: number;
  wristCircumferenceMm: number;
  forearmCircumferenceMm: number;
  bodyMassKg: number;
  forearmMassKg: number;
  handMassKg: number;
  /** Oval sections from the fingertips toward the elbow, from the wrist crease. */
  stations: { atMm: number; halfWidthMm: number; halfDepthMm: number }[];
  points: { kind: BodyPointKind; name: string; distanceMm: number; around: AroundArm }[];
  photo: {
    paper: 'a3' | 'tabloid';
    skin: { name: string; rgb: number[] };
    table: { name: string; rgb: number[] };
    dotsAtMm: number[];
    wristOnSheetMm: number[];
    turnDegrees: number;
    lensK1: number;
    seed: number;
    shots: SampleShot[];
  };
}

export const SAMPLE_ARMS = data.arms as unknown as SampleArm[];

export const sampleArm = (id: string): SampleArm | undefined => SAMPLE_ARMS.find(arm => arm.id === id);

/** The printed sheet of a sample measures what it should. */
export const SAMPLE_BAR_MM = 100;

/** A phone's photo, at the size the app's tests use. */
const FRAME = { width: 2016, height: 1512, focalPx: 1480 };
/** What the simulated phone shows while it is aimed: small enough to draw several a second, and plenty to find the squares. */
export const AIMING = { width: 800, height: 600 };

export function sampleObject(arm: SampleArm): TestObject {
  const { photo } = arm;
  const stations = arm.stations.map(({ atMm, halfWidthMm, halfDepthMm }) => ({ atMm, halfWidth: halfWidthMm, halfDepth: halfDepthMm }));
  return {
    stations,
    fromMm: stations[0]!.atMm, toMm: stations.at(-1)!.atMm,
    wristOnSheet: photo.wristOnSheetMm as [number, number],
    turnDegrees: photo.turnDegrees,
    dotsAtMm: photo.dotsAtMm as [number, number],
    skin: photo.skin.rgb as Rgb,
  };
}

export const sampleShots = ({ photo }: SampleArm): Shot[] => photo.shots.map(shot => ({
  ...FRAME, k1: photo.lensK1,
  elevation: shot.elevationDegrees, azimuth: shot.azimuthDegrees, roll: shot.rollDegrees, distanceMm: shot.distanceMm,
  slid: shot.slidMm as [number, number],
}));

const surroundings = ({ photo }: SampleArm) => ({ page: PAGES[photo.paper], table: photo.table.rgb as Rgb });

/** One of the arm's three photos: from above, then from each side. */
export const samplePhoto = (arm: SampleArm, index: number): RenderedPhoto =>
  render(sampleObject(arm), sampleShots(arm)[index]!, { seed: arm.photo.seed * 3 + index, ...surroundings(arm) });

/** Where a phone is held: the part of a shot that changes as it moves. */
export type Pose = Required<Pick<Shot, 'elevation' | 'azimuth' | 'roll' | 'distanceMm'>>;

/** What the same phone shows while it is aimed from a pose. */
export function sampleLook(arm: SampleArm, pose: Pose): RenderedPhoto {
  return render(sampleObject(arm), {
    ...pose, ...AIMING, focalPx: FRAME.focalPx * AIMING.width / FRAME.width, k1: arm.photo.lensK1,
  }, { samples: 1, seed: arm.photo.seed, ...surroundings(arm) });
}

/** Where a person would click the two dots in one photo: each a pixel or two off. */
export function sampleDots(arm: SampleArm, index: number): [Pixel, Pixel] {
  const object = sampleObject(arm), shot = sampleShots(arm)[index]!;
  return dotPlaces(object, shot.slid).map((place, dot): Pixel => {
    const [u, v] = seenAt(shot, place);
    return [u + (index % 2 ? 1.5 : -1), v + (dot ? 1 : -1.5)];
  }) as [Pixel, Pixel];
}

/** The arm in a few words, for a title or a list. */
export const sampleTitle = (arm: SampleArm): string => `Sample arm ${arm.id.slice(4)}: ${arm.name}`;

/** The arm's true width and way round at a distance from the wrist crease. */
export function trueSize(arm: SampleArm, atMm: number): { widthMm: number; depthMm: number; circumferenceMm: number } {
  const { halfWidth, halfDepth } = sizeAt(sampleObject(arm), atMm);
  return { widthMm: 2 * halfWidth, depthMm: 2 * halfDepth, circumferenceMm: aroundOval(halfWidth, halfDepth) };
}
