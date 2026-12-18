/* Orthographic projection and a section of one solid, by OpenCascade hidden-line removal.
 * Runs beside `evaluate.ts`, on the solid it has just built. */
import type { OcctKernel, ShapeHandle, Vec3 as KernelVec } from 'occt-wasm';
import { axisOf, axisVector, dot3, viewBases, type Curve, type DrawingGeometry, type DrawingSurface, type Point2, type ProjectedView, type SectionView, type ViewBasis, type ViewName } from '../drawing/geometry';
import type { FaceReference } from '../precision/documents';
import type { Vec3 } from '../precision/model';

const xyz = ([x, y, z]: Vec3): KernelVec => ({ x, y, z });
const tuple = (p: KernelVec): Vec3 => [p.x, p.y, p.z];
const clean = (value: number): number => Math.abs(value) < 1e-9 ? 0 : value;
const cleaned = (v: Vec3): Vec3 => [clean(v[0]), clean(v[1]), clean(v[2])];
const SAMPLES = 64;

/** A 3D or already projected edge as a 2D curve, mapped by `flat`. */
function curveOf(kernel: OcctKernel, edge: ShapeHandle, flat: (p: Vec3) => Point2): Curve | null {
  if (kernel.curveLength(edge) < 1e-6) return null;
  const { first, last } = kernel.curveParameters(edge);
  const at = (t: number) => flat(tuple(kernel.curvePointAtParam(edge, t)));
  const type = kernel.curveType(edge);
  if (type === 'line') return { kind: 'line', a: at(first), b: at(last) };
  if (type === 'circle') {
    const data = kernel.curveData(edge);
    if (data.kind === 'circle') {
      const c = flat(tuple(data.center));
      // The same circle turns the other way when its axis points away from the viewer.
      const quarter = at(first + Math.min(Math.PI / 2, (last - first) / 2)), begin = at(first);
      const turn = (begin[0] - c[0]) * (quarter[1] - c[1]) - (begin[1] - c[1]) * (quarter[0] - c[0]);
      const from = turn >= 0 ? begin : at(last);
      const radius = Math.hypot(begin[0] - c[0], begin[1] - c[1]);
      // Seen face on it stays a circle; seen at an angle it is sampled below.
      if (Math.abs(radius - data.radius) < 1e-6 && Math.abs(Math.hypot(quarter[0] - c[0], quarter[1] - c[1]) - data.radius) < 1e-6) {
        return { kind: 'arc', c, r: data.radius, start: Math.atan2(from[1] - c[1], from[0] - c[0]), sweep: Math.min(last - first, Math.PI * 2) };
      }
    }
  }
  const points = Array.from({ length: SAMPLES + 1 }, (_, i) => at(first + (last - first) * i / SAMPLES));
  // A circle seen edge on folds back along a line: keep the line's extent.
  const [origin] = points;
  const far = points.reduce((best, p) => Math.hypot(p[0] - origin[0], p[1] - origin[1]) > Math.hypot(best[0] - origin[0], best[1] - origin[1]) ? p : best, origin);
  const length = Math.hypot(far[0] - origin[0], far[1] - origin[1]);
  if (length < 1e-6) return null;
  const along: Point2 = [(far[0] - origin[0]) / length, (far[1] - origin[1]) / length];
  if (points.every(p => Math.abs((p[0] - origin[0]) * along[1] - (p[1] - origin[1]) * along[0]) < 1e-6)) {
    const positions = points.map(p => (p[0] - origin[0]) * along[0] + (p[1] - origin[1]) * along[1]);
    const end = (t: number): Point2 => [origin[0] + along[0] * t, origin[1] + along[1] * t];
    return { kind: 'line', a: end(Math.min(...positions)), b: end(Math.max(...positions)) };
  }
  return { kind: 'polyline', points };
}

function curvesOf(kernel: OcctKernel, compounds: ShapeHandle[], flat: (p: Vec3) => Point2): Curve[] {
  return compounds.flatMap(compound => Number(compound) === 0 ? []
    : kernel.getSubShapes(compound, 'edge').flatMap(edge => curveOf(kernel, edge, flat) ?? []));
}

