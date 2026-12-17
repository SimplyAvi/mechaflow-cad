/* An assembly built in place on OpenCascade: where parts overlap, and the whole assembly as one
 * STEP file. Runs in the kernel worker, and in Node for tests.
 *
 * Every part is built once, from its features or, for a standard part, from its primitive, then
 * placed. Solids that merely touch share no volume and are not an overlap. */
import type { OcctKernel, ShapeHandle } from 'occt-wasm';
import { assertPositive, planeFrames, sectionCorners, type PrimitiveFeature, type Vec3 } from '../precision/model';
import { buildSolid } from './evaluate';
import type { AssemblyComponent, AssemblyEvaluation, AssemblyOptions, KernelPart, Overlap } from './types';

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
    if (section.shape === 'circle') prism = kernel.translate(kernel.makeCylinder(section.sizeMm / 2, section.lengthMm), 0, 0, z);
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

/** Build the components in place, then compare them and write them out as asked. All shapes are freed before returning. */
export function evaluateAssembly(kernel: OcctKernel, components: AssemblyComponent[], { overlaps = false, step }: AssemblyOptions = {}): AssemblyEvaluation {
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
    return { built: placed.map(item => item.component.id), failed, pairs, overlaps: found, unjudged, ...(file === undefined ? {} : { step: file }) };
  } finally {
    kernel.releaseAll();
  }
}
