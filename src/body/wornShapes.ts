/* The shapes of what a person wears on the lifelike body: round bars and cables along a line, straps and pads lying on
 * the skin, shells that go part of the way round a limb, blocks, wheels and sectors of a wheel. Each is a mesh of
 * triangles in the world frame of lifelike/joints.ts, millimetres, so it is drawn as it is and asked of the skin as it is
 * (bodySurface.ts). Its corners lie up to 75 mm apart, so a shape clear of the skin at every corner can still meet it
 * between them: a question that must see that reads across the faces too, as the arm assist's presses check does.
 * Nothing here knows which device is worn. */
import type { Vec } from './lifelike/joints';

export interface WornMesh { positions: number[]; indices: number[] }

/** One thing worn: what it is called, its shapes, and what the skin may be asked about it. */
export interface WornPart {
  id: string;
  name: string;
  /** Its pieces. `webbing` marks one of soft strap that lies on the skin and goes with it as it moves, as the thumb's strap
   * on the hand assist: carried rigidly it would seem to press wherever the skin moves under it, so it is not judged for
   * pressing. */
  shapes: { color: string; mesh: WornMesh; webbing?: true }[];
  /** How far, mm, the part may press into the skin: the give of a strap or of the padding under a hard part. */
  paddingMm: number;
  /** Where its label points, and the way that place faces: seen from behind that, the label is left out. A part that
   * goes all round a limb is seen from every side and has no facing. */
  label: { at: Vec; facing?: Vec };
  /** The skin it is worn against: the whole body's, or the measured forearm and hand drawn in place of the body's own. */
  on: 'body' | 'arm';
  /** The place it is worked out at, where another drawing of the device has the same thing. */
  at?: Vec;
  /** The line a cable, a strap or a bar is drawn along, end to end. */
  path?: Vec[];
  /** Each place it is opened and closed at to put it on and take it off, the way that place faces, and what the person
   * works there: a buckle, on its strap's outer face where the hand squeezes its tabs, or one strap of a cuff, where its
   * ends meet or where it folds back through its shell's slot. A part of several straps has one for each strap. */
  fastens?: { name: string; at: Vec; facing: Vec }[];
  /** Why no check judges where it is, for a part whose place is not this drawing's to decide. */
  leftAsIs?: string;
}


export const plus = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dotOf = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const crossOf = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const lengthOf = (a: Vec): number => Math.hypot(a[0], a[1], a[2]);
/** A direction's unit vector; one of no length stays as it is, so nothing drawn from it is not a number. */
export const unitOf = (a: Vec): Vec => { const n = lengthOf(a); return n > 1e-9 ? times(a, 1 / n) : a; };

/** A name is shown only where its part faces the eye by more than this, as a cosine: edge on, a part's name would sit
 * on the outline of whatever is in front of it. */
const FACING = 0.2;
/** Whether a part's label faces an eye that looks at it from `toEye`, a direction from the part: a label with no
 * facing is seen from every side. */
export const facesEye = (label: WornPart['label'], toEye: Vec): boolean => !label.facing || dotOf(label.facing, unitOf(toEye)) > FACING;
export const between = (a: Vec, b: Vec, share: number): Vec => plus(a, times(minus(b, a), share));

