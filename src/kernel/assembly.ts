/* An assembly built in place on OpenCascade: where parts overlap, and the whole assembly as one
 * STEP file. Runs in the kernel worker, and in Node for tests.
 *
 * Every part is built once, from its features or, for a standard part, from its primitive, then
 * placed. Solids that merely touch share no volume and are not an overlap. */
import type { OcctKernel, ShapeHandle } from 'occt-wasm';
import { assertPositive, planeFrames, sectionCorners, type PrimitiveFeature, type Vec3 } from '../precision/model';
import { buildSolid } from './evaluate';
import type { AssemblyComponent, AssemblyEvaluation, AssemblyOptions, KernelPart, Overlap, WireHit, WireRun } from './types';

/** Shared volume under this is the kernel's rounding at a surface, not material in the same place. */
export const OVERLAP_MM3 = 0.5;

const point = ([x, y, z]: Vec3) => ({ x, y, z });

/** Solids built the way the screen draws them, so the file is the picture. */
function primitiveShape(kernel: OcctKernel, primitive: PrimitiveFeature): ShapeHandle {
  if (primitive.kind === 'box') {
    assertPositive(...primitive.size);
    const [x, y, z] = primitive.size.map(size => size / 2) as unknown as Vec3;
    return kernel.makeBoxFromCorners(point([-x, -y, -z]), point([x, y, z]));
  }
  if (primitive.kind === 'extrusion') {
    assertPositive(...primitive.size);
    // The first sketch corner is the origin, and the plane says which way is out.
    const { u, v, n } = planeFrames[primitive.plane];
    const box = kernel.makeBoxFromCorners(point([0, 0, 0]), point(primitive.size));
    return kernel.transform(box, [u[0], v[0], n[0], 0, u[1], v[1], n[1], 0, u[2], v[2], n[2], 0]);
  }
  if (primitive.kind === 'cylinder') {
    assertPositive(primitive.radius, primitive.length);
    return kernel.translate(kernel.makeCylinder(primitive.radius, primitive.length), 0, 0, -primitive.length / 2);
  }
  if (primitive.kind !== 'stack') throw Error('This solid has no exact shape to build.');
  let z = primitive.baseMm;
  const prisms = primitive.sections.map(section => {
    assertPositive(section.sizeMm, section.lengthMm);
    let prism: ShapeHandle;
    if (section.fromSizeMm !== undefined) prism = kernel.translate(kernel.makeCone(section.fromSizeMm / 2, section.sizeMm / 2, section.lengthMm), 0, 0, z);
    else if (section.shape === 'circle') prism = kernel.translate(kernel.makeCylinder(section.sizeMm / 2, section.lengthMm), 0, 0, z);
    else {
      const corners = sectionCorners(section);
      const edges = corners.map((from, i) => kernel.makeLineEdge(point([from[0], from[1], z]), point([corners[(i + 1) % corners.length][0], corners[(i + 1) % corners.length][1], z])));
      prism = kernel.extrude(kernel.makeFace(kernel.makeWire(edges)), 0, 0, section.lengthMm);
    }
    if (section.boreMm) prism = kernel.cut(prism, kernel.translate(kernel.makeCylinder(section.boreMm / 2, section.lengthMm + 2), 0, 0, z - 1));
    z += section.lengthMm;
    return prism;
  });
  return prisms.length === 1 ? prisms[0] : kernel.fuseAll(prisms);
}

/** The solid of one part, in its own coordinates. */
function definition(kernel: OcctKernel, part: KernelPart): ShapeHandle {
  const imported = part.features.find(feature => feature.kind === 'imported-primitive');
  if (imported?.kind === 'imported-primitive') {
    if (part.features.length > 1) throw Error('A standard part that has been cut or blended is not built yet.');
    return primitiveShape(kernel, imported.primitive);
  }
  const { solid, failure } = buildSolid(kernel, part);
  if (failure) throw Error(failure.message);
  if (!solid) throw Error('The part has no solid yet.');
  return solid.shape;
}

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const box = (kernel: OcctKernel, shape: ShapeHandle) => {
  const { xmin, ymin, zmin, xmax, ymax, zmax } = kernel.getBoundingBox(shape, false);
  return [[xmin, ymin, zmin], [xmax, ymax, zmax]] as [Vec3, Vec3];
};
/** Boxes that share any space, or come within `gap` of doing so. */
const near = (a: [Vec3, Vec3], b: [Vec3, Vec3], gap = 1e-6) => [0, 1, 2].every(axis => a[0][axis] <= b[1][axis] + gap && b[0][axis] <= a[1][axis] + gap);

