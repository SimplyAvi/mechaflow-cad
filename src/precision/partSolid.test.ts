import { describe, expect, it } from 'vitest';
import { holesOf } from '../library/fasteners';
import modeledFile from '../../tests/fixtures/documents/modeled.mfpart.json';
import { openDocument } from './documentFile';
import { newPart, type PartDocument, type SweptFeature } from './documents';
import { partExtent, sweptExtent } from './partSolid';

/** The modeled part with its revolved lug's sketch edited so the profile crosses the axis
 * at v = 10: the lug now runs from v = 6 to v = 14. */
function crossedPart(): PartDocument {
  const part = structuredClone(openDocument(modeledFile).document as PartDocument);
  const lug = part.features.find(feature => feature.id === 'lug');
  if (lug?.kind !== 'sketch') throw Error('The fixture has no lug sketch.');
  for (const point of lug.points) if (point.id === 'lug-a' || point.id === 'lug-b') point.uv = [point.uv[0], 6];
  return part;
}

describe('sizing a part without the kernel', () => {
  it('leaves out a revolve whose profile was edited across its axis, and still sizes the other bosses', () => {
    const part = crossedPart();
    const revolve = part.features.find(feature => feature.id === 'revolve-1') as SweptFeature;
    expect(sweptExtent(part, revolve)).toBeNull();
    // A 40 x 30 x 10 block, with a 5 mm post at (10, 15) rising 8 mm from its top face.
    const extent = partExtent(part)!;
    expect(extent.min).toEqual([0, 0, 0]);
    expect(extent.max).toEqual([40, 30, 18]);
  });

  it('still sizes a part made only of a revolve whose profile was edited across its axis', () => {
    const part = newPart();
    // A 10 x 8 rectangle on XY from (0, -2) to (10, 6), across a centerline along U at v = 0.
    part.features = [
      { id: 's', kind: 'sketch', name: 'Sketch', planeId: part.datumPlanes[0].id, dimensions: [], constraints: [], metadata: {},
        points: [{ id: 'a', uv: [0, -2] }, { id: 'b', uv: [10, -2] }, { id: 'c', uv: [10, 6] }, { id: 'd', uv: [0, 6] }, { id: 'e', uv: [-5, 0] }, { id: 'f', uv: [15, 0] }],
        entities: [
          { id: 'ab', kind: 'line', start: 'a', end: 'b' }, { id: 'bc', kind: 'line', start: 'b', end: 'c' },
          { id: 'cd', kind: 'line', start: 'c', end: 'd' }, { id: 'da', kind: 'line', start: 'd', end: 'a' },
          { id: 'axis', kind: 'line', start: 'e', end: 'f', construction: true },
        ] },
      { id: 'r', kind: 'revolve', name: 'Revolve', sketchId: 's', axisId: 'axis', angleDeg: 360, metadata: {} },
    ];
    part.body = { id: 'body', featureId: 'r', color: '#888888' };
    expect(sweptExtent(part, part.features[1] as SweptFeature)).toBeNull();
    // The profile on XY, from (0, -2) to (10, 6). The centerline is construction, so its ends do not count.
    const extent = partExtent(part)!;
    expect(extent.min).toEqual([0, -2, 0]);
    expect(extent.max).toEqual([10, 6, 0]);
  });

  it('keeps the first extrusion\'s holes when a later boss can no longer be swept', () => {
    // The fixture's 6 mm pocket at (22, 15), cut 4 mm into the block's 10 mm top.
    const holes = holesOf(crossedPart());
    expect(holes.map(hole => hole.ref)).toEqual([{ kind: 'cut', featureId: 'cut-1' }]);
    expect(holes[0].diameterMm).toBe(6);
    expect(holes[0].from).toEqual([22, 15, 6]);
    expect(holes[0].lengthMm).toBe(4);
  });
});
