/* Recipes turn a request into proposals made of real sketch and extrude features.
 * They are pure: they read a blank document and typed or stated values, and return
 * changes for the user to review. Nothing here applies or analyzes anything.
 *
 * Lengths are millimetres. Identities derive from the request's group id, so
 * rebuilding after an edit replaces the same records. */

import {
  identity, newPart, ORIGIN, referenceTo,
  type AssemblyChange, type AssemblyInstance, type CadDocument, type ConstraintKind,
  type PartChange, type PartDocument, type PartFeature, type Port, type Proposal, type ProposalParameter,
  type SketchFeature,
} from './documents';
import { itemById } from '../library/catalog';
import { placements, screwOfLength, washerFor } from '../library/fasteners';
import { holeSizes } from '../library/holeSizes';
import type { Vec3 } from './model';
import { forearmCuff, linerChoiceNames } from '../measure/cuff';
import { handAssistRecipe, springChoices } from '../measure/hand/parts';

export type RecipeId = 'mounting-plate' | 'motor-joint' | 'forearm-cuff' | 'hand-assist';
type Value = number | string;

/** A value the user chose: said in the request, or typed while reviewing. */
export interface Given { value: Value; basis: 'stated' | 'edited' }
export type GivenValues = Record<string, Given>;

export interface Recipe {
  id: RecipeId;
  version: number;
  label: string;
  summary: string;
  target: CadDocument['kind'];
  documentName: string;
  /** The values a request states. Anything it does not say is left to defaults. */
  read(prompt: string): Record<string, Value>;
  /** By name, the ends of the range `build` accepts for a force or torque, in newtons or newton-metres: a figure typed as
   * an end is shown in US customary is taken as that end. */
  limits?: Readonly<Record<string, readonly [number, number]>>;
  build(document: CadDocument, groupId: string, prompt: string | null, given: GivenValues): Proposal[];
}

/* Dimension data. These are geometry conventions, not strength ratings. */

/** Common NEMA stepper mounting faces. A given motor's datasheet wins. */
const motors: Record<string, {
  faceMm: number; boltSquareMm: number; boltHoleMm: number; pilotMm: number; shaftMm: number;
  /** The screw its face takes, and the library motor of that size. */
  screw: string; itemId: string;
  /** How deep the motor's own holes are tapped; null when the face has plain holes. */
  tappedMm: number | null;
}> = {
  'NEMA 17': { faceMm: 42.3, boltSquareMm: 31, boltHoleMm: 3.4, pilotMm: 22, shaftMm: 5, screw: 'M3', itemId: 'motor-nema17-17hs19-2004s1', tappedMm: 4.5 },
  'NEMA 23': { faceMm: 56.4, boltSquareMm: 47.14, boltHoleMm: 5.5, pilotMm: 38.1, shaftMm: 6.35, screw: 'M5', itemId: 'motor-nema23-23hs22-2804s', tappedMm: null },
};
const PILOT_CLEARANCE_MM = 0.5;
/** Room left above the screw heads that hold the motor, under the link. */
const HEAD_CLEARANCE_MM = 1;
const MAX_SIZE_MM = 10000;
/** Material left between a hole and an edge or another hole. */
const MIN_WALL_MM = 1;

/** The options of a value that is picked rather than measured. */
export const parameterChoices: Record<string, string[]> = {
  screw: ['M3', 'M4', 'M5', 'M6'],
  motor: Object.keys(motors),
  liner: Object.values(linerChoiceNames),
  spring: springChoices(),
};
export const choicesFor = (name: string): string[] | undefined => parameterChoices[name.split('.').at(-1)!];

const round = (value: number) => Math.round(value * 1000) / 1000;

/** Resolves each value of one proposal and remembers where it came from. */
function parameters(given: GivenValues) {
  const list: ProposalParameter[] = [];
  const take = (name: string, label: string, fallback: Value, unit: 'mm' | null): Value => {
    const chosen = given[name];
    const value = chosen?.value ?? fallback;
    list.push({ name, label, value, unit, basis: chosen?.basis ?? 'defaulted' });
    return value;
  };
  return {
    list,
    length(name: string, label: string, fallback: number, allowZero = false): number {
      const value = take(name, label, round(fallback), 'mm');
      if (typeof value !== 'number' || !Number.isFinite(value) || value > MAX_SIZE_MM || (allowZero ? value < 0 : value <= 0)) {
        throw Error(`${label} must be ${allowZero ? 'zero or more' : 'more than zero'} and at most ${MAX_SIZE_MM.toLocaleString('en-US')} mm.`);
      }
      return value;
    },
    choice(name: string, label: string, fallback: string): string {
      const value = String(take(name, label, fallback, null));
      if (!choicesFor(name)!.includes(value)) throw Error(`${label} must be one of ${choicesFor(name)!.join(', ')}.`);
      return value;
    },
  };
}

