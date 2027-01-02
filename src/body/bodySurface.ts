/* Questions asked of the lifelike body's skin in a pose, for what is worn on it: how far a point is from the skin and on
 * which side, and the outline a flat cut through the body makes. Something worn is placed by these and checked by them,
 * so a strap lies on the skin it is drawn on and a hard part is shown to stand clear of it.
 *
 * The skin is closed everywhere, so a point is inside the body when a line from it to far away crosses the skin an odd
 * number of times. Distances are to the skin's triangles themselves, found through a grid of boxes so that a question
 * looks only at the triangles near it. Millimetres, in the body's frame (lifelike/joints.ts). */
import { BODY, type BodySkin } from './lifelike/body';
import { skinOf, type PosedBody, type Vec } from './lifelike/joints';

/** The side of a grid box, mm: a few triangles across, so a question about a place a hand's breadth wide reads a few
 * hundred triangles, not all of them. */
const CELL_MM = 40;

export interface BodySurface {
  skin: BodySkin;
  posed: PosedBody;
  /** The skin's points in the pose, three numbers a vertex. */
  positions: Float32Array;
  /** The grid: its lowest corner, how many boxes each way, and for each box where its triangles start in `cellTriangles`. */
  low: Vec;
  count: readonly [number, number, number];
  cellStart: Uint32Array;
  cellTriangles: Uint32Array;
  /** Each box that no triangle touches, outside the body or inside it, and 0 for a box the skin passes through. */
  cellSide: Uint8Array;
  /** A mark for each triangle, so that a question reads each once without keeping a set of those it has read. */
  marks: Uint32Array;
  question: { count: number };
  /** The triangles seen along x, listed in columns COLUMN_MM square over the grid's y and z: for each column where its
   * triangles start in `triangles`. Made the first time a line along x is drawn through the skin (insideBody), since
   * most surfaces are asked only about points the grid's boxes answer for. */
  columns: { made: { start: Uint32Array; triangles: Uint32Array } | null };
}

/** A grid box's side cut this many ways, each way across x: a column is about a triangle's width, so a line along x
 * through it reads only the few triangles round the line, not every one in the boxes along it. */
const COLUMNS_A_BOX = 8;
const COLUMN_MM = CELL_MM / COLUMNS_A_BOX;

/** `indices` with each hole closed. Skin cut away leaves a loop of edges that only one triangle has; a fan of triangles from
 * one of the loop's points closes it, so that whether a point is inside the skin reads true across the cut. */
export function closeHoles(indices: Uint16Array): Uint16Array {
  const edges = new Set<string>(), next = new Map<number, number>();
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) edges.add(`${indices[t + k]},${indices[t + (k + 1) % 3]}`);
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = indices[t + k]!, b = indices[t + (k + 1) % 3]!;
    if (!edges.has(`${b},${a}`)) next.set(b, a);
  }
  const out = Array.from(indices), seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = [start];
    seen.add(start);
    for (let at = next.get(start); at !== undefined && !seen.has(at); at = next.get(at)) { loop.push(at); seen.add(at); }
    for (let i = 1; i + 1 < loop.length; i++) out.push(loop[0]!, loop[i]!, loop[i + 1]!);
  }
  return Uint16Array.from(out);
}

/** A box no triangle touches is wholly outside the body or wholly inside it: the skin does not pass through it. */
const OUTSIDE = 1, INSIDE = 2;

const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The body's skin in a pose, ready to be asked about. */
export function bodySurface(skin: BodySkin, posed: PosedBody): BodySurface {
  return surfaceAt(skin, posed, skinOf(skin, posed));
}

/** A skin whose points are already at `positions` in the pose, ready to be asked about: for some of a skin's triangles
 * where the whole skin has been posed, since posing them through bodySurface fits the skin to the skeleton again. */