function project(kernel: OcctKernel, shape: ShapeHandle, basis: ViewBasis): ProjectedView {
  // The kernel returns the edges in the view plane already: x along `right`, y along `up`.
  const edges = kernel.projectEdges(shape, xyz([0, 0, 0]), xyz(basis.toViewer), xyz(basis.right));
  const flat = (p: Vec3): Point2 => [clean(p[0]), clean(p[1])];
  return {
    basis,
    visible: curvesOf(kernel, [edges.visibleOutline, edges.visibleSharp], flat),
    smooth: curvesOf(kernel, [edges.visibleSmooth], flat),
    hidden: curvesOf(kernel, [edges.hiddenOutline, edges.hiddenSharp], flat),
  };
}

function surfaceOf(kernel: OcctKernel, face: ShapeHandle, ref: FaceReference): DrawingSurface {
  const data = kernel.surfaceData(face);
  const { uMin, uMax, vMin, vMax } = kernel.uvBounds(face);
  const [u, v] = [(uMin + uMax) / 2, (vMin + vMax) / 2];
  const mid = cleaned(tuple(kernel.pointOnSurface(face, u, v)));
  if (data.kind === 'plane') {
    const normal = cleaned(tuple(kernel.surfaceNormal(face, u, v)));
    const vertices = kernel.getSubShapes(face, 'vertex').map(vertex => cleaned(tuple(kernel.vertexPosition(vertex))));
    return { ref, mid, kind: 'plane', normal, offset: clean(dot3(tuple(kernel.getSurfaceCenterOfMass(face)), normal)), vertices };
  }
  if (data.kind === 'cylinder') {
    let axis = cleaned(tuple(data.axis));
    const location = tuple(data.location);
    const ends = [vMin, vMax].map(t => [0, 1, 2].map(i => location[i] + axis[i] * t) as unknown as Vec3);
    const along = dot3([mid[0] - location[0], mid[1] - location[1], mid[2] - location[2]], axis);
    const radial = [0, 1, 2].map(i => mid[i] - location[i] - axis[i] * along) as unknown as Vec3;
    const concave = dot3(tuple(kernel.surfaceNormal(face, u, v)), radial) < 0;
    // Point the axis the positive way, so faces of one hole compare equal.
    if ((axis.find(value => Math.abs(value) > 1e-9) ?? 1) < 0) axis = cleaned([-axis[0], -axis[1], -axis[2]]);
    const [from, to] = ends.map(end => dot3(end, axis)).sort((a, b) => a - b);
    const shift = dot3(location, axis);
    const point = cleaned([0, 1, 2].map(i => location[i] - axis[i] * shift) as unknown as Vec3);
    return { ref, mid, kind: 'cylinder', axis, point, radius: data.radius, from: clean(from), to: clean(to), sweep: uMax - uMin, concave };
  }
  return { ref, mid, kind: 'other', surface: data.kind };
}

/** The view that shows most: along most holes and bosses, else along the extrusion, else
 * across the part's thinnest side. */
function principalAxis(surfaces: DrawingSurface[], bounds: [Vec3, Vec3], extrusion: number): number {
  const rounds = [0, 1, 2].map(axis => new Set(surfaces.flatMap(surface => surface.kind === 'cylinder' && axisOf(surface.axis) === axis && surface.sweep > Math.PI * 1.5
    ? [`${surface.point.join()}/${surface.radius}/${surface.concave}`] : [])).size);
  const size = [0, 1, 2].map(i => bounds[1][i] - bounds[0][i]);
  return [2, 1, 0].sort((a, b) => rounds[b] - rounds[a] || Number(b === extrusion) - Number(a === extrusion) || size[a] - size[b])[0];
}