/** A sketch written as data, with the constraints that keep it what it is. */
function sketchBuilder(prefix: string, name: string, planeId: string) {
  const sketch: SketchFeature = { id: prefix, kind: 'sketch', name, planeId, points: [], entities: [], dimensions: [], constraints: [], metadata: {} };
  const id = (part: string) => `${prefix}/${part}`;
  const constrain = (kind: ConstraintKind, ...refs: string[]) => {
    sketch.constraints.push({ id: id(`c${sketch.constraints.length + 1}`), kind, refs });
  };
  const coordinates = (ref: string): [number, number] => ref === ORIGIN ? [0, 0] : sketch.points.find(point => point.id === ref)!.uv;
  const point = (key: string, u: number, v: number) => {
    sketch.points.push({ id: id(key), uv: [u, v] });
    if (u === 0 && v === 0) constrain('coincident', id(key), ORIGIN);
    return id(key);
  };
  /** Driving dimension that records the distance the points already have. */
  const distance = (start: string, end: string) => {
    const [a, b] = [coordinates(start), coordinates(end)];
    sketch.dimensions.push({ id: id(`d${sketch.dimensions.length + 1}`), kind: 'distance', start, end, valueMm: Math.hypot(b[0] - a[0], b[1] - a[1]) });
  };
  const diameter = (entityId: string, valueMm: number) => {
    sketch.dimensions.push({ id: id(`d${sketch.dimensions.length + 1}`), kind: 'diameter', entityId, valueMm });
  };
  const line = (key: string, start: string, end: string) => {
    sketch.entities.push({ id: id(key), kind: 'line', start, end });
    return id(key);
  };
  const arc = (key: string, start: string, end: string, center: string) => {
    sketch.entities.push({ id: id(key), kind: 'arc', start, end, center, clockwise: false });
    return id(key);
  };
  const circle = (key: string, center: string, radius: number) => {
    sketch.entities.push({ id: id(key), kind: 'circle', center, radius });
    return id(key);
  };
  /** A rectangle from (u, v), sized by a width and a height dimension. */
  const rectangle = (u: number, v: number, width: number, height: number) => {
    const corners = [point('p1', u, v), point('p2', u + width, v), point('p3', u + width, v + height), point('p4', u, v + height)];
    corners.forEach((start, i) => constrain(i % 2 ? 'vertical' : 'horizontal', line(`edge${i + 1}`, start, corners[(i + 1) % 4])));
    distance(corners[0], corners[1]);
    distance(corners[1], corners[2]);
    return corners;
  };
  /** Four equal holes on a rectangle, located from two points that are already fixed. */
  const holes = (u: number, v: number, pitchU: number, pitchV: number, holeMm: number, from: [string, string]) => {
    const centers = [point('h1', u, v), point('h2', u + pitchU, v), point('h3', u + pitchU, v + pitchV), point('h4', u, v + pitchV)];
    centers.forEach((center, i) => constrain(i % 2 ? 'vertical' : 'horizontal', center, centers[(i + 1) % 4]));
    distance(centers[0], centers[1]);
    distance(centers[1], centers[2]);
    distance(from[0], centers[0]);
    distance(from[1], centers[0]);
    const circles = centers.map((center, i) => circle(`hole${i + 1}`, center, holeMm / 2));
    diameter(circles[0], holeMm);
    circles.slice(1).forEach(other => constrain('equal', circles[0], other));
  };
  return { sketch, point, line, arc, circle, constrain, distance, diameter, rectangle, holes };
}