export function surfaceAt(skin: BodySkin, posed: PosedBody, positions: Float32Array): BodySurface {
  const { indices } = skin, triangles = indices.length / 3;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3, value = positions[i]!;
    if (value < low[axis]!) low[axis] = value;
    if (value > high[axis]!) high[axis] = value;
  }
  const count = [0, 1, 2].map(axis => Math.max(1, Math.ceil((high[axis]! - low[axis]!) / CELL_MM))) as [number, number, number];
  const cellOf = (value: number, axis: number) => Math.max(0, Math.min(count[axis]! - 1, Math.floor((value - low[axis]!) / CELL_MM)));
  // Each triangle is listed in every box its own box of extents touches: counted first, then filled.
  const span = new Int32Array(triangles * 6);
  const cellStart = new Uint32Array(count[0] * count[1] * count[2] + 1);
  for (let t = 0; t < triangles; t++) {
    for (let axis = 0; axis < 3; axis++) {
      const [a, b, c] = [positions[indices[t * 3]! * 3 + axis]!, positions[indices[t * 3 + 1]! * 3 + axis]!, positions[indices[t * 3 + 2]! * 3 + axis]!];
      span[t * 6 + axis] = cellOf(Math.min(a, b, c), axis);
      span[t * 6 + 3 + axis] = cellOf(Math.max(a, b, c), axis);
    }
    for (let x = span[t * 6]!; x <= span[t * 6 + 3]!; x++) for (let y = span[t * 6 + 1]!; y <= span[t * 6 + 4]!; y++) for (let z = span[t * 6 + 2]!; z <= span[t * 6 + 5]!; z++) cellStart[(x * count[1] + y) * count[2] + z + 1]!++;
  }
  for (let i = 1; i < cellStart.length; i++) cellStart[i]! += cellStart[i - 1]!;
  const cellTriangles = new Uint32Array(cellStart[cellStart.length - 1]!), filled = new Uint32Array(cellStart.length - 1);
  for (let t = 0; t < triangles; t++) {
    for (let x = span[t * 6]!; x <= span[t * 6 + 3]!; x++) for (let y = span[t * 6 + 1]!; y <= span[t * 6 + 4]!; y++) for (let z = span[t * 6 + 2]!; z <= span[t * 6 + 5]!; z++) {
      const cell = (x * count[1] + y) * count[2] + z;
      cellTriangles[cellStart[cell]! + filled[cell]!++] = t;
    }
  }
  return {
    skin, posed, positions, low: low as unknown as Vec, count, cellStart, cellTriangles, cellSide: sidesOf(count, cellStart),
    marks: new Uint32Array(triangles), question: { count: 0 }, columns: { made: null },
  };
}

/** Each triangle listed in every column its extents across y and z touch, counted first, then filled, as the boxes are.
 * The columns cover the grid's y and z exactly, so a line outside them is outside the grid. */
function columnsOf(surface: BodySurface): { start: Uint32Array; triangles: Uint32Array } {
  const { positions, low, count } = surface, { indices } = surface.skin, triangles = indices.length / 3;
  const ny = count[1] * COLUMNS_A_BOX, nz = count[2] * COLUMNS_A_BOX;
  const columnOf = (value: number, axis: 1 | 2) => Math.max(0, Math.min((axis === 1 ? ny : nz) - 1, Math.floor((value - low[axis]) / COLUMN_MM)));
  const span = new Int32Array(triangles * 4), start = new Uint32Array(ny * nz + 1);
  for (let t = 0; t < triangles; t++) {
    for (const axis of [1, 2] as const) {
      const [a, b, c] = [positions[indices[t * 3]! * 3 + axis]!, positions[indices[t * 3 + 1]! * 3 + axis]!, positions[indices[t * 3 + 2]! * 3 + axis]!];
      span[t * 4 + (axis - 1) * 2] = columnOf(Math.min(a, b, c), axis);
      span[t * 4 + (axis - 1) * 2 + 1] = columnOf(Math.max(a, b, c), axis);
    }
    for (let y = span[t * 4]!; y <= span[t * 4 + 1]!; y++) for (let z = span[t * 4 + 2]!; z <= span[t * 4 + 3]!; z++) start[y * nz + z + 1]!++;
  }
  for (let i = 1; i < start.length; i++) start[i]! += start[i - 1]!;
  const listed = new Uint32Array(start[start.length - 1]!), filled = new Uint32Array(ny * nz);
  for (let t = 0; t < triangles; t++) {
    for (let y = span[t * 4]!; y <= span[t * 4 + 1]!; y++) for (let z = span[t * 4 + 2]!; z <= span[t * 4 + 3]!; z++) {
      const column = y * nz + z;
      listed[start[column]! + filled[column]!++] = t;
    }
  }
  return { start, triangles: listed };
}

