/* The car as the model in the car lab's rail draws it: a see-through body lofted from the side outline of the drag
 * step, the four wheels, and a few blocks for each system of the parts list, placed where that system sits in a
 * transverse front-engine hatchback. It is a sketch of where things are, not of their shape. The length, width, height,
 * axles, tracks, ground clearance, tire and brake discs are the design's; every other size is a round figure. */

import { tireSize, type CarSpec } from './design';
import { sideView, type Point } from './outline';

/** Millimeters back from the nose, to the car's left of its centerline, and up from the road. */
export type Vec = readonly [number, number, number];
export interface Face { points: Vec[]; normal: Vec }
export interface Solid { system: string; name: string; faces: Face[]; min: Vec; max: Vec }
export interface CarModel {
  lengthMm: number; widthMm: number; heightMm: number;
  /** The body's skin, which stands for the body system. */
  shell: Face[];
  solids: Solid[];
}

function box(system: string, name: string, x: readonly [number, number], y: readonly [number, number], z: readonly [number, number]): Solid {
  const corner = (i: number, j: number, k: number): Vec => [x[i]!, y[j]!, z[k]!];
  const side = (normal: Vec, ...corners: [number, number, number][]): Face => ({ normal, points: corners.map(([i, j, k]) => corner(i, j, k)) });
  return {
    system, name, min: [x[0], y[0], z[0]], max: [x[1], y[1], z[1]],
    faces: [
      side([-1, 0, 0], [0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]), side([1, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]),
      side([0, -1, 0], [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]), side([0, 1, 0], [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]),
      side([0, 0, -1], [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]), side([0, 0, 1], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]),
    ],
  };
}

/** A wheel or a brake disc: a round slab on an axle across the car. */
function disc(system: string, name: string, x: number, y: readonly [number, number], z: number, radius: number): Solid {
  const SIDES = 14;
  const rim = Array.from({ length: SIDES }, (_item, i) => {
    const turn = i / SIDES * 2 * Math.PI;
    return [Math.cos(turn), Math.sin(turn)] as const;
  });
  const at = (i: number, across: number): Vec => [x + radius * rim[i % SIDES]![0], across, z + radius * rim[i % SIDES]![1]];
  const mid = (i: number): Vec => { const turn = (i + 0.5) / SIDES * 2 * Math.PI; return [Math.cos(turn), 0, Math.sin(turn)]; };
  return {
    system, name, min: [x - radius, y[0], z - radius], max: [x + radius, y[1], z + radius],
    faces: [
      { normal: [0, -1, 0], points: rim.map((_item, i) => at(i, y[0])) }, { normal: [0, 1, 0], points: rim.map((_item, i) => at(i, y[1])) },
      ...rim.map((_item, i) => ({ normal: mid(i), points: [at(i, y[0]), at(i + 1, y[0]), at(i + 1, y[1]), at(i, y[1])] })),
    ],
  };
}

/** The body's highest and lowest points at a distance back from the nose, read off the side outline. */
function profile(outline: readonly Point[], x: number): { top: number; bottom: number } {
  const heights = outline.flatMap((from, i) => {
    const to = outline[(i + 1) % outline.length]!;
    const [low, high] = from[0] <= to[0] ? [from, to] : [to, from];
    return x < low[0] || x > high[0] || low[0] === high[0] ? [] : [low[1] + (high[1] - low[1]) * (x - low[0]) / (high[0] - low[0])];
  });
  return { top: Math.max(...heights), bottom: Math.min(...heights) };
}

/** Half the body's width at a share of its length: full between the axles, drawn in toward the nose and the tail. */
const halfWidth = (car: CarSpec, share: number): number => car.widthMm / 2 * (
  share < 0.2 ? 0.8 + 0.2 * Math.sin(Math.PI / 2 * share / 0.2)
    : share > 0.85 ? 0.86 + 0.14 * Math.cos(Math.PI / 2 * (share - 0.85) / 0.15) : 1);

