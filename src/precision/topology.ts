/* The faces and edges of a solid, in the local coordinates of its display mesh.
 * They name what a pick landed on and measure it exactly. An analytic solid's are
 * worked out from its dimensions; a kernel solid's are the B-rep's own. */
import { edgeKey, faceKey } from '../kernel/references';
import type { KernelSolid } from '../kernel/types';
import { frameOf, planeFrames, sectionAreaMm2, sectionCorners, type SolidFeature, type StackSection, type Vec3 } from './model';
import { closedProfile, type ProfileOutline, type UV } from './profile';
import { edgeNames, faceLabels, type FeatureHistory } from './topologyLabels';

export interface FaceInfo {
  key: string;
  label: string;
  areaMm2: number;
  /** A sketch can be drawn on it. */
  flat?: boolean;
}
export interface EdgeInfo {
  key: string;
  label: string;
  lengthMm: number;
  /** A polyline for drawing and picking. */
  points: Vec3[];
}
export interface Topology {
  faces: FaceInfo[];
  edges: EdgeInfo[];
  /** The face a surface point belongs to, given the surface normal and the
   * display mesh triangle there. */
  faceAt: (point: Vec3, normal: Vec3, triangle?: number) => string;
}

const CIRCLE_SEGMENTS = 64;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = <T,>(count: number, at: (t: number) => T): T[] => Array.from({ length: count + 1 }, (_, i) => at(i / count));

/** A box with one corner at `min`; extrusions and boxes differ only in that and in their axes. */
function boxTopology(size: Vec3, axes: { u: Vec3; v: Vec3; n: Vec3 }, min: Vec3, names: string[]): Topology {
  const local = (a: number, b: number, c: number) => [0, 1, 2].map(i => axes.u[i] * a + axes.v[i] * b + axes.n[i] * c) as unknown as Vec3;
  const directions = [axes.u, axes.v, axes.n];
  const faces: FaceInfo[] = names.map((label, index) => {
    const axis = Math.floor(index / 2);
    return { key: `face-${index}`, label, areaMm2: size.filter((_, i) => i !== axis).reduce((a, b) => a * b, 1), flat: true };
  });
  const edges: EdgeInfo[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const [p, q] = [0, 1, 2].filter(i => i !== axis);
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const end = (t: number) => {
        const at = [...min] as number[];
        at[axis] += t * size[axis]; at[p] += i * size[p]; at[q] += j * size[q];
        return local(at[0], at[1], at[2]);
      };
      edges.push({ key: `edge-${edges.length}`, label: `Edge ${edges.length + 1}`, lengthMm: size[axis], points: [end(0), end(1)] });
    }
  }
  return {
    faces,
    edges,
    faceAt: (_, normal) => {
      const along = directions.map(direction => dot(normal, direction));
      const axis = along.reduce((best, value, i) => Math.abs(value) > Math.abs(along[best]) ? i : best, 0);
      return `face-${axis * 2 + (along[axis] > 0 ? 1 : 0)}`;
    },
  };
}

function cylinderTopology(radius: number, length: number): Topology {
  const cap = Math.PI * radius ** 2, rim = 2 * Math.PI * radius;
  const circle = (z: number) => along(CIRCLE_SEGMENTS, t => [radius * Math.cos(t * 2 * Math.PI), radius * Math.sin(t * 2 * Math.PI), z] as Vec3);
  return {
    faces: [
      { key: 'face-bottom', label: 'Bottom cap', areaMm2: cap },
      { key: 'face-top', label: 'Top cap', areaMm2: cap },
      { key: 'face-side', label: 'Curved side', areaMm2: rim * length },
    ],
    edges: [
      { key: 'edge-bottom', label: 'Bottom rim', lengthMm: rim, points: circle(-length / 2) },
      { key: 'edge-top', label: 'Top rim', lengthMm: rim, points: circle(length / 2) },
    ],
    faceAt: (_, normal) => Math.abs(normal[2]) > 0.9 ? `face-${normal[2] > 0 ? 'top' : 'bottom'}` : 'face-side',
  };
}

/** Screws, nuts and motors: prisms on one axis. An end face is named by its height, a
 * side by its section, counted from the bottom. */