/** Which side of the skin each empty box is on. A triangle is listed in every box its extents touch, so between two
 * neighbouring empty boxes no skin passes: they are on the same side. The empty boxes reached from the grid's edge
 * through empty boxes are outside, the rest inside. */
function sidesOf(count: readonly [number, number, number], cellStart: Uint32Array): Uint8Array {
  const [nx, ny, nz] = count, sides = new Uint8Array(nx * ny * nz), empty = (cell: number) => cellStart[cell] === cellStart[cell + 1];
  const queue: number[] = [];
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) {
    const cell = (x * ny + y) * nz + z;
    if ((x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) && empty(cell)) { sides[cell] = OUTSIDE; queue.push(cell); }
  }
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head]!, z = cell % nz, y = Math.floor(cell / nz) % ny, x = Math.floor(cell / (ny * nz));
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const [a, b, c] = [x + dx, y + dy, z + dz];
      if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue;
      const next = (a * ny + b) * nz + c;
      if (sides[next] || !empty(next)) continue;
      sides[next] = OUTSIDE;
      queue.push(next);
    }
  }
  for (let cell = 0; cell < sides.length; cell++) if (!sides[cell] && empty(cell)) sides[cell] = INSIDE;
  return sides;
}

/** The side of the skin a point's box is on, or 0 where the skin passes through its box and the box cannot say. */
function boxSide(surface: BodySurface, point: Vec): number {
  const { low, count } = surface;
  const x = Math.floor((point[0] - low[0]) / CELL_MM), y = Math.floor((point[1] - low[1]) / CELL_MM), z = Math.floor((point[2] - low[2]) / CELL_MM);
  if (x < 0 || y < 0 || z < 0 || x >= count[0] || y >= count[1] || z >= count[2]) return OUTSIDE;
  return surface.cellSide[(x * count[1] + y) * count[2] + z]!;
}

/** Whether a point's box is wholly outside the body, so the point is: a quick answer where no skin passes through the
 * point's box, however near the skin in the next box is. False says nothing, as where the skin passes through the box. */
export function inClearBox(surface: BodySurface, x: number, y: number, z: number): boolean {
  const { low, count } = surface, i = Math.floor((x - low[0]) / CELL_MM), j = Math.floor((y - low[1]) / CELL_MM), k = Math.floor((z - low[2]) / CELL_MM);
  if (i < 0 || j < 0 || k < 0 || i >= count[0] || j >= count[1] || k >= count[2]) return true;
  return surface.cellSide[(i * count[1] + j) * count[2] + k] === OUTSIDE;
}

/** How far a point is from a triangle, squared, its corners read from `p` at `a`, `b` and `c`. After Ericson, Real-Time
 * Collision Detection (2005), section 5.1.5: the nearest point is a corner, on an edge or on the face, told apart by the
 * point's place against each edge. Written out a number at a time, as it is asked of every triangle near a point. */
