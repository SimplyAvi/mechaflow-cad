import { Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Vec3 } from './model';

/*
 * What a part can be mated by when it is picked up and dropped: its flat faces and its round
 * ones (a hole, or a shaft that goes into one). They are read from the triangles that are drawn,
 * so every kind of solid has them, whether it came from the kernel or is a plain box. Targets are
 * found once per mesh in its own coordinates and carried into the world when they are compared.
 * Lengths are millimetres.
 */

/** A flat face: a point on it, and the direction that points out of the material. */
export interface FaceTarget {
  kind: 'face';
  /** The triangles of the mesh that make it up. */
  triangles: number[];
  center: Vec3;
  normal: Vec3;
  areaMm2: number;
  /** Half the extent along two directions in its plane, for reaching a point beside it. */
  halfU: number;
  halfV: number;
  u: Vec3;
  v: Vec3;
}
/** A round face: a point on its axis, the axis, and which side the material is on. */
export interface RoundTarget {
  kind: 'round';
  triangles: number[];
  /** The middle of the face along its axis, on the axis. */
  center: Vec3;
  axis: Vec3;
  radiusMm: number;
  lengthMm: number;
  /** True for a hole: the material is outside the axis. A shaft has it inside. */
  hole: boolean;
}
export type LocalTarget = FaceTarget | RoundTarget;
/** A target placed in the world, and whose it is. */
export type Target = LocalTarget & { instanceId: string };

const v3 = (value: Vec3) => new Vector3(value[0], value[1], value[2]);
const tuple = (value: Vector3): Vec3 => [value.x, value.y, value.z];
const WELD = 1e-3;
/** How near a point must be to a face or an axis to count as on it. */
const AT_MM = 0.5;
const PLANAR_COS = Math.cos(1 * Math.PI / 180);
const PLANE_OFFSET_MM = 5e-3;
/** A round face is one that turns through at least this much, so a fillet is not taken for a hole. */
const MIN_ARC_RAD = 300 * Math.PI / 180;
const NEIGHBOR_COS = Math.cos(20 * Math.PI / 180);

interface Mesh { positions: ArrayLike<number>; indices: ArrayLike<number> }
const meshOf = (geometry: BufferGeometry): Mesh => {
  const positions = geometry.getAttribute('position').array;
  const index = geometry.getIndex();
  if (index) return { positions, indices: index.array };
  return { positions, indices: Array.from({ length: positions.length / 3 }, (_, i) => i) };
};

