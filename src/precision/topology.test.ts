import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createGeometry, type SolidFeature } from './model';
import { solidTopology } from './topology';
import type { ProfileOutline } from './profile';

/** A slot: two straight sides joined by two semicircles. */
const slot: ProfileOutline = {
  points: [
    { id: 'a', uv: [0, 0] }, { id: 'b', uv: [40, 0] }, { id: 'c', uv: [40, 20] }, { id: 'd', uv: [0, 20] },
    { id: 'right', uv: [40, 10] }, { id: 'left', uv: [0, 10] },
  ],
  entities: [
    { id: '1', kind: 'line', start: 'a', end: 'b' },
    { id: '2', kind: 'arc', start: 'b', end: 'c', center: 'right', clockwise: false },
    { id: '3', kind: 'line', start: 'c', end: 'd' },
    { id: '4', kind: 'arc', start: 'd', end: 'a', center: 'left', clockwise: false },
  ],
};
const features: [string, SolidFeature, number][] = [
  ['box', { kind: 'box', size: [40, 20, 10] }, 6],
  ['extrusion on XZ', { kind: 'extrusion', plane: 'XZ', size: [40, 20, 10] }, 6],
  ['cylinder', { kind: 'cylinder', radius: 5, length: 30 }, 3],
  ['slot on YZ', { kind: 'profile-extrusion', plane: 'YZ', profile: slot, depthMm: 6 }, 6],
  ['circle on XY', { kind: 'profile-extrusion', plane: 'XY', profile: { points: [{ id: 'o', uv: [5, 5] }], entities: [{ id: '1', kind: 'circle', center: 'o', radius: 10 }] }, depthMm: 8 }, 3],
];

/** The area of each face as the display mesh draws it. */
function drawnAreas(feature: SolidFeature) {
  const topology = solidTopology(feature);
  const geometry = createGeometry(feature).toNonIndexed(), position = geometry.getAttribute('position');
  const areas = new Map<string, number>();
  for (let i = 0; i < position.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(position, i + j));
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    const centre = a.clone().add(b).add(c).divideScalar(3);
    const key = topology.faceAt(centre.toArray(), cross.clone().normalize().toArray());
    areas.set(key, (areas.get(key) ?? 0) + cross.length() / 2);
  }
  return areas;
}

describe('solid topology', () => {
  it.each(features)('assigns every triangle of a %s to a face with the matching area', (_, feature, faces) => {
    const topology = solidTopology(feature), drawn = drawnAreas(feature);
    expect(topology.faces).toHaveLength(faces);
    expect([...drawn.keys()].sort()).toEqual(topology.faces.map(face => face.key).sort());
    for (const face of topology.faces) expect(drawn.get(face.key)! / face.areaMm2).toBeCloseTo(1, 2);
  });

  it.each(features)('draws the edges of a %s on its mesh', (_, feature) => {
    const geometry = createGeometry(feature);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!.expandByScalar(0.01);
    for (const edge of solidTopology(feature).edges) {
      for (const point of edge.points) expect(bounds.containsPoint(new Vector3(...point))).toBe(true);
      const length = edge.points.slice(1).reduce((sum, point, i) => sum + new Vector3(...point).distanceTo(new Vector3(...edge.points[i])), 0);
      expect(length / edge.lengthMm).toBeCloseTo(1, 2);
    }
  });

  it('measures arcs exactly', () => {
    const { edges, faces } = solidTopology({ kind: 'profile-extrusion', plane: 'XY', profile: slot, depthMm: 6 });
    expect(edges).toHaveLength(12);
    expect(edges[1].lengthMm).toBeCloseTo(Math.PI * 10, 8);
    expect(faces.find(face => face.label === 'Curved side 2')!.areaMm2).toBeCloseTo(Math.PI * 60, 8);
  });
});