/** A sketch extruded into the one solid of a part, with its connection points. */
function solid(prefix: string, sketch: SketchFeature, depthMm: number, color: string, ports: { key: string; name: string; at: [number, number]; top: boolean }[]) {
  const extrude: PartFeature = { id: `${prefix}-extrude`, kind: 'extrude', name: 'Extrude', sketchId: sketch.id, depthMm, metadata: {} };
  return {
    features: [sketch, extrude] satisfies PartFeature[],
    body: { id: `${prefix}-body`, featureId: extrude.id, color },
    ports: ports.map(({ key, name, at, top }): Port => ({
      id: `${prefix}-${key}`, name, kind: 'mechanical',
      frame: { originMm: [at[0], at[1], top ? depthMm : 0] as Vec3, zAxis: [0, 0, 1], xAxis: [1, 0, 0] },
      face: { featureId: extrude.id, face: top ? 'end' : 'start' }, pins: [], metadata: {},
    })),
  };
}
type Solid = ReturnType<typeof solid>;

const partChanges = ({ features, body, ports }: Solid): PartChange[] => [
  ...features.map(after => ({ collection: 'features' as const, before: null, after })),
  { collection: 'body' as const, before: null, after: body },
  ...ports.map(after => ({ collection: 'ports' as const, before: null, after })),
];

/** A new part and one placement of it in the assembly. */
function component(prefix: string, part: PartDocument, shape: Solid, positionMm: Vec3, grounded: boolean): AssemblyChange[] {
  const snapshot: PartDocument = { ...part, features: shape.features, body: shape.body, ports: shape.ports };
  const instance: AssemblyInstance = {
    id: `${prefix}-instance`, name: part.name, reference: referenceTo(snapshot),
    positionMm, rotationRad: [0, 0, 0], grounded, metadata: {},
  };
  return [{ collection: 'parts', before: null, after: snapshot }, { collection: 'instances', before: null, after: instance }];
}

/** A blank part for an assembly to hold. Rebuilding gives it a new version. */
function blankPart(prefix: string, name: string): PartDocument {
  const part = newPart(name);
  part.id = `${prefix}-part`;
  part.definitionId = `${prefix}-definition`;
  part.versionId = identity();
  part.datumPlanes = part.datumPlanes.map(plane => ({ ...plane, id: `${prefix}-${plane.plane}` }));
  return part;
}

/* Reading a request. Only what is plainly said is taken. */

const toMm: Record<string, number> = { mm: 1, cm: 10, in: 25.4 };
const millimetres = (value: string, unit: string | undefined) => round(Number(value) * toMm[(unit ?? 'mm').toLowerCase()]);
const NUMBER = String.raw`(\d+(?:\.\d+)?)`;
const UNIT = String.raw`(mm|cm|in)`;

function readThickness(prompt: string): number | undefined {
  const match = new RegExp(`${NUMBER}\\s*${UNIT}\\s*thick`, 'i').exec(prompt)
    ?? new RegExp(`thickness\\s*(?:of\\s*)?${NUMBER}\\s*${UNIT}?\\b`, 'i').exec(prompt);
  return match ? millimetres(match[1], match[2]) : undefined;
}
const readScrew = (prompt: string): string | undefined => /\bM([3-6])\b/i.exec(prompt)?.[0].toUpperCase();

const defined = (values: Record<string, Value | undefined>): Record<string, Value> =>
  Object.fromEntries(Object.entries(values).filter((entry): entry is [string, Value] => entry[1] !== undefined));

/** A request may name a load. Recipes must say they did not use it. */
const loadNote = (prompt: string | null): string[] =>
  prompt && (/\b(payload|load|torque|force)\b/i.test(prompt) || /\d\s*(lbs?|pounds?|kg|Nm|N)\b/.test(prompt))
    ? ['Your request mentions a load. Nothing proposed here is sized or checked for it.'] : [];