/** The faces and round faces of a mesh, in its own coordinates. */
export function targetsOfMesh(geometry: BufferGeometry): LocalTarget[] {
  const { positions, indices } = meshOf(geometry);
  const count = Math.floor(indices.length / 3);
  const point = (vertex: number) => new Vector3(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
  // Weld vertices that share a place, so triangles from separate faces still know their neighbours.
  const welded = new Map<string, number>();
  const corner = (vertex: number) => {
    const p = point(vertex);
    const key = [p.x, p.y, p.z].map(value => Math.round(value / WELD)).join(',');
    let id = welded.get(key);
    if (id === undefined) welded.set(key, id = welded.size);
    return id;
  };
  const corners: number[][] = [], normals: Vector3[] = [], areas: number[] = [], planeOffsets: number[] = [];
  const byEdge = new Map<string, number[]>();
  for (let t = 0; t < count; t++) {
    const ids = [0, 1, 2].map(i => indices[t * 3 + i]);
    corners.push(ids.map(corner));
    const [a, b, c] = ids.map(point);
    const cross = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    areas.push(cross.length() / 2);
    const normal = cross.lengthSq() > 0 ? cross.normalize() : new Vector3(0, 0, 1);
    normals.push(normal);
    planeOffsets.push(normal.dot(a));
    for (let i = 0; i < 3; i++) {
      const [p, q] = [corners[t][i], corners[t][(i + 1) % 3]];
      const key = p < q ? `${p}-${q}` : `${q}-${p}`;
      (byEdge.get(key) ?? byEdge.set(key, []).get(key)!).push(t);
    }
  }
  const neighbors = (t: number) => [0, 1, 2].flatMap(i => {
    const [p, q] = [corners[t][i], corners[t][(i + 1) % 3]];
    return byEdge.get(p < q ? `${p}-${q}` : `${q}-${p}`)!.filter(other => other !== t);
  });

  const inGroup = new Set<number>();
  /** The share of a group's outline that meets its neighbours without a crease. */
  const smoothShare = (group: number[], normal: Vector3): number => {
    group.forEach(t => inGroup.add(t));
    let smooth = 0, total = 0;
    for (const t of group) {
      for (let i = 0; i < 3; i++) {
        const [p, q] = [corners[t][i], corners[t][(i + 1) % 3]];
        const across = byEdge.get(p < q ? `${p}-${q}` : `${q}-${p}`)!.filter(other => other !== t);
        if (across.length && across.every(other => inGroup.has(other))) continue;
        const length = point(indices[t * 3 + i]).distanceTo(point(indices[t * 3 + (i + 1) % 3]));
        total += length;
        if (across.length === 1 && normals[across[0]].dot(normal) >= NEIGHBOR_COS) smooth += length;
      }
    }
    group.forEach(t => inGroup.delete(t));
    return total ? smooth / total : 0;
  };
  const seen = new Uint8Array(count);
  const targets: LocalTarget[] = [];
  // Flat faces: neighbours on the same plane.
  for (let start = 0; start < count; start++) {
    if (seen[start] || areas[start] < 1e-9) continue;
    const group = [start];
    seen[start] = 1;
    for (let i = 0; i < group.length; i++) {
      for (const other of neighbors(group[i])) {
        if (seen[other] || areas[other] < 1e-9) continue;
        if (normals[other].dot(normals[start]) < PLANAR_COS || Math.abs(planeOffsets[other] - planeOffsets[start]) > PLANE_OFFSET_MM) continue;
        seen[other] = 1;
        group.push(other);
      }
    }
    // A strip of a curved side is flat to the eye of a triangle but runs into its neighbours smoothly.
    if (smoothShare(group, normals[start]) > 0.5) continue;
    targets.push(flatFace(group, normals[start], point, indices));
  }
  // Round faces: what is left, grouped by gently turning neighbours that all lie about one axis.
  const flat = new Set(targets.flatMap(target => target.triangles));
  const round = new Uint8Array(count);
  for (let start = 0; start < count; start++) {
    if (round[start] || flat.has(start) || areas[start] < 1e-9) continue;
    const group = [start];
    round[start] = 1;
    for (let i = 0; i < group.length; i++) {
      for (const other of neighbors(group[i])) {
        if (round[other] || flat.has(other) || areas[other] < 1e-9) continue;
        if (normals[other].dot(normals[group[i]]) < NEIGHBOR_COS) continue;
        round[other] = 1;
        group.push(other);
      }
    }
    const found = roundFace(group, normals, point, indices);
    if (found) targets.push(found);
  }
  return targets;
}

function flatFace(group: number[], normal: Vector3, point: (vertex: number) => Vector3, indices: ArrayLike<number>): FaceTarget {
  const centroid = new Vector3();
  let area = 0;
  for (const t of group) {
    const [a, b, c] = [0, 1, 2].map(i => point(indices[t * 3 + i]));
    const size = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).length() / 2;
    centroid.addScaledVector(a.clone().add(b).add(c).divideScalar(3), size);
    area += size;
  }
  centroid.divideScalar(area || 1);
  const u = Math.abs(normal.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  u.addScaledVector(normal, -u.dot(normal)).normalize();
  const v = new Vector3().crossVectors(normal, u);
  let halfU = 0, halfV = 0;
  for (const t of group) {
    for (let i = 0; i < 3; i++) {
      const offset = point(indices[t * 3 + i]).sub(centroid);
      halfU = Math.max(halfU, Math.abs(offset.dot(u)));
      halfV = Math.max(halfV, Math.abs(offset.dot(v)));
    }
  }
  return { kind: 'face', triangles: group, center: tuple(centroid), normal: tuple(normal), areaMm2: area, halfU, halfV, u: tuple(u), v: tuple(v) };
}

/** A cylinder's axis from its triangles, or null when they do not lie about one. */
function roundFace(group: number[], normals: Vector3[], point: (vertex: number) => Vector3, indices: ArrayLike<number>): RoundTarget | null {
  if (group.length < 12) return null;
  // The axis is perpendicular to every normal: take it from the two that differ the most.
  const first = normals[group[0]];
  let far = first, widest = 1;
  for (const t of group) {
    const d = Math.abs(normals[t].dot(first));
    if (d < widest) { widest = d; far = normals[t]; }
  }
  if (widest > 0.98) return null;
  const axis = new Vector3().crossVectors(first, far).normalize();
  if (group.some(t => Math.abs(normals[t].dot(axis)) > 0.02)) return null;
  // Points on the surface give the middle of the circle and its radius.
  const vertices = group.flatMap(t => [0, 1, 2].map(i => point(indices[t * 3 + i])));
  const along = vertices.map(vertex => vertex.dot(axis));
  const low = Math.min(...along), high = Math.max(...along);
  // Least squares circle in the plane across the axis, by the centroid of the rim points.
  const u = Math.abs(axis.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  u.addScaledVector(axis, -u.dot(axis)).normalize();
  const v = new Vector3().crossVectors(axis, u);
  const planar = vertices.map(vertex => [vertex.dot(u), vertex.dot(v)] as const);
  const [cu, cv] = fitCircle(planar);
  const radii = planar.map(([x, y]) => Math.hypot(x - cu, y - cv));
  const radius = radii.reduce((a, b) => a + b, 0) / radii.length;
  if (!(radius > 1e-6) || radii.some(r => Math.abs(r - radius) > Math.max(0.01, radius * 0.02))) return null;
  // It must go most of the way round, or it is only a rounded edge.
  const angles = planar.map(([x, y]) => Math.atan2(y - cv, x - cu)).sort((a, b) => a - b);
  let gap = angles[0] + Math.PI * 2 - angles[angles.length - 1];
  for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i - 1]);
  if (Math.PI * 2 - gap < MIN_ARC_RAD) return null;
  const centre = u.clone().multiplyScalar(cu).addScaledVector(v, cv).addScaledVector(axis, (low + high) / 2);
  // A hole's surface faces its axis; a shaft's faces away.
  const sample = group[0], at = point(indices[sample * 3]);
  const radial = at.clone().sub(centre).addScaledVector(axis, -at.clone().sub(centre).dot(axis));
  return { kind: 'round', triangles: group, center: tuple(centre), axis: tuple(axis), radiusMm: radius, lengthMm: high - low, hole: normals[sample].dot(radial) < 0 };
}