function distanceSquared(p0: number, p1: number, p2: number, p: Float32Array, a: number, b: number, c: number): number {
  const a0 = p[a]!, a1 = p[a + 1]!, a2 = p[a + 2]!, b0 = p[b]!, b1 = p[b + 1]!, b2 = p[b + 2]!, c0 = p[c]!, c1 = p[c + 1]!, c2 = p[c + 2]!;
  const ab0 = b0 - a0, ab1 = b1 - a1, ab2 = b2 - a2, ac0 = c0 - a0, ac1 = c1 - a1, ac2 = c2 - a2, ap0 = p0 - a0, ap1 = p1 - a1, ap2 = p2 - a2;
  const d1 = ab0 * ap0 + ab1 * ap1 + ab2 * ap2, d2 = ac0 * ap0 + ac1 * ap1 + ac2 * ap2;
  if (d1 <= 0 && d2 <= 0) return ap0 * ap0 + ap1 * ap1 + ap2 * ap2;
  const bp0 = p0 - b0, bp1 = p1 - b1, bp2 = p2 - b2, d3 = ab0 * bp0 + ab1 * bp1 + ab2 * bp2, d4 = ac0 * bp0 + ac1 * bp1 + ac2 * bp2;
  if (d3 >= 0 && d4 <= d3) return bp0 * bp0 + bp1 * bp1 + bp2 * bp2;
  const away = (base0: number, base1: number, base2: number, edge0: number, edge1: number, edge2: number, share: number) => {
    const off0 = p0 - base0 - edge0 * share, off1 = p1 - base1 - edge1 * share, off2 = p2 - base2 - edge2 * share;
    return off0 * off0 + off1 * off1 + off2 * off2;
  };
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return away(a0, a1, a2, ab0, ab1, ab2, d1 / (d1 - d3));
  const cp0 = p0 - c0, cp1 = p1 - c1, cp2 = p2 - c2, d5 = ab0 * cp0 + ab1 * cp1 + ab2 * cp2, d6 = ac0 * cp0 + ac1 * cp1 + ac2 * cp2;
  if (d6 >= 0 && d5 <= d6) return cp0 * cp0 + cp1 * cp1 + cp2 * cp2;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return away(a0, a1, a2, ac0, ac1, ac2, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return away(b0, b1, b2, c0 - b0, c1 - b1, c2 - b2, (d4 - d3) / (d4 - d3 + d5 - d6));
  const n0 = ab1 * ac2 - ab2 * ac1, n1 = ab2 * ac0 - ab0 * ac2, n2 = ab0 * ac1 - ab1 * ac0, height = n0 * ap0 + n1 * ap1 + n2 * ap2;
  return height * height / (n0 * n0 + n1 * n1 + n2 * n2);
}

/** How far, mm, a point is moved sideways before a line is drawn through it, a different way each try. The body's two
 * halves meet on a plane of skin edges, and a line lying exactly in an edge crosses it once, twice or not at all by the
 * rounding; something worn is often placed exactly on that plane. Moved a thousandth of a millimetre the line misses
 * the edges, and the answer is that of the point itself unless the skin is that close. */
const NUDGES_MM: readonly (readonly [number, number])[] = [[0.00137, 0.00091], [-0.00211, 0.00173], [0.00319, -0.00257]];

/** Whether a point is inside the body: a line through it, fore and aft (along x), crosses the skin an odd number of
 * times ahead of the point, and as the skin is closed, an odd number behind it too. Where the two disagree the line
 * ran along an edge, and it is drawn again a little to one side. Only the triangles listed in the column the line runs
 * down are read: any the line passes through are listed there, as its y and z are within their extents. */
export function insideBody(surface: BodySurface, point: Vec): boolean {
  const side = boxSide(surface, point);
  if (side) return side === INSIDE;
  const { low, count, positions: p } = surface, { indices } = surface.skin, columns = surface.columns.made ??= columnsOf(surface);
  const ny = count[1] * COLUMNS_A_BOX, nz = count[2] * COLUMNS_A_BOX;
  let ahead = 0;
  for (const [nudgeY, nudgeZ] of NUDGES_MM) {
    const y = point[1] + nudgeY, z = point[2] + nudgeZ;
    const columnY = Math.floor((y - low[1]) / COLUMN_MM), columnZ = Math.floor((z - low[2]) / COLUMN_MM);
    if (columnY < 0 || columnZ < 0 || columnY >= ny || columnZ >= nz) return false;
    const column = columnY * nz + columnZ;
    let behind = 0;
    ahead = 0;
    for (let k = columns.start[column]!; k < columns.start[column + 1]!; k++) {
      const t = columns.triangles[k]! * 3, a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
      const ay = p[a + 1]!, az = p[a + 2]!, by = p[b + 1]!, bz = p[b + 2]!, cy = p[c + 1]!, cz = p[c + 2]!;
      // The triangle seen along x: the line passes through it when it is on the same side of all three edges.
      const ab = (by - ay) * (z - az) - (bz - az) * (y - ay), bc = (cy - by) * (z - bz) - (cz - bz) * (y - by), ca = (ay - cy) * (z - cz) - (az - cz) * (y - cy);
      if (!((ab > 0 && bc > 0 && ca > 0) || (ab < 0 && bc < 0 && ca < 0))) continue;
      // Where the line meets the triangle's plane, from the same three numbers as shares of its corners.
      const x = (bc * p[a]! + ca * p[b]! + ab * p[c]!) / (ab + bc + ca);
      if (x > point[0]) ahead++;
      else behind++;
    }
    if (ahead % 2 === behind % 2) break;
  }
  return ahead % 2 === 1;
}

/**
 * How far a point is from the skin, mm: positive outside the body, negative inside it. Only skin within `withinMm` is
 * looked for, so a point further away than that reads `withinMm` outside, or `-withinMm` inside.
 */
export function skinDistance(surface: BodySurface, point: Vec, withinMm = 60): number {
  return skinNearest(surface, point, withinMm).distanceMm;
}

/**
 * How far a point is from the skin, as skinDistance reads it, the group that moves the nearest skin most (the body
 * group's index in BODY.groups) and the nearest triangle (its place in the skin's triangles), each -1 where no skin is
 * within `withinMm`. Something worn rests on some of the body and not the rest, so where it is inside the skin it is the
 * group there that says whether it may be; the triangle says which part of the skin it is, finer than its group.
 */
export function skinNearest(surface: BodySurface, point: Vec, withinMm = 60): { distanceMm: number; group: number; triangle: number } {
  const { low, count, cellStart, cellTriangles, marks, question, positions } = surface, { indices } = surface.skin;
  const from = [0, 1, 2].map(axis => Math.max(0, Math.floor((point[axis]! - withinMm - low[axis]!) / CELL_MM)));
  const to = [0, 1, 2].map(axis => Math.min(count[axis]! - 1, Math.floor((point[axis]! + withinMm - low[axis]!) / CELL_MM)));
  let nearest = withinMm * withinMm, group = -1, triangle = -1;
  const mark = ++question.count;
  for (let x = from[0]!; x <= to[0]!; x++) for (let y = from[1]!; y <= to[1]!; y++) for (let z = from[2]!; z <= to[2]!; z++) {
    const cell = (x * count[1] + y) * count[2] + z;
    for (let k = cellStart[cell]!; k < cellStart[cell + 1]!; k++) {
      const t = cellTriangles[k]!;
      if (marks[t] === mark) continue;
      marks[t] = mark;
      const away = distanceSquared(point[0], point[1], point[2], positions, indices[t * 3]! * 3, indices[t * 3 + 1]! * 3, indices[t * 3 + 2]! * 3);
      if (away < nearest) { nearest = away; triangle = t; group = surface.skin.groups[indices[t * 3]! * 4]!; }
    }
  }
  return { distanceMm: (insideBody(surface, point) ? -1 : 1) * Math.sqrt(nearest), group, triangle };
}

/**
 * How far a point is from the nearest skin of each class, signed as skinNearest reads it, Infinity for a class with
 * no skin within `withinMm`. `bitsOf` gives the classes a triangle belongs to as bits; a triangle may belong to several
 * and the classes overlap, so each keeps its own running nearest rather than only the one nearest triangle's.
 */
export function skinNearestByClass(surface: BodySurface, point: Vec, withinMm: number, bitsOf: (triangle: number) => number, classBits: readonly number[]): number[] {
  const { low, count, cellStart, cellTriangles, marks, question, positions } = surface, { indices } = surface.skin;
  const from = [0, 1, 2].map(axis => Math.max(0, Math.floor((point[axis]! - withinMm - low[axis]!) / CELL_MM)));
  const to = [0, 1, 2].map(axis => Math.min(count[axis]! - 1, Math.floor((point[axis]! + withinMm - low[axis]!) / CELL_MM)));
  const nearest = classBits.map(() => withinMm * withinMm), found = classBits.map(() => false);
  const mark = ++question.count;
  for (let x = from[0]!; x <= to[0]!; x++) for (let y = from[1]!; y <= to[1]!; y++) for (let z = from[2]!; z <= to[2]!; z++) {
    const cell = (x * count[1] + y) * count[2] + z;
    for (let k = cellStart[cell]!; k < cellStart[cell + 1]!; k++) {
      const t = cellTriangles[k]!;
      if (marks[t] === mark) continue;
      marks[t] = mark;
      const bits = bitsOf(t);
      if (!bits) continue;
      const away = distanceSquared(point[0], point[1], point[2], positions, indices[t * 3]! * 3, indices[t * 3 + 1]! * 3, indices[t * 3 + 2]! * 3);
      for (let c = 0; c < classBits.length; c++) if ((bits & classBits[c]!) && away < nearest[c]!) { nearest[c] = away; found[c] = true; }
    }
  }
  const sign = insideBody(surface, point) ? -1 : 1;
  return nearest.map((d, c) => found[c] ? sign * Math.sqrt(d) : Infinity);
}

/** The groups a cut is taken through, by name: `spine` matches every piece of the spine, `upperarm.L` one group. */
export type GroupFilter = readonly string[];
const groupsMatching = (names: GroupFilter): Set<number> => new Set(BODY.groups.flatMap((group, i) => names.some(name => group.name === name || group.name.startsWith(name)) ? [i] : []));

/**
 * Where a flat cut through the body meets the skin: the points at which the plane through `at`, square to `normal`,
 * crosses the edges of the skin's triangles. Only triangles all of whose corners move most with one of the named groups
 * are cut, so a cut through the chest leaves out an arm lying across it. The points are in no order: `hullAround` puts a
 * taut line round them.
 */
export function cutPoints(surface: BodySurface, at: Vec, normal: Vec, groups: GroupFilter): Vec[] {
  const { skin, positions } = surface, wanted = groupsMatching(groups), out: Vec[] = [];
  const height = (i: number) => (positions[i * 3]! - at[0]) * normal[0] + (positions[i * 3 + 1]! - at[1]) * normal[1] + (positions[i * 3 + 2]! - at[2]) * normal[2];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const ids = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!ids.every(i => wanted.has(skin.groups[i * 4]!))) continue;
    const heights = ids.map(height);
    for (let k = 0; k < 3; k++) {
      const [i, j] = [ids[k]!, ids[(k + 1) % 3]!], [hi, hj] = [heights[k]!, heights[(k + 1) % 3]!];
      if ((hi < 0) === (hj < 0)) continue;
      const share = hi / (hi - hj);
      out.push([0, 1, 2].map(axis => positions[i * 3 + axis]! + (positions[j * 3 + axis]! - positions[i * 3 + axis]!) * share) as unknown as Vec);
    }
  }
  return out;
}

/**
 * The taut line round points that lie in one plane: their convex hull, as a strap pulled snug lies, bridging the
 * hollows. `across` and `up` are two directions in the plane, square to each other; the line goes round from `across`
 * toward `up`, starting at the point furthest against `across`. Andrew's monotone chain.
 */
export function hullAround(points: readonly Vec[], across: Vec, up: Vec): Vec[] {
  const flat = points.map(point => ({ point, u: dot(point, across), v: dot(point, up) })).sort((a, b) => a.u - b.u || a.v - b.v);
  if (flat.length < 3) return flat.map(item => item.point);
  const turn = (o: typeof flat[number], a: typeof flat[number], b: typeof flat[number]) => (a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u);
  const half = (items: typeof flat) => {
    const chain: typeof flat = [];
    for (const item of items) {
      while (chain.length >= 2 && turn(chain[chain.length - 2]!, chain[chain.length - 1]!, item) <= 0) chain.pop();
      chain.push(item);
    }
    return chain.slice(0, -1);
  };
  return [...half(flat), ...half([...flat].reverse())].map(item => item.point);
}