/** The body's skin: cross-sections along the car, each wide at the belt line and leaning in above it to the roof,
 * joined into panels and closed at the nose and the tail. */
function shell(car: CarSpec): Face[] {
  const outline = sideView(car).outline.flatMap(part => part.points);
  const STATIONS = 22, belt = 0.6 * car.heightMm;
  const rings = Array.from({ length: STATIONS }, (_item, i) => {
    const share = 0.01 + 0.98 * i / (STATIONS - 1), x = share * car.lengthMm;
    const { top, bottom } = profile(outline, x), w = halfWidth(car, share), shoulder = Math.min(top, belt);
    const half: [number, number][] = [[0.82 * w, bottom], [w, bottom + 0.28 * (shoulder - bottom)], [w, shoulder], [0.82 * w, shoulder + 0.75 * (top - shoulder)], [0.6 * w, top]];
    const left = half.map(([y, z]): Vec => [x, y, z]), right = half.map(([y, z]): Vec => [x, -y, z]).reverse();
    return { x, middle: (top + bottom) / 2, points: [[x, 0, bottom] as Vec, ...left, [x, 0, top] as Vec, ...right] };
  });
  const faces: Face[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    const from = rings[i]!, to = rings[i + 1]!, count = from.points.length;
    for (let j = 0; j < count; j++) {
      const points = [from.points[j]!, from.points[(j + 1) % count]!, to.points[(j + 1) % count]!, to.points[j]!];
      const [a, b, c, d] = points as [Vec, Vec, Vec, Vec];
      // The panel's normal from its diagonals, turned to point away from the middle of the body.
      const p: Vec = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], q: Vec = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      const cross: Vec = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
      const length = Math.hypot(...cross) || 1;
      const out = cross[1] * (a[1] + c[1]) / 2 + cross[2] * ((a[2] + c[2]) / 2 - (from.middle + to.middle) / 2) >= 0 ? 1 : -1;
      faces.push({ points, normal: [cross[0] * out / length, cross[1] * out / length, cross[2] * out / length] });
    }
  }
  return [{ points: rings[0]!.points, normal: [-1, 0, 0] }, ...faces, { points: rings.at(-1)!.points, normal: [1, 0, 0] }];
}