const mountingPlate: Recipe = {
  id: 'mounting-plate',
  version: 1,
  label: 'Mounting plate',
  summary: 'A flat plate with four screw clearance holes, one near each corner.',
  target: 'part',
  documentName: 'Mounting plate',
  read(prompt) {
    const size = new RegExp(`${NUMBER}\\s*${UNIT}?\\s*(?:x|×|by)\\s*${NUMBER}(?:\\s*${UNIT}?\\s*(?:x|×|by)\\s*${NUMBER})?\\s*${UNIT}?(?!\\d|\\.\\d|\\s*(?:(?:mm|cm|in)\\s*)?(?:holes?|screws?))`, 'i').exec(prompt);
    const unit = size?.[6] ?? size?.[4] ?? size?.[2];
    return defined({
      'plate.screw': readScrew(prompt),
      'plate.width': size ? millimetres(size[1], size[2] ?? unit) : undefined,
      'plate.height': size ? millimetres(size[3], size[4] ?? unit) : undefined,
      'plate.thickness': size?.[5] ? millimetres(size[5], size[6] ?? unit) : readThickness(prompt),
    });
  },
  build(document, groupId, prompt, given) {
    if (document.kind !== 'part') throw Error('A mounting plate is proposed on a part.');
    const values = parameters(given);
    const screw = values.choice('plate.screw', 'Screw', 'M4');
    const { screwMm, holeMm } = holeSizes[screw];
    const width = values.length('plate.width', 'Width', 80);
    const height = values.length('plate.height', 'Height', 60);
    const thickness = values.length('plate.thickness', 'Thickness', 5);
    const inset = values.length('plate.inset', 'Hole center from edges', 2 * screwMm);
    if (inset < holeMm / 2 + MIN_WALL_MM) throw Error(`The holes break the edge. Set the hole center at least ${round(holeMm / 2 + MIN_WALL_MM)} mm from the edges.`);
    if (Math.min(width, height) < 2 * inset + holeMm + MIN_WALL_MM) throw Error('The four holes do not fit. Make the plate larger, move the holes nearer the edges or use a smaller screw.');

    const prefix = `${groupId}:plate`;
    const plane = document.datumPlanes.find(item => item.plane === 'XY')!.id;
    const draw = sketchBuilder(`${prefix}-sketch`, 'Plate outline', plane);
    const corners = draw.rectangle(0, 0, width, height);
    draw.holes(inset, inset, width - 2 * inset, height - 2 * inset, holeMm, [corners[0], corners[1]]);
    const centers: [number, number][] = [[inset, inset], [width - inset, inset], [width - inset, height - inset], [inset, height - inset]];
    const shape = solid(prefix, draw.sketch, thickness, '#356caa', centers.map((at, i) => ({ key: `hole${i + 1}`, name: `Hole ${i + 1}`, at, top: true })));
    return [{
      id: prefix, title: `Mounting plate with ${screw} holes`, status: 'pending', requires: [],
      source: { recipeId: this.id, recipeVersion: this.version, groupId, prompt, parameters: values.list },
      rationale: [
        `Holes are ${holeMm} mm, the ISO 273 medium clearance size for an ${screw} screw.`,
        'Holes start two screw diameters in from the edges, a common rule of thumb.',
        ...loadNote(prompt),
      ],
      changes: partChanges(shape),
    }];
  },
};