function stackTopology(baseMm: number, sections: StackSection[]): Topology {
  const heights = sections.reduce((all, section) => [...all, all[all.length - 1] + section.lengthMm], [baseMm]);
  const faces: FaceInfo[] = [], edges: EdgeInfo[] = [];
  const edge = (lengthMm: number, points: Vec3[]) => edges.push({ key: `edge-${edges.length}`, label: `Edge ${edges.length + 1}`, lengthMm, points });
  const circle = (radius: number, z: number) => edge(2 * Math.PI * radius, along(CIRCLE_SEGMENTS, t => [radius * Math.cos(t * 2 * Math.PI), radius * Math.sin(t * 2 * Math.PI), z] as Vec3));
  // The area of a section's lower and upper ends, which differ where it is a cone.
  const end = (section: StackSection, sizeMm: number) => sectionAreaMm2({ shape: section.shape, sizeMm, boreMm: null, lengthMm: section.lengthMm });
  const solid = sections.map(section => end(section, section.sizeMm));
  const under = sections.map(section => end(section, section.fromSizeMm ?? section.sizeMm));
  sections.forEach((section, i) => {
    const [low, high] = [heights[i], heights[i + 1]];
    if (section.shape === 'circle') {
      circle((section.fromSizeMm ?? section.sizeMm) / 2, low);
      circle(section.sizeMm / 2, high);
    } else {
      const corners = sectionCorners(section);
      corners.forEach(([x, y], n) => {
        const [u, v] = corners[(n + 1) % corners.length];
        for (const z of [low, high]) edge(Math.hypot(u - x, v - y), [[x, y, z], [u, v, z]]);
        edge(section.lengthMm, [[x, y, low], [x, y, high]]);
      });
    }
    if (section.boreMm) { circle(section.boreMm / 2, low); circle(section.boreMm / 2, high); }
  });
  const bore = (section: StackSection) => section.boreMm ? Math.PI * section.boreMm ** 2 / 4 : 0;
  faces.push({ key: 'face-0', label: 'Bottom face', areaMm2: under[0] - bore(sections[0]) });
  for (let i = 1; i < sections.length; i++) faces.push({ key: `face-${i}`, label: `Step face ${i}`, areaMm2: Math.abs(under[i] - solid[i - 1]) });
  faces.push({ key: `face-${sections.length}`, label: 'Top face', areaMm2: solid[sections.length - 1] - bore(sections[sections.length - 1]) });
  sections.forEach((section, i) => {
    const perimeter = section.shape === 'circle' ? Math.PI * (section.sizeMm + (section.fromSizeMm ?? section.sizeMm)) / 2 : section.shape === 'hexagon' ? 2 * Math.sqrt(3) * section.sizeMm : 4 * section.sizeMm;
    // A cone's side is slanted.
    const slant = Math.hypot(section.lengthMm, (section.sizeMm - (section.fromSizeMm ?? section.sizeMm)) / 2);
    faces.push({ key: `face-side-${i}`, label: sections.length > 1 ? `Side ${i + 1}` : 'Side', areaMm2: perimeter * slant });
    if (section.boreMm) faces.push({ key: `face-bore-${i}`, label: sections.length > 1 ? `Bore ${i + 1}` : 'Bore', areaMm2: Math.PI * section.boreMm * section.lengthMm });
  });
  return {
    faces,
    edges,
    faceAt: (point, normal) => {
      // A countersunk head's side leans 41 to 45 degrees, well short of a flat face.
      if (Math.abs(normal[2]) > 0.9) {
        const gaps = heights.map(z => Math.abs(z - point[2]));
        return `face-${gaps.indexOf(Math.min(...gaps))}`;
      }
      const i = Math.max(0, Math.min(sections.length - 1, heights.findIndex((z, n) => n > 0 && point[2] <= z + 1e-6) - 1));
      const { boreMm, sizeMm } = sections[i];
      return boreMm && Math.hypot(point[0], point[1]) < (boreMm + sizeMm) / 4 ? `face-bore-${i}` : `face-side-${i}`;
    },
  };
}

interface Curve { length: number; at: (t: number) => UV; distance: (p: UV) => number }