export function carModel(car: CarSpec): CarModel {
  const front = car.frontOverhangMm, rear = front + car.wheelbaseMm, half = car.widthMm / 2;
  const tire = tireSize(car.tire.size), radius = tire.diameterMm / 2;
  const axles = [{ name: 'front', x: front, track: car.frontTrackMm, discMm: car.brakes.frontDiscMm, thick: car.brakes.frontDiscThicknessMm },
    { name: 'rear', x: rear, track: car.rearTrackMm, discMm: car.brakes.rearDiscMm, thick: car.brakes.rearDiscThicknessMm }];
  const sides = [{ name: 'left', sign: 1 }, { name: 'right', sign: -1 }];
  const across = (from: number, to: number): [number, number] => from <= to ? [from, to] : [to, from];
  // One on each side of the car, a strut or a seat; with `each`, one at each end of each axle, a wheel or a disc.
  const pair = (make: (side: { name: string; sign: number }) => Solid): Solid[] => sides.map(make);
  const each = (make: (axle: typeof axles[number], side: { name: string; sign: number }) => Solid): Solid[] => axles.flatMap(axle => sides.map(side => make(axle, side)));
  const seatX = front + 1250;
  return {
    lengthMm: car.lengthMm, widthMm: car.widthMm, heightMm: car.heightMm,
    shell: shell(car),
    solids: [
      ...each((axle, side) => disc('wheels', `${axle.name} ${side.name} wheel`, axle.x, across(side.sign * (axle.track - tire.widthMm) / 2, side.sign * (axle.track + tire.widthMm) / 2), radius, radius)),
      // A disc sits inside its wheel; here it stands just inboard of the tire, where it can be seen.
      ...each((axle, side) => disc('brakes', `${axle.name} ${side.name} brake disc`, axle.x,
        across(side.sign * ((axle.track - tire.widthMm) / 2 - 30 - axle.thick), side.sign * ((axle.track - tire.widthMm) / 2 - 30)), radius, axle.discMm / 2)),
      box('brakes', 'brake booster and master cylinder', [front + 400, front + 520], [260, 500], [620, 800]),
      box('brakes', 'ABS unit', [front + 180, front + 300], [470, 640], [420, 560]),

      box('chassis', 'front subframe', [front - 300, front + 300], [-480, 480], [150, 215]),
      ...pair(side => box('chassis', `front ${side.name} strut`, [front - 45, front + 45], across(side.sign * (car.frontTrackMm / 2 - 260), side.sign * (car.frontTrackMm / 2 - 170)), [radius + 60, 800])),
      box('chassis', 'steering rack', [front + 150, front + 210], [-430, 430], [290, 350]),
      box('chassis', 'rear twist beam', [rear - 260, rear - 190], [-(car.rearTrackMm / 2 - 170), car.rearTrackMm / 2 - 170], [radius - 70, radius + 10]),
      ...pair(side => box('chassis', `rear ${side.name} spring and damper`, [rear - 50, rear + 50], across(side.sign * (car.rearTrackMm / 2 - 270), side.sign * (car.rearTrackMm / 2 - 170)), [radius - 40, 620])),

      // Transverse: the engine lies across the car, wider than it is long, on the right, with the gearbox on its left.
      box('engine', 'engine block', [front - 320, front + 120], [-430, 100], [230, 640]),
      box('engine', 'cylinder head and intake', [front - 280, front + 60], [-410, 80], [640, 800]),
      box('drivetrain', 'clutch and gearbox', [front - 250, front + 150], [110, 470], [220, 600]),
      box('drivetrain', 'drive shafts', [front - 35, front + 35], [-(car.frontTrackMm / 2 - 190), car.frontTrackMm / 2 - 190], [radius - 35, radius + 35]),

      box('fuel', 'fuel tank', [rear - 640, rear - 230], [-430, 430], [190, 420]),
      box('fuel', 'filler pipe and vapor canister', [rear - 220, rear - 60], [-half + 120, -half + 300], [420, 760]),

      box('exhaust', 'manifold and catalyst', [front + 120, front + 330], [-330, -80], [240, 560]),
      box('exhaust', 'pipe', [front + 330, rear + 230], [-70, 70], [165, 255]),
      box('exhaust', 'rear muffler', [rear + 230, car.lengthMm - 260], [-460, 240], [200, 400]),

      box('cooling', 'radiator and fan', [110, 190], [-370, 370], [230, 690]),
      box('cooling', 'heater and air conditioner', [front + 560, front + 740], [-330, 60], [560, 820]),

      box('electrical', 'battery', [front - 210, front + 40], [450, 690], [560, 760]),
      box('electrical', 'fuse and relay box', [front + 160, front + 330], [-680, -500], [620, 760]),
      box('electrical', 'body control unit', [front + 720, front + 800], [520, 720], [420, 600]),

      box('controls', 'pedals', [front + 560, front + 640], [200, 540], [250, 430]),
      box('controls', 'steering wheel', [front + 1010, front + 1050], [190, 550], [770, 1050]),
      box('controls', 'instrument cluster', [front + 820, front + 900], [230, 510], [890, 990]),
      box('controls', 'gear lever', [front + 1240, front + 1300], [-45, 45], [430, 650]),
      box('controls', 'hood release and service points', [front - 60, front + 20], [-140, 60], [800, 840]),

      box('interior', 'dashboard', [front + 660, front + 900], [-half + 140, half - 140], [660, 880]),
      ...pair(side => box('interior', `front ${side.name} seat cushion`, [seatX, seatX + 480], across(side.sign * 120, side.sign * 600), [330, 470])),
      ...pair(side => box('interior', `front ${side.name} seat back`, [seatX + 480, seatX + 600], across(side.sign * 120, side.sign * 600), [330, 1010])),
      box('interior', 'rear seat cushion', [rear - 720, rear - 260], [-620, 620], [420, 520]),
      box('interior', 'rear seat back', [rear - 260, rear - 140], [-620, 620], [420, 1000]),

      // Each fluid where it is carried: the fuel in the tank, the oil in the sump, and the three reservoirs under the hood.
      box('fluids', 'fuel in the tank', [rear - 620, rear - 250], [-410, 410], [205, 380]),
      box('fluids', 'engine oil in the sump', [front - 300, front + 100], [-400, 70], [175, 230]),
      box('fluids', 'coolant tank', [front - 40, front + 100], [-690, -520], [600, 760]),
      box('fluids', 'washer fluid tank', [200, 430], [-700, -520], [300, 560]),
      box('fluids', 'brake fluid reservoir', [front + 420, front + 500], [330, 450], [800, 870]),
    ],
  };
}