/** A cable bundle crossing under this much material of a part is the kernel's rounding at a surface, as for an overlap. */
export const WIRE_OVERLAP_MM3 = OVERLAP_MM3;
/** The width of the line that stands for a bundle's centre, narrow enough to say where the middle of the wire enters and leaves. */
const PROBE_RADIUS_MM = 0.05;
/** Entry and exit points nearer than this along the wire are one face meeting. */
const SAME_FACE_MM = 0.25;
const MIN_SEGMENT_MM = 0.01;

/** A cylinder of `radius` from `from` to `to`, the way a bundle runs. */
function cylinderBetween(kernel: OcctKernel, radius: number, from: Vec3, to: Vec3): ShapeHandle {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(...d);
  const z = d.map(value => value / length);
  // Any two directions across the axis will do.
  const seed = Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const x = cross(seed, z), size = Math.hypot(...x), u = x.map(value => value / size), v = cross(z, u);
  return kernel.transform(kernel.makeCylinder(radius, length), [u[0], v[0], z[0], from[0], u[1], v[1], z[1], from[1], u[2], v[2], z[2], from[2]]);
}

/** Where along a segment the middle of the wire is inside a component: the distances at which it enters and leaves each wall. */
function spansOf(kernel: OcctKernel, shape: ShapeHandle, from: Vec3, to: Vec3, fallback: [number, number]): [number, number][] {
  try {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const probe = kernel.common(cylinderBetween(kernel, PROBE_RADIUS_MM, from, to), shape);
    if (!(kernel.getVolume(probe) > 0)) return [fallback];
    const { positions } = kernel.meshShape(probe, { linearDeflection: 0.05, angularDeflection: 0.5 });
    const d = [(to[0] - from[0]) / length, (to[1] - from[1]) / length, (to[2] - from[2]) / length];
    const at: number[] = [];
    for (let i = 0; i < positions.length; i += 3) at.push((positions[i] - from[0]) * d[0] + (positions[i + 1] - from[1]) * d[1] + (positions[i + 2] - from[2]) * d[2]);
    at.sort((a, b) => a - b);
    // A wall is two rings of vertices, where the wire goes in and where it comes out.
    const groups: number[][] = [];
    for (const value of at) {
      const last = groups[groups.length - 1];
      if (last && value - last[last.length - 1] < SAME_FACE_MM) last.push(value); else groups.push([value]);
    }
    if (groups.length < 2 || groups.length % 2) return [fallback];
    const middle = (group: number[]) => group.reduce((sum, value) => sum + value, 0) / group.length;
    return Array.from({ length: groups.length / 2 }, (_, i): [number, number] => [middle(groups[2 * i]), middle(groups[2 * i + 1])]);
  } catch {
    return [fallback];
  }
}

