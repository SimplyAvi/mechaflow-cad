/* Telling a hand edit apart from what the app made. A part made from a measurement keeps two
 * digests: of the shape as it was drawn, and of all of it the user can change. */

import { digest } from '../precision/exports';
import { canonicalJson, type PartDocument, type PartFeature } from '../precision/documents';

/** A digest of the features, with a datum plane told by its direction: each part has planes of its own. */
export function drawnAs(part: PartDocument): string {
  const datum = (planeId: string) => part.datumPlanes.find(item => item.id === planeId)?.plane ?? planeId;
  const told = (feature: PartFeature) => {
    if (feature.kind === 'sketch') return feature.planeId === null ? feature : { ...feature, planeId: datum(feature.planeId) };
    if (feature.kind === 'plane' && feature.definition.kind === 'offset' && feature.definition.from.kind === 'plane') {
      return { ...feature, definition: { ...feature.definition, from: { kind: 'plane', planeId: datum(feature.definition.from.planeId) } } };
    }
    return feature;
  };
  return digest(canonicalJson(part.features.map(told)));
}

/** A digest of everything about a part a user can change. */
export const madeAs = (part: PartDocument): string => digest(canonicalJson([
  drawnAs(part), part.name, part.body?.color ?? null, part.material, part.manufacturing ?? null, part.drawing ?? null, part.fabrication ?? [],
  part.ports, part.studies ?? [], part.decisions ?? [], part.proposals, part.onePiece ?? null, part.measuredMassKg ?? null, part.measuredReference ?? null,
]));