function curves(profile: ProfileOutline): Curve[] {
  const points = new Map(profile.points.map(point => [point.id, point.uv]));
  const gap = (a: UV, b: UV) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return profile.entities.map(edge => {
    if (edge.kind === 'circle') {
      const [u, v] = points.get(edge.center)!, { radius } = edge;
      return {
        length: 2 * Math.PI * radius,
        at: t => [u + radius * Math.cos(t * 2 * Math.PI), v + radius * Math.sin(t * 2 * Math.PI)] as UV,
        distance: p => Math.abs(gap(p, [u, v]) - radius),
      };
    }
    const a = points.get(edge.start)!, b = points.get(edge.end)!;
    if (edge.kind === 'line') {
      const delta: UV = [b[0] - a[0], b[1] - a[1]], length = gap(a, b);
      const at = (t: number): UV => [a[0] + delta[0] * t, a[1] + delta[1] * t];
      return { length, at, distance: p => gap(p, at(Math.max(0, Math.min(1, ((p[0] - a[0]) * delta[0] + (p[1] - a[1]) * delta[1]) / length ** 2)))) };
    }
    const c = points.get(edge.center)!, radius = gap(a, c);
    const start = Math.atan2(a[1] - c[1], a[0] - c[0]);
    let sweep = (Math.atan2(b[1] - c[1], b[0] - c[0]) - start + Math.PI * 2) % (Math.PI * 2);
    if (edge.clockwise) sweep -= Math.PI * 2;
    const at = (t: number): UV => [c[0] + radius * Math.cos(start + sweep * t), c[1] + radius * Math.sin(start + sweep * t)];
    return {
      length: radius * Math.abs(sweep),
      at,
      distance: p => {
        const angle = Math.atan2(p[1] - c[1], p[0] - c[0]);
        const travel = ((angle - start) * Math.sign(sweep) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        return travel <= Math.abs(sweep) ? Math.abs(gap(p, c) - radius) : Math.min(gap(p, a), gap(p, b));
      },
    };
  });
}

function profileTopology(feature: Extract<SolidFeature, { kind: 'profile-extrusion' }>): Topology {
  const { origin, u, v, n } = frameOf(feature.plane), depth = feature.depthMm;
  const sides = curves(feature.profile), area = closedProfile(feature.profile).areaMm2;
  const local = ([a, b]: UV, w: number) => [0, 1, 2].map(i => origin[i] + u[i] * a + v[i] * b + n[i] * w) as unknown as Vec3;
  const lines = feature.profile.entities.map(edge => edge.kind === 'line');
  const edges: EdgeInfo[] = [];
  const edge = (lengthMm: number, points: Vec3[]) => edges.push({ key: `edge-${edges.length}`, label: `Edge ${edges.length + 1}`, lengthMm, points });
  for (const w of [0, depth]) sides.forEach((side, i) => edge(side.length, along(lines[i] ? 1 : CIRCLE_SEGMENTS, t => local(side.at(t), w))));
  // A circle has no corner, so no edge runs between its two rims.
  sides.forEach((side, i) => { if (feature.profile.entities[i].kind !== 'circle') edge(depth, [local(side.at(0), 0), local(side.at(0), depth)]); });
  return {
    faces: [
      { key: 'face-start', label: 'Sketch face', areaMm2: area, flat: true },
      { key: 'face-end', label: 'Extruded face', areaMm2: area, flat: true },
      ...sides.map((side, i) => ({ key: `face-side-${i}`, label: `${lines[i] ? 'Side' : 'Curved side'} ${i + 1}`, areaMm2: side.length * depth, flat: lines[i] })),
    ],
    edges,
    faceAt: (point, normal) => {
      const facing = dot(normal, n);
      if (Math.abs(facing) > 0.9) return facing > 0 ? 'face-end' : 'face-start';
      const at: UV = [dot(point, u) - dot(origin, u), dot(point, v) - dot(origin, v)];
      const distances = sides.map(side => side.distance(at));
      return `face-side-${distances.indexOf(Math.min(...distances))}`;
    },
  };
}

function kernelTopology(solid: KernelSolid, history: FeatureHistory): Topology {
  const owners = new Array<string>(solid.indices.length / 3);
  for (const face of solid.faces) owners.fill(faceKey(face.ref), face.triangleStart, face.triangleStart + face.triangleCount);
  const points = (flat: Float32Array) => Array.from({ length: flat.length / 3 }, (_, i) => [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]] as Vec3);
  return {
    faces: faceLabels(solid, history).map(({ key, label, item }) => ({ key, label, areaMm2: item.areaMm2, flat: item.surface === 'plane' })),
    edges: edgeNames(solid, history).map(({ label, item }) => ({ key: edgeKey(item.ref!), label, lengthMm: item.lengthMm, points: points(item.points) })),
    faceAt: (_, __, triangle) => owners[triangle!],
  };
}

export function solidTopology(feature: SolidFeature): Topology {
  if (feature.kind === 'mesh') return kernelTopology(feature.solid, feature.history);
  if (feature.kind === 'profile-extrusion') return profileTopology(feature);
  if (feature.kind === 'cylinder') return cylinderTopology(feature.radius, feature.length);
  if (feature.kind === 'stack') return stackTopology(feature.baseMm, feature.sections);
  const [x, y, z] = feature.size;
  if (feature.kind === 'box') {
    return boxTopology(feature.size, { u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] }, [-x / 2, -y / 2, -z / 2],
      ['Left face', 'Right face', 'Front face', 'Back face', 'Bottom face', 'Top face']);
  }
  return boxTopology(feature.size, planeFrames[feature.plane], [0, 0, 0],
    ['Side 1', 'Side 2', 'Side 3', 'Side 4', 'Sketch face', 'Extruded face']);
}