/** The circle through a ring of points, as the algebraic least squares fit. */
function fitCircle(points: readonly (readonly [number, number])[]): [number, number] {
  const n = points.length;
  let sx = 0, sy = 0;
  for (const [x, y] of points) { sx += x; sy += y; }
  const mx = sx / n, my = sy / n;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of points) {
    const a = x - mx, b = y - my;
    suu += a * a; svv += b * b; suv += a * b;
    suuu += a ** 3; svvv += b ** 3; suvv += a * b * b; svuu += b * a * a;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-12) return [mx, my];
  const p = (suuu + suvv) / 2, q = (svvv + svuu) / 2;
  return [mx + (p * svv - q * suv) / det, my + (q * suu - p * suv) / det];
}

/** Which face or round face a triangle belongs to. */
export function targetOfTriangle(targets: LocalTarget[], triangle: number): LocalTarget | null {
  return targets.find(target => target.triangles.includes(triangle)) ?? null;
}

/** A target in the world, where `matrix` is its mesh's world matrix. */
export function placeTarget(target: LocalTarget, matrix: Matrix4, instanceId: string): Target {
  const normal = (value: Vec3) => tuple(v3(value).transformDirection(matrix));
  const point = (value: Vec3) => tuple(v3(value).applyMatrix4(matrix));
  if (target.kind === 'face') return { ...target, instanceId, center: point(target.center), normal: normal(target.normal), u: normal(target.u), v: normal(target.v) };
  return { ...target, instanceId, center: point(target.center), axis: normal(target.axis) };
}