/** Each segment of each run, as a round bundle, against every component near it. */
function wireHitsOf(kernel: OcctKernel, runs: WireRun[], placed: { component: AssemblyComponent; shape: ShapeHandle; bounds: [Vec3, Vec3] }[]) {
  const hits: WireHit[] = [], unjudged: NonNullable<AssemblyEvaluation['wireUnjudged']> = [];
  for (const run of runs) {
    for (let segment = 0; segment + 1 < run.points.length; segment++) {
      const [from, to] = [run.points[segment], run.points[segment + 1]];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
      if (length < MIN_SEGMENT_MM) continue;
      const bundle = cylinderBetween(kernel, run.diameterMm / 2, from, to);
      const reach = box(kernel, bundle);
      for (const item of placed) {
        if (!near(reach, item.bounds)) continue;
        try {
          const shared = kernel.common(bundle, item.shape);
          const volumeMm3 = kernel.getVolume(shared);
          if (!(volumeMm3 > WIRE_OVERLAP_MM3)) continue;
          const bounds = box(kernel, shared);
          const size = Math.hypot(...bounds[1].map((value, axis) => value - bounds[0][axis]));
          const mesh = kernel.meshShape(shared, { linearDeflection: Math.max(0.02, size * 0.002), angularDeflection: 0.3 });
          const d = [(to[0] - from[0]) / length, (to[1] - from[1]) / length, (to[2] - from[2]) / length];
          const corners = [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z => [bounds[x][0], bounds[y][1], bounds[z][2]])));
          const along = corners.map(corner => (corner[0] - from[0]) * d[0] + (corner[1] - from[1]) * d[1] + (corner[2] - from[2]) * d[2]);
          const fallback: [number, number] = [Math.max(0, Math.min(...along)), Math.min(length, Math.max(...along))];
          hits.push({
            run: run.key, segment, component: item.component.id, volumeMm3, bounds, positions: mesh.positions, indices: mesh.indices,
            spansMm: spansOf(kernel, item.shape, from, to, fallback),
          });
        } catch (cause) {
          unjudged.push({ run: run.key, segment, component: item.component.id, message: message(cause) });
        }
      }
    }
  }
  return { hits, unjudged };
}

/** Build the components in place, then compare them and write them out as asked. All shapes are freed before returning. */
export function evaluateAssembly(kernel: OcctKernel, components: AssemblyComponent[], { overlaps = false, wires, step }: AssemblyOptions = {}): AssemblyEvaluation {
  try {
    const definitions = new Map<string, ShapeHandle | Error>();
    const placed: { component: AssemblyComponent; shape: ShapeHandle; bounds: [Vec3, Vec3] }[] = [];
    const failed: AssemblyEvaluation['failed'] = [];
    for (const component of components) {
      if (!definitions.has(component.partKey)) {
        try { definitions.set(component.partKey, definition(kernel, component.part)); } catch (cause) { definitions.set(component.partKey, Error(message(cause))); }
      }
      const built = definitions.get(component.partKey)!;
      if (built instanceof Error) { failed.push({ id: component.id, message: built.message }); continue; }
      try {
        const shape = kernel.transform(built, component.placement);
        placed.push({ component, shape, bounds: box(kernel, shape) });
      } catch (cause) { failed.push({ id: component.id, message: message(cause) }); }
    }

    const found: Overlap[] = [], unjudged: AssemblyEvaluation['unjudged'] = [];
    let pairs = 0;
    if (overlaps) {
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          const [a, b] = [placed[i], placed[j]];
          if (!near(a.bounds, b.bounds)) continue;
          pairs++;
          try {
            const shared = kernel.common(a.shape, b.shape);
            const volumeMm3 = kernel.getVolume(shared);
            if (!(volumeMm3 > OVERLAP_MM3)) continue;
            const bounds = box(kernel, shared);
            const size = Math.hypot(...bounds[1].map((value, axis) => value - bounds[0][axis]));
            const mesh = kernel.meshShape(shared, { linearDeflection: Math.max(0.02, size * 0.002), angularDeflection: 0.3 });
            found.push({ a: a.component.id, b: b.component.id, volumeMm3, positions: mesh.positions, indices: mesh.indices, bounds });
          } catch (cause) {
            unjudged.push({ a: a.component.id, b: b.component.id, message: message(cause) });
          }
        }
      }
    }

    const wired = wires?.length ? wireHitsOf(kernel, wires, placed) : null;

    let file: string | undefined;
    if (step && placed.length) {
      const document = kernel.createXCAFDocument();
      try {
        const root = document.addShape(kernel.makeCompound(placed.map(item => item.shape)), { assembly: true, name: step.name });
        // The components come back in the order they went in, each standing where it was placed.
        document.getChildren(root).forEach((label, i) => document.setName(label, placed[i].component.name));
        file = document.exportSTEP();
      } finally {
        document.close();
      }
    }
    return {
      built: placed.map(item => item.component.id), failed, pairs, overlaps: found, unjudged,
      ...wired && { wireHits: wired.hits, wireUnjudged: wired.unjudged },
      ...(file === undefined ? {} : { step: file }),
    };
  } finally {
    kernel.releaseAll();
  }
}