/** A cutting plane through as many hole axes as one plane can reach. */
function sectionPlane(surfaces: DrawingSurface[], front: ViewBasis, cutFeatures: ReadonlySet<string>): { across: 'up' | 'right'; offsetMm: number } | null {
  const holes = surfaces.flatMap(surface => surface.kind === 'cylinder' && surface.concave && axisOf(surface.axis) >= 0 ? [surface] : []);
  let best: { across: 'up' | 'right'; offsetMm: number; score: number } | null = null;
  for (const across of ['up', 'right'] as const) {
    const normal = axisOf(front[across]);
    const through = holes.filter(hole => axisOf(hole.axis) !== normal);
    for (const hole of through) {
      const offsetMm = hole.point[normal];
      const reached = new Set(through.filter(other => Math.abs(other.point[normal] - offsetMm) < 1e-6).map(other => `${other.point.join()}/${other.radius}`));
      const score = reached.size * 1000 + hole.radius;
      if (!best || score > best.score) best = { across, offsetMm, score };
    }
  }
  if (best) return { across: best.across, offsetMm: best.offsetMm };
  // A pocket has no axis to follow: cut through the middle of what the cut made.
  const normal = axisOf(front.up);
  const inside = surfaces.flatMap(surface => surface.kind === 'plane' && cutFeatures.has(surface.ref.featureId) ? surface.vertices.map(vertex => vertex[normal]) : []);
  return inside.length ? { across: 'up', offsetMm: (Math.min(...inside) + Math.max(...inside)) / 2 } : null;
}

function section(kernel: OcctKernel, shape: ShapeHandle, bounds: [Vec3, Vec3], bases: Record<ViewName, ViewBasis>, plane: { across: 'up' | 'right'; offsetMm: number }): SectionView {
  const basis = plane.across === 'up' ? bases.top : bases.right;
  const normal = axisOf(basis.toViewer), sign = Math.sign(basis.toViewer[normal]);
  // `offsetMm` is along the front view's up or right axis, which `toViewer` is.
  const coordinate = plane.offsetMm * sign;
  const margin = Math.max(...[0, 1, 2].map(i => bounds[1][i] - bounds[0][i])) + 10;
  const low = bounds[0].map(value => value - margin), high = bounds[1].map(value => value + margin);
  if (sign > 0) low[normal] = coordinate;
  else high[normal] = coordinate;
  // Take away everything between the viewer and the plane.
  const cut = kernel.cut(shape, kernel.makeBoxFromCorners(xyz(low as unknown as Vec3), xyz(high as unknown as Vec3)));
  const flat = (p: Vec3): Point2 => [clean(dot3(p, basis.right)), clean(dot3(p, basis.up))];
  const faces = kernel.getSubShapes(cut, 'face').filter(face => {
    const data = kernel.surfaceData(face);
    return data.kind === 'plane' && axisOf(tuple(data.normal)) === normal && Math.abs(kernel.getSurfaceCenterOfMass(face)[(['x', 'y', 'z'] as const)[normal]] - coordinate) < 1e-6;
  });
  const boundary = faces.flatMap(face => kernel.getSubShapes(face, 'edge').flatMap(edge => curveOf(kernel, edge, flat) ?? []));
  const view = project(kernel, cut, basis);
  return { ...basis, ...plane, visible: [...view.visible, ...view.smooth], cut: boundary };
}

/** Everything a drawing needs from one solid. `names` follow the solid's face order. */
export function drawingGeometry(kernel: OcctKernel, shape: ShapeHandle, names: FaceReference[], extrusion: Vec3 | null, cutFeatures: ReadonlySet<string>): DrawingGeometry {
  const surfaces = kernel.getSubShapes(shape, 'face').map((face, i) => surfaceOf(kernel, face, names[i]));
  const box = kernel.getBoundingBox(shape, false);
  const bounds: [Vec3, Vec3] = [cleaned([box.xmin, box.ymin, box.zmin]), cleaned([box.xmax, box.ymax, box.zmax])];
  const principal = principalAxis(surfaces, bounds, extrusion ? axisOf(extrusion) : -1);
  const bases = viewBases(principal);
  const plane = sectionPlane(surfaces, bases.front, cutFeatures);
  return {
    surfaces, bounds,
    views: Object.fromEntries((Object.keys(bases) as ViewName[]).map(name => [name, project(kernel, shape, bases[name])])) as Record<ViewName, ProjectedView>,
    section: plane ? section(kernel, shape, bounds, bases, plane) : null,
  };
}

/** The extrusion direction, as a world axis. Null when the sketch plane is slanted. */
export const extrusionNormal = (normal: Vec3): Vec3 | null => {
  const axis = [0, 1, 2].find(i => Math.abs(normal[i]) > 1 - 1e-6);
  return axis === undefined ? null : axisVector(axis);
};