/** How a part is carried to a mate: a turn about a point, then a slide. */
export interface Fit {
  /** The part's world matrix is multiplied by this on the left. */
  transform: Matrix4;
  /** The frame the two meet in, with z along the mate's axis: where the mate's zero is. */
  frame: Matrix4;
}

const frameAt = (origin: Vector3, z: Vector3, hint: Vector3): Matrix4 => {
  const x = hint.clone().addScaledVector(z, -hint.dot(z));
  if (x.lengthSq() < 1e-9) x.set(Math.abs(z.x) < 0.9 ? 1 : 0, Math.abs(z.x) < 0.9 ? 0 : 1, 0).addScaledVector(z, -z.x * (Math.abs(z.x) < 0.9 ? 1 : 0));
  x.normalize();
  return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).setPosition(origin);
};

/**
 * Where `moving` goes to meet `base`. Faces meet with their outward directions opposed, and the
 * part is turned the least that does it; its place along the face is where it already is.
 * Round faces share an axis, and the part keeps its place along it. Null when a face and a
 * round face are asked to meet, which has no meaning.
 */
export function fitTargets(moving: Target, base: Target): Fit | null {
  if (moving.kind === 'face' && base.kind === 'face') {
    const from = v3(moving.normal).normalize(), onto = v3(base.normal).normalize().negate();
    const turn = new Quaternion().setFromUnitVectors(from, onto);
    const pivot = v3(moving.center);
    const turned = new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z).multiply(new Matrix4().makeRotationFromQuaternion(turn)).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    const onPlane = v3(base.center);
    const gap = pivot.clone().sub(onPlane).dot(v3(base.normal));
    const slide = new Matrix4().makeTranslation(...tuple(v3(base.normal).multiplyScalar(-gap)));
    const transform = slide.multiply(turned);
    const contact = pivot.clone().addScaledVector(v3(base.normal), -gap);
    return { transform, frame: frameAt(contact, v3(base.normal).normalize(), v3(base.u)) };
  }
  if (moving.kind === 'round' && base.kind === 'round') {
    const axisBase = v3(base.axis).normalize(), axisMoving = v3(moving.axis).normalize();
    const turn = new Quaternion().setFromUnitVectors(axisMoving.dot(axisBase) < 0 ? axisMoving.clone().negate() : axisMoving, axisBase);
    const pivot = v3(moving.center);
    const turned = new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z).multiply(new Matrix4().makeRotationFromQuaternion(turn)).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    // Onto the base axis, keeping the place along it.
    const toBase = v3(base.center).sub(pivot);
    const across = toBase.addScaledVector(axisBase, -toBase.dot(axisBase));
    const transform = new Matrix4().makeTranslation(across.x, across.y, across.z).multiply(turned);
    const onAxis = pivot.clone().add(across);
    return { transform, frame: frameAt(onAxis, axisBase, v3(base.axis).cross(new Vector3(0, 0, 1)).lengthSq() > 1e-6 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0)) };
  }
  return null;
}

export interface Candidate { moving: Target; base: Target; fit: Fit; cost: number }

/** How near, in millimetres, a moving target must come to a base one for them to snap. */
export interface SnapReach { distanceMm: number }

/**
 * The best pair to snap together for the dragged part's targets (already in the world, where
 * it is now) against everything else's, or null. Faces snap when they face each other within a
 * right angle and the dragged face's middle is over the other face and within reach of its
 * plane; round faces when their axes are nearly parallel and near. A smaller turn and a shorter
 * move rank first.
 */
