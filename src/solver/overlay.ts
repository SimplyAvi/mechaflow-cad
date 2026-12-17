/* The solved part as a three.js object, colored by one field. Colors come from a
 * one-pixel-high strip, so bands stay sharp inside a triangle and match the legend. */

import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, DoubleSide, LinearFilter, Mesh, MeshBasicMaterial,
  NearestFilter, SphereGeometry, SRGBColorSpace, Triangle, Vector3, type Raycaster,
} from 'three';
import type { SolveResult } from './api';
import { ABOVE, ABOVE_SCALE, aboveScale, colorAt, fieldValues, RAMP, safetyBands, type Field } from './field';

export interface ResultView {
  /** The solid the result belongs to. */
  id: string;
  result: SolveResult;
  field: Field;
  /** Movement is drawn this many times over; 0 draws the undeformed shape. */
  deform: number;
  /** The safety factor the project asks for, which the safety bands follow. */
  required: number;
}

function strip(colors: string[], smooth: boolean): DataTexture {
  const data = new Uint8Array(colors.flatMap(color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)).concat(255)));
  const texture = new DataTexture(data, colors.length, 1);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = texture.minFilter = smooth ? LinearFilter : NearestFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export interface Overlay {
  mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  /** A dot where the field's reported figure is, sized by the scene. */
  peak: Mesh;
  /** The field's value under the ray, or null off the part. */
  probe(ray: Raycaster): { value: number; nearHeldEdge: boolean } | null;
  dispose(): void;
}

export function buildOverlay({ result, field, deform, required }: ResultView): Overlay {
  const { surface } = result;
  const values = fieldValues(result, field);
  const positions = new Float32Array(surface.positions.length);
  for (let i = 0; i < positions.length; i++) positions[i] = surface.positions[i] + surface.displacements[i] * deform;
  // A stress above the scale has a last color of its own, past the ramp.
  const colors = field === 'safety' ? safetyBands(required).map(band => band.color) : field === 'stress' ? [...RAMP, ABOVE_SCALE] : RAMP;
  const uv = new Float32Array(values.length * 2);
  values.forEach((value, i) => {
    const along = colorAt(value, result, field, required);
    // A smooth ramp runs between the centres of its first and last colors.
    uv[i * 2] = field === 'safety' ? along
      : along === ABOVE ? (colors.length - 0.5) / colors.length
        : (0.5 + along * (RAMP.length - 1)) / colors.length;
    uv[i * 2 + 1] = 0.5;
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setIndex(surface.triangles);
  geometry.computeBoundingSphere();
  const texture = strip(colors, field !== 'safety');
  // Unlit, so a color on the part is exactly the color in the legend.
  // Pushed back a little, so the part's outline draws cleanly over it.
  const material = new MeshBasicMaterial({ map: texture, side: DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;

  // Where the reported figure was read, which can lie between vertices: it moves
  // with the vertex nearest to it. Stress above the scale is marked where it truly peaks.
  const { summary } = result;
  const at = (field === 'stress' ? aboveScale(result)?.at ?? summary.max_von_mises_at : field === 'safety' ? summary.min_safety_factor_at : summary.max_displacement_at)
    ?? summary.max_von_mises_at;
  const apart = (i: number) => Math.hypot(...at.map((value, axis) => surface.positions[i * 3 + axis] - value));
  let nearest = 0;
  for (let i = 1; i < values.length; i++) if (apart(i) < apart(nearest)) nearest = i;
  const peak = new Mesh(new SphereGeometry(1, 16, 12), new MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }));
  const ring = new Mesh(new SphereGeometry(0.62, 16, 12), new MeshBasicMaterial({ color: '#17202b', depthTest: false, transparent: true }));
  peak.position.fromArray(at.map((value, axis) => value + surface.displacements[nearest * 3 + axis] * deform));
  peak.renderOrder = 3;
  ring.renderOrder = 4;
  peak.add(ring);
  mesh.add(peak);

  return {
    mesh, peak,
    probe(ray) {
      const hit = ray.intersectObject(mesh, false)[0];
      if (!hit?.face) return null;
      const corners = [hit.face.a, hit.face.b, hit.face.c];
      const [a, b, c] = corners.map(index => new Vector3().fromArray(positions, index * 3));
      const weights = new Triangle(a, b, c).getBarycoord(mesh.worldToLocal(hit.point.clone()), new Vector3());
      if (!weights) return null;
      const under = (of: ArrayLike<number>) => corners.reduce((sum, index, i) => sum + of[index] * weights.getComponent(i), 0);
      return { value: under(values), nearHeldEdge: under(surface.near_held_edge) > 0.5 };
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      texture.dispose();
      for (const marker of [peak, ring]) {
        marker.geometry.dispose();
        (marker.material as MeshBasicMaterial).dispose();
      }
    },
  };
}
