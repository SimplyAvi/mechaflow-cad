/* What a design needs from outside: the parts to have made, with how many, and the standard
 * parts to buy. Read from the documents each time; nothing is recorded here. */

import { billOfMaterials, type BomLine } from '../library/bom';
import type { Rebuilt } from '../precision/partSolid';
import { isUnchosen } from '../library/part';
import type { LibraryView } from '../library/view';
import { isBought, resolvePart, type CadDocument, type PartDocument } from '../precision/documents';
import { harnessBill, type HarnessLine } from '../precision/harness';
import { nodeModel } from '../precision/nodeParts';

export interface SourcedPart {
  /** The part version, so two revisions placed side by side are two rows. */
  key: string;
  part: PartDocument;
  /** Components of the design that are this part; 0 for one modeled and not placed yet. */
  placed: number;
  /** A newer saved revision than the one the design places. */
  newer: number | null;
}

export interface DesignNeeds {
  custom: SourcedPart[];
  /** Parts of the tree with no solid yet, which no shop can be matched to. */
  notModeled: string[];
  standard: BomLine[];
  /** The wire and connectors of the design's wiring, to buy as well. */
  harness: HarnessLine[];
  /** Runs with no route yet, whose wire cannot be counted. */
  unroutedRuns: number;
  /** Standard parts the tree asks for with no library part chosen. */
  unchosen: string[];
}

/** The documents sourcing can be asked about: designs first, then parts of your own. */
export const sourcingDocuments = (documents: CadDocument[]): CadDocument[] => [
  ...documents.filter(document => document.kind === 'assembly'),
  ...documents.filter(document => document.kind === 'part' && !isBought(document)),
];

export function designNeeds(design: CadDocument, documents: CadDocument[], library?: LibraryView, rebuilt?: Rebuilt): DesignNeeds {
  if (design.kind === 'part') {
    const custom = isBought(design) ? [] : [{ key: design.versionId, part: design, placed: 1, newer: null }];
    return { custom: design.body ? custom : [], notModeled: design.body || !custom.length ? [] : [design.name], standard: [], harness: [], unroutedRuns: 0, unchosen: [] };
  }
  const saved = new Map(documents.flatMap(document => document.kind === 'part' ? [[document.id, document] as const] : []));
  const custom = new Map<string, SourcedPart>();
  const notModeled: string[] = [], unchosen: string[] = [];

  for (const instance of design.instances) {
    const part = resolvePart(design, instance.reference);
    if (isBought(part)) continue;
    const row = custom.get(part.versionId);
    if (row) row.placed++;
    else {
      const latest = saved.get(part.id);
      custom.set(part.versionId, { key: part.versionId, part, placed: 1, newer: latest && latest.revision > part.revision ? latest.revision : null });
    }
  }
  for (const node of design.nodes) {
    const model = nodeModel(design, node, id => ({ saved: saved.get(id), unsaved: false }));
    if (!model || model.instances.length) continue;
    if (isBought(model.pinned)) {
      if (isUnchosen(model.pinned)) unchosen.push(node.name);
    } else if (!model.placeable) notModeled.push(node.name);
    else custom.set(model.placeable.versionId, { key: model.placeable.versionId, part: model.placeable, placed: 0, newer: null });
  }

  const standard = billOfMaterials(design, library, rebuilt).lines.filter(line => line.kind === 'standard');
  const { lines: harness, unrouted: unroutedRuns } = harnessBill(design);
  return { custom: [...custom.values()].sort((a, b) => a.part.name.localeCompare(b.part.name)), notModeled, standard, harness, unroutedRuns, unchosen };
}