export function bestSnap(moving: Target[], others: Target[], { distanceMm }: SnapReach): Candidate | null {
  let best: Candidate | null = null;
  for (const mine of moving) {
    for (const theirs of others) {
      if (mine.instanceId === theirs.instanceId || mine.kind !== theirs.kind) continue;
      let cost: number;
      if (mine.kind === 'face' && theirs.kind === 'face') {
        const facing = -v3(mine.normal).dot(v3(theirs.normal));
        if (facing < 0.05) continue;
        const offset = v3(mine.center).sub(v3(theirs.center));
        const gap = Math.abs(offset.dot(v3(theirs.normal)));
        const u = Math.abs(offset.dot(v3(theirs.u))), w = Math.abs(offset.dot(v3(theirs.v)));
        if (gap > distanceMm || u > theirs.halfU + distanceMm || w > theirs.halfV + distanceMm) continue;
        cost = gap + (1 - facing) * 20 + Math.max(0, u - theirs.halfU) + Math.max(0, w - theirs.halfV);
      } else if (mine.kind === 'round' && theirs.kind === 'round') {
        const parallel = Math.abs(v3(mine.axis).dot(v3(theirs.axis)));
        if (parallel < 0.9) continue;
        // A hole takes a shaft, and a hole another hole (its plate over it); two shafts have nothing to mate by.
        if (!mine.hole && !theirs.hole) continue;
        const offset = v3(mine.center).sub(v3(theirs.center));
        const across = offset.addScaledVector(v3(theirs.axis).normalize(), -offset.dot(v3(theirs.axis).normalize())).length();
        const reach = distanceMm + Math.min(mine.radiusMm, theirs.radiusMm);
        if (across > reach) continue;
        cost = across + (1 - parallel) * 20;
      } else continue;
      if (best && cost >= best.cost) continue;
      const fit = fitTargets(mine, theirs);
      if (fit) best = { moving: mine, base: theirs, fit, cost };
    }
  }
  return best;
}

/** What a target is, in a word, for saying what was picked. */
export const targetName = (target: Pick<LocalTarget, 'kind'> & { hole?: boolean }): string =>
  target.kind === 'face' ? 'face' : target.hole ? 'hole' : 'round face';

/** The face of a mesh a point lies on, or the round face whose axis it lies on, preferring one that runs along
 * `axis` and, with `round`, a round one. All in the mesh's own coordinates. Null when the point is on none. */
export function targetAt(targets: LocalTarget[], point: Vec3, axis: Vec3, round: boolean): LocalTarget | null {
  const p = v3(point), along = v3(axis).normalize();
  const found = targets.flatMap((target): { target: LocalTarget; aligned: boolean; distance: number }[] => {
    const offset = p.clone().sub(v3(target.center));
    if (target.kind === 'face') {
      const normal = v3(target.normal);
      const on = Math.abs(offset.dot(normal)) <= AT_MM && Math.abs(offset.dot(v3(target.u))) <= target.halfU + AT_MM && Math.abs(offset.dot(v3(target.v))) <= target.halfV + AT_MM;
      return on ? [{ target, aligned: Math.abs(normal.dot(along)) > 0.99, distance: offset.length() }] : [];
    }
    const direction = v3(target.axis), travel = offset.dot(direction);
    const on = offset.addScaledVector(direction, -travel).length() <= AT_MM && Math.abs(travel) <= target.lengthMm / 2 + AT_MM;
    return on ? [{ target, aligned: Math.abs(direction.dot(along)) > 0.99, distance: Math.abs(travel) }] : [];
  });
  const rank = ({ target, aligned }: (typeof found)[number]) => (aligned ? 0 : 2) + ((target.kind === 'round') === round ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b) || a.distance - b.distance)[0]?.target ?? null;
}

/** The outline of some triangles of a mesh, as pairs of points: the edges only one of them has. */
export function outlineOf(geometry: BufferGeometry, triangles: number[]): number[] {
  const { positions, indices } = meshOf(geometry);
  const point = (vertex: number) => [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
  const edges = new Map<string, number[] | null>();
  for (const triangle of triangles) {
    const corners = [0, 1, 2].map(i => point(indices[triangle * 3 + i]));
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 3];
      const key = [from, to].map(at => at.map(value => Math.round(value / WELD)).join(',')).sort().join('|');
      edges.set(key, edges.has(key) ? null : [...from, ...to]);
    });
  }
  return [...edges.values()].flatMap(edge => edge ?? []);
}