export type Tone = 'top' | 'side' | 'end';
/** One face as drawn: its corners in the drawing's own units, and which way it faces in the car, for its shade. */
export interface Drawn { points: string; tone: Tone }
export interface Drawing {
  /** The body's skin behind everything else, and its skin in front. */
  far: Drawn[]; near: Drawn[];
  /** The wheels and blocks, the farthest from the eye first. */
  solids: { system: string; name: string; faces: Drawn[] }[];
}

/** How many degrees the eye sits above the car's waist. */
export const PITCH_DEG = 20;

/** Where a point of the car falls in a drawing of it turned by a yaw: across, down, and how near the eye. At a yaw of
 * 0 the eye is at the car's left side, with the nose to the left; a larger yaw turns the near side to the right. */
export function viewOf(model: CarModel, yawDeg: number, width: number, height: number) {
  const yaw = yawDeg * Math.PI / 180, pitch = PITCH_DEG * Math.PI / 180;
  const cos = Math.cos(yaw), sin = Math.sin(yaw), up = Math.cos(pitch), down = Math.sin(pitch);
  // The car fits at every yaw: across, the diagonal of its plan; down, its height and that diagonal seen from above.
  const diagonal = Math.hypot(model.lengthMm, model.widthMm);
  const scale = Math.min(width / diagonal, height / (model.heightMm * up + diagonal * down)) * 0.96;
  const place = ([x, y, z]: Vec): [number, number, number] => {
    const back = x - model.lengthMm / 2, high = z - model.heightMm / 2;
    const right = back * cos + y * sin, toward = -back * sin + y * cos;
    return [width / 2 + right * scale, height / 2 - (high * up - toward * down) * scale, toward * up + high * down];
  };
  const faces = ([x, y, z]: Vec): boolean => (-sin * x + cos * y) * up + z * down > 0;
  return { place, faces };
}

const toneOf = ([x, y, z]: Vec): Tone => z > 0.5 ? 'top' : Math.abs(y) >= Math.abs(x) ? 'side' : 'end';

export function drawing(model: CarModel, yawDeg: number, width: number, height: number): Drawing {
  const { place, faces } = viewOf(model, yawDeg, width, height);
  const drawn = (face: Face): Drawn => ({ tone: toneOf(face.normal), points: face.points.map(point => { const [x, y] = place(point); return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ') });
  const nearness = (solid: Solid): number => place([(solid.min[0] + solid.max[0]) / 2, (solid.min[1] + solid.max[1]) / 2, (solid.min[2] + solid.max[2]) / 2])[2];
  return {
    far: model.shell.filter(face => !faces(face.normal)).map(drawn),
    near: model.shell.filter(face => faces(face.normal)).map(drawn),
    solids: model.solids.map(solid => ({ solid, near: nearness(solid) })).sort((a, b) => a.near - b.near)
      .map(({ solid }) => ({ system: solid.system, name: solid.name, faces: solid.faces.filter(face => faces(face.normal)).map(drawn) })),
  };
}