/** Any direction square to this one. */
const squareTo = (direction: Vec): Vec => unitOf(crossOf(direction, Math.abs(direction[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));

export const mergeMeshes = (meshes: readonly WornMesh[]): WornMesh => {
  const positions: number[] = [], indices: number[] = [];
  for (const mesh of meshes) {
    const base = positions.length / 3;
    for (const value of mesh.positions) positions.push(value);
    for (const index of mesh.indices) indices.push(base + index);
  }
  return { positions, indices };
};

/** The corners of a mesh, for asking the skin about each. */
export const cornersOf = (mesh: WornMesh): Vec[] => Array.from({ length: mesh.positions.length / 3 }, (_, i) => [mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!] as const);

export const partCorners = (part: WornPart): Vec[] => part.shapes.flatMap(shape => cornersOf(shape.mesh));

export const pathLengthMm = (path: readonly Vec[]): number => path.slice(1).reduce((sum, point, i) => sum + lengthOf(minus(point, path[i]!)), 0);

/** A line with points added so that no two neighbours are further apart than `stepMm`. Its own points are all kept. */
export function filled(path: readonly Vec[], stepMm: number): Vec[] {
  const out: Vec[] = [];
  path.forEach((point, i) => {
    if (i > 0) {
      const from = path[i - 1]!, pieces = Math.ceil(lengthOf(minus(point, from)) / stepMm);
      for (let k = 1; k < pieces; k++) out.push(between(from, point, k / pieces));
    }
    out.push(point);
  });
  return out;
}

/** `count` points evenly along a line, its two ends among them. */
export function evenly(path: readonly Vec[], count: number): Vec[] {
  const total = pathLengthMm(path);
  if (path.length < 2 || total < 1e-9) return Array.from({ length: count }, () => path[0]!);
  const out: Vec[] = [];
  let segment = 0, before = 0;
  for (let i = 0; i < count; i++) {
    const want = total * i / (count - 1);
    for (;;) {
      const here = lengthOf(minus(path[segment + 1]!, path[segment]!));
      if (want <= before + here || segment === path.length - 2) { out.push(between(path[segment]!, path[segment + 1]!, here < 1e-9 ? 0 : Math.min(1, (want - before) / here))); break; }
      before += here;
      segment++;
    }
  }
  return out;
}

/** The points of a line that are not on top of the one before, so every step along it has a direction. */
const distinct = (path: readonly Vec[]): Vec[] => path.filter((point, i) => i === 0 || lengthOf(minus(point, path[i - 1]!)) > 1e-6);

/** A round bar, or a cable, along a line, its two ends closed. A line of fewer than two places draws nothing. */
export function tube(line: readonly Vec[], radiusMm: number, sides = 8): WornMesh {
  const path = distinct(line), positions: number[] = [], indices: number[] = [];
  if (path.length < 2) return { positions, indices };
  let normal: Vec = [0, 0, 0];
  path.forEach((point, i) => {
    const along = unitOf(minus(path[Math.min(i + 1, path.length - 1)]!, path[Math.max(i - 1, 0)]!));
    // The ring's start is carried from the last ring, turned only as far as the line turns, so the bar does not twist.
    const carried = i === 0 ? squareTo(along) : minus(normal, times(along, dotOf(normal, along)));
    normal = lengthOf(carried) > 1e-6 ? unitOf(carried) : squareTo(along);
    const other = crossOf(along, normal);
    for (let k = 0; k < sides; k++) {
      const angle = k * 2 * Math.PI / sides;
      positions.push(...plus(point, plus(times(normal, radiusMm * Math.cos(angle)), times(other, radiusMm * Math.sin(angle)))));
    }
    if (i === 0) return;
    for (let k = 0; k < sides; k++) {
      const a = (i - 1) * sides + k, b = (i - 1) * sides + (k + 1) % sides, c = i * sides + k, d = i * sides + (k + 1) % sides;
      indices.push(a, c, b, b, c, d);
    }
  });
  const rings = path.length;
  for (const [ring, point, flip] of [[0, path[0]!, false], [rings - 1, path[rings - 1]!, true]] as const) {
    const centre = positions.length / 3;
    positions.push(...point);
    for (let k = 0; k < sides; k++) {
      const a = ring * sides + k, b = ring * sides + (k + 1) % sides;
      indices.push(centre, flip ? a : b, flip ? b : a);
    }
  }
  return { positions, indices };
}

/** A wheel or a round body: a cylinder about `axis`, `lengthMm` long with `centre` at its middle. */
export function wheel(centre: Vec, axis: Vec, radiusMm: number, lengthMm: number, sides = 24): WornMesh {
  const along = unitOf(axis), half = times(along, lengthMm / 2);
  const mesh = tube([minus(centre, half), plus(centre, half)], radiusMm, sides);
  return mesh;
}

/** A sector of a wheel `lengthMm` thick about the axis square to `start` and `toward`, which are square to each other: the
 * ring between `innerMm` and `radiusMm` from `centre`, from `fromDeg` to `toDeg`, measured from `start` toward `toward`. */
export function sector(centre: Vec, start: Vec, toward: Vec, radiusMm: number, innerMm: number, lengthMm: number, fromDeg: number, toDeg: number, stepDeg = 5): WornMesh {
  const [u, v] = [unitOf(start), unitOf(toward)], axis = unitOf(crossOf(u, v)), steps = Math.max(1, Math.ceil(Math.abs(toDeg - fromDeg) / stepDeg));
  const row = (mm: number, side: number) => Array.from({ length: steps + 1 }, (_, i) => {
    const turn = (fromDeg + (toDeg - fromDeg) * i / steps) * Math.PI / 180;
    return plus(plus(centre, times(axis, side * lengthMm / 2)), plus(times(u, mm * Math.cos(turn)), times(v, mm * Math.sin(turn))));
  });
  return shell([row(innerMm, -1), row(radiusMm, -1)], [row(innerMm, 1), row(radiusMm, 1)]);
}

/** A block: `sizeMm` along each of its three directions, which are square to each other, with `centre` at its middle.
 * Each face has corners no further apart than `stepMm`, so a wide face is asked about across it and not only at its
 * edges. */
export function block(centre: Vec, axes: readonly [Vec, Vec, Vec], sizeMm: Vec, stepMm = 25): WornMesh {
  const positions: number[] = [], indices: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    const [nu, nv] = [Math.max(1, Math.ceil(sizeMm[u]! / stepMm)), Math.max(1, Math.ceil(sizeMm[v]! / stepMm))];
    for (const side of [-1, 1]) {
      const base = positions.length / 3;
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
        const point = plus(plus(plus(centre, times(axes[axis]!, side * sizeMm[axis]! / 2)), times(axes[u]!, (i / nu - 0.5) * sizeMm[u]!)), times(axes[v]!, (j / nv - 0.5) * sizeMm[v]!));
        positions.push(...point);
      }
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const a = base + i * (nv + 1) + j, b = a + nv + 1, c = a + 1, d = b + 1;
        if (side > 0) indices.push(a, b, c, c, b, d);
        else indices.push(a, c, b, c, d, b);
      }
    }
  }
  return { positions, indices };
}