const motorJoint: Recipe = {
  id: 'motor-joint',
  version: 2,
  label: 'Joint with motor mount',
  summary: 'A motor mount plate, a standard motor, a link on its shaft and a revolute joint.',
  target: 'assembly',
  documentName: 'Motor joint',
  read(prompt) {
    const motor = /\bNEMA\s*-?\s*(17|23)\b/i.exec(prompt);
    const link = new RegExp(`${NUMBER}\\s*${UNIT}\\s*(?:long\\s*)?(?:link|arm|lever)\\b`, 'i').exec(prompt)
      ?? new RegExp(`(?:link|arm|lever)\\s*(?:length\\s*)?(?:of\\s*)?${NUMBER}\\s*${UNIT}\\b`, 'i').exec(prompt);
    const thickness = readThickness(prompt);
    return defined({
      'mount.motor': motor ? `NEMA ${motor[1]}` : undefined,
      'mount.thickness': thickness,
      'link.thickness': thickness,
      'link.length': link ? millimetres(link[1], link[2]) : undefined,
      'link.screw': readScrew(prompt),
    });
  },
  build(document, groupId, prompt, given) {
    if (document.kind !== 'assembly') throw Error('A joint is proposed on an assembly.');
    const mountValues = parameters(given), linkValues = parameters(given);

    const motorName = mountValues.choice('mount.motor', 'Motor', 'NEMA 17');
    const motor = motors[motorName];
    const mountThickness = mountValues.length('mount.thickness', 'Mount thickness', 6);
    const margin = mountValues.length('mount.margin', 'Margin around motor face', 4, true);
    const mountId = `${groupId}:mount`;
    const side = round(motor.faceMm + 2 * margin), half = side / 2, pitch = motor.boltSquareMm / 2;
    const bore = round(motor.pilotMm + PILOT_CLEARANCE_MM);
    const mountPart = blankPart(mountId, 'Motor mount plate');
    const mountSketch = sketchBuilder(`${mountId}-sketch`, 'Mount outline', mountPart.datumPlanes[0].id);
    mountSketch.rectangle(-half, -half, side, side);
    mountSketch.distance(ORIGIN, `${mountId}-sketch/p1`);
    mountSketch.distance(ORIGIN, `${mountId}-sketch/p2`);
    const shaft = mountSketch.point('shaft', 0, 0);
    mountSketch.diameter(mountSketch.circle('bore', shaft, bore / 2), bore);
    mountSketch.holes(-pitch, -pitch, motor.boltSquareMm, motor.boltSquareMm, motor.boltHoleMm, [shaft, `${mountId}-sketch/p2`]);
    const mountShape = solid(mountId, mountSketch.sketch, mountThickness, '#586574', [{ key: 'shaft', name: 'Motor shaft', at: [0, 0], top: true }]);

    const length = linkValues.length('link.length', 'Link length between holes', 100);
    const width = linkValues.length('link.width', 'Link width', 20);
    const linkThickness = linkValues.length('link.thickness', 'Link thickness', 6);
    const shaftBore = linkValues.length('link.bore', 'Shaft bore', motor.shaftMm);
    const screw = linkValues.choice('link.screw', 'End hole screw', 'M5');
    const endHole = holeSizes[screw].holeMm, radius = width / 2;
    if (width < Math.max(shaftBore, endHole) + 2 * MIN_WALL_MM) throw Error('The link is too narrow for its holes.');
    if (length < (shaftBore + endHole) / 2 + MIN_WALL_MM) throw Error('The link is too short: its two holes would meet.');
    const linkId = `${groupId}:link`;
    const linkPart = blankPart(linkId, 'Output link');
    const draw = sketchBuilder(`${linkId}-sketch`, 'Link outline', linkPart.datumPlanes[0].id);
    const near = draw.point('near', 0, 0), far = draw.point('far', length, 0);
    const corners = [draw.point('p1', 0, -radius), draw.point('p2', length, -radius), draw.point('p3', length, radius), draw.point('p4', 0, radius)];
    const bottom = draw.line('bottom', corners[0], corners[1]);
    const farArc = draw.arc('far-end', corners[1], corners[2], far);
    const top = draw.line('top', corners[2], corners[3]);
    const nearArc = draw.arc('near-end', corners[3], corners[0], near);
    draw.constrain('horizontal', near, far);
    draw.constrain('horizontal', bottom);
    // Tangent sides make both ends the same size and keep the top level.
    for (const side of [bottom, top]) {
      draw.constrain('tangent', side, farArc);
      draw.constrain('tangent', side, nearArc);
    }
    draw.distance(near, far);
    draw.diameter(nearArc, width);
    draw.diameter(draw.circle('bore', near, shaftBore / 2), shaftBore);
    draw.diameter(draw.circle('end-hole', far, endHole / 2), endHole);
    const linkShape = solid(linkId, draw.sketch, linkThickness, '#356caa', [
      { key: 'pivot', name: 'Shaft bore', at: [0, 0], top: false },
      { key: 'end', name: 'End hole', at: [length, 0], top: true },
    ]);

    // Standard parts for the motor and its screws, as they come from the library.
    const motorItem = itemById(motor.itemId)!;
    const washer = washerFor(motor.screw), headMm = holeSizes[motor.screw].screwMm;
    // A NEMA 23 flange is not in the library, so no length can be chosen for its screws.
    const screwItem = motor.tappedMm === null ? undefined : screwOfLength(
      motor.screw, mountThickness + washer.lengthMm! + motor.tappedMm, mountThickness + washer.lengthMm! + motor.tappedMm, mountThickness + washer.lengthMm! + headMm / 2,
    );
    // Above the washers and screw heads, whose height is the screw diameter.
    const linkZ = round(mountThickness + washer.lengthMm! + headMm + HEAD_CLEARANCE_MM);
    const corners4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * motor.boltSquareMm / 2, y * motor.boltSquareMm / 2]);
    const host = `${mountId}-instance`;
    const seats = (z: number) => corners4.map(([x, y]) => ({ point: [x, y, z] as Vec3, rotationRad: [0, 0, 0] as Vec3, host }));
    const motorId = `${groupId}:motor`, screwsId = `${groupId}:screws`;

    const jointId = `${groupId}:joint`;
    const source = (list: ProposalParameter[]) => ({ recipeId: this.id, recipeVersion: this.version, groupId, prompt, parameters: list });
    const hardware: Proposal[] = [
      {
        id: motorId, title: `${motorName} motor from the library`, status: 'pending', requires: [mountId], source: source([]),
        rationale: [
          `Standard ${motorItem.designation}, its face against the underside of the mount. Swap it in Standard parts if another motor fits better.`,
          'The motor is not matched to any load: state the torque on it in Standard parts to check it.',
        ],
        changes: placements(document, motorItem, [{ point: [0, 0, 0], rotationRad: [0, 0, 0], host }], motorId),
      },
      ...screwItem ? [{
        id: screwsId, title: `4 × ${motor.screw} × ${screwItem.lengthMm} motor screws with washers`, status: 'pending' as const, requires: [mountId, motorId], source: source([]),
        rationale: [
          `Standard ${screwItem.designation} through the mount into the motor's ${motor.screw} holes, ${motor.tappedMm} mm deep.`,
        ],
        changes: [
          ...placements(document, washer, seats(mountThickness), screwsId),
          ...placements(document, screwItem, seats(round(mountThickness + washer.lengthMm!)), screwsId),
        ],
      }] : [],
    ];
    return [
      {
        id: mountId, title: 'Motor mount plate', status: 'pending', requires: [], source: source(mountValues.list),
        rationale: [
          `Matches the common ${motorName} face: ${motor.boltSquareMm} mm bolt square and ${motor.pilotMm} mm pilot. Check your motor's datasheet.`,
          `The center bore is ${PILOT_CLEARANCE_MM} mm larger than the pilot so the motor seats flat.`,
          ...loadNote(prompt),
        ],
        changes: component(mountId, mountPart, mountShape, [0, 0, 0], true),
      },
      {
        id: linkId, title: 'Output link', status: 'pending', requires: [mountId], source: source(linkValues.list),
        rationale: [
          `The bore matches the ${motorName} shaft. It has no fit tolerance, flat or set screw yet.`,
          `It sits ${round(linkZ - mountThickness)} mm above the mount, clear of the motor screw heads. Rounded ends keep the same clearance at every angle.`,
        ],
        changes: component(linkId, linkPart, linkShape, [0, 0, linkZ], false),
      },
      {
        id: jointId, title: 'Revolute joint at the motor shaft', status: 'pending', requires: [mountId, linkId], source: source([]),
        rationale: ['The link turns about the motor shaft.'],
        changes: [{
          collection: 'mates', before: null,
          after: {
            id: jointId, name: 'Motor joint', kind: 'revolute',
            // Both connectors are at the shaft face; the link rides the gap above it.
            ends: [
              { instanceId: `${mountId}-instance`, portId: `${mountId}-shaft`, frame: { originMm: [0, 0, mountThickness], zAxis: [0, 0, 1], xAxis: [1, 0, 0] } },
              { instanceId: `${linkId}-instance`, portId: `${linkId}-pivot`, frame: { originMm: [0, 0, -round(linkZ - mountThickness)], zAxis: [0, 0, 1], xAxis: [1, 0, 0] } },
            ],
            motion: 'driven', limits: null, metadata: {},
          },
        }],
      },
      ...hardware,
    ];
  },
};

/** The recipes a typed request chooses from. */
export const recipes: Recipe[] = [mountingPlate, motorJoint];
/** The forearm cuff and the hand assist are asked for from the measured arm, not described. */
export const recipeById = (id: string): Recipe | undefined => [...recipes, forearmCuff, handAssistRecipe].find(recipe => recipe.id === id);

/** The recipe a request is plainly about, or none. It is a suggestion the user can change. */
export function matchRecipe(prompt: string): RecipeId | null {
  if (/\b(joint|pivot|hinge)\b|motor[\s-]*mount|\bNEMA\b/i.test(prompt)) return 'motor-joint';
  if (/\bplate\b|hole pattern/i.test(prompt)) return 'mounting-plate';
  return null;
}
