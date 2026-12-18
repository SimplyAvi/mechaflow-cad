import { describe, expect, it } from 'vitest';
import modeledFile from '../../tests/fixtures/documents/modeled.mfpart.json';
import { openDocument } from './documentFile';
import type { PartDocument, SweptFeature } from './documents';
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
});