/**
 * A shell with two faces: rows of places on its inner face, and for each the place on its outer face. A row runs along
 * the shell and the rows lie side by side across it, each with as many places as the others. Its faces and its four
 * edges are closed, so a strap, a pad or a cuff open along one side is one solid piece.
 */
export function shell(inner: readonly (readonly Vec[])[], outer: readonly (readonly Vec[])[]): WornMesh {
  const rows = inner.length, count = inner[0]?.length ?? 0, positions: number[] = [], indices: number[] = [];
  if (rows < 2 || count < 2) return { positions, indices };
  for (const face of [inner, outer]) for (const row of face) for (const point of row) positions.push(...point);
  const at = (face: number, row: number, i: number) => face * rows * count + row * count + i;
  const quad = (a: number, b: number, c: number, d: number) => { indices.push(a, b, c, c, b, d); };
  for (let row = 0; row < rows - 1; row++) for (let i = 0; i < count - 1; i++) {
    quad(at(0, row, i), at(0, row, i + 1), at(0, row + 1, i), at(0, row + 1, i + 1));
    quad(at(1, row, i), at(1, row + 1, i), at(1, row, i + 1), at(1, row + 1, i + 1));
  }
  for (let i = 0; i < count - 1; i++) {
    quad(at(0, 0, i), at(1, 0, i), at(0, 0, i + 1), at(1, 0, i + 1));
    quad(at(0, rows - 1, i), at(0, rows - 1, i + 1), at(1, rows - 1, i), at(1, rows - 1, i + 1));
  }
  for (let row = 0; row < rows - 1; row++) {
    quad(at(0, row, 0), at(0, row + 1, 0), at(1, row, 0), at(1, row + 1, 0));
    quad(at(0, row, count - 1), at(1, row, count - 1), at(0, row + 1, count - 1), at(1, row + 1, count - 1));
  }
  return { positions, indices };
}

/** A strap or a pad lying on the skin: rows of places on the skin, the way the skin faces at each, and how thick it is. */
export function band(rows: readonly (readonly Vec[])[], outward: readonly (readonly Vec[])[], thickMm: number): WornMesh {
  return shell(rows, rows.map((row, r) => row.map((point, i) => plus(point, times(outward[r]![i]!, thickMm)))));
}
