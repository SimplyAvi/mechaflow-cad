/* What can be done about a part too large for the printer it is checked against, and what
 * each way costs. Nothing is chosen for the user. Whether splitting is open at all rests on
 * what they require of the part and on what its analyses found. */

import { canonicalJson, type CadDocument, type MachineProfile, type PartDocument, type Study } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { Mesh } from '../precision/printChecks';
import { processes } from '../precision/processRules';
import { studiesOf, subjectOf } from '../precision/studies';
import type { Shop } from '../shops/schema';
import { prepareStudy, type StudyFaces } from '../solver/spec';
import type { SolveResult } from '../solver/api';
import { safetyText } from '../solver/field';
import { boxText, sizeCheck, type SizeCheck } from './printerFit';

/** MechaFlow's own rule of thumb, not a standard: with less margin than this in one solid
 * piece, a seam is not proposed. */
export const SEAM_SAFETY_FACTOR = 2;

export interface OnePieceNeed {
  /** `required`: do not split. `margin`: the solid piece has strength to spare, which says
   * nothing yet about a seam. `unknown`: nothing decides it. */
  verdict: 'required' | 'margin' | 'unknown';
  reasons: string[];
}

export interface SolvedStudy { fingerprint: string; result: SolveResult }

interface Analyzed { study: Study; where: string; result: SolveResult | null; stale: boolean }

/** The studies of this part, in its own document and in the designs that place it. */
function analyses(
  part: PartDocument, documents: readonly CadDocument[], facesOf: (used: PartDocument) => StudyFaces,
  solved: (documentId: string, study: Study) => SolvedStudy | undefined,
): Analyzed[] {
  const own = documents.filter(document => document.id !== part.id);
  return [part, ...own].flatMap(document => studiesOf(document).flatMap((study): Analyzed[] => {
    const used = subjectOf(document, study.instanceId)?.part;
    if (used?.id !== part.id || !study.loads.length) return [];
    const where = document.id === part.id ? `“${study.name}”` : `“${study.name}” in ${document.name}`;
    const found = solved(document.id, study) ?? study.solvedResult;
    if (!found) return [{ study, where, result: null, stale: false }];
    let stale: boolean;
    if (document.id === part.id) {
      // The part's own faces are at hand, so the inputs can be compared exactly.
      const prepared = prepareStudy(document, study, facesOf(part));
      stale = !prepared || !('spec' in prepared) || prepared.spec.fingerprint !== found.fingerprint;
    } else {
      stale = canonicalJson(used.features) !== canonicalJson(part.features);
    }
    return [{ study, where, result: found.result, stale }];
  }));
}

export function onePieceNeed(
  part: PartDocument, documents: readonly CadDocument[], facesOf: (used: PartDocument) => StudyFaces,
  solved: (documentId: string, study: Study) => SolvedStudy | undefined = () => undefined,
): OnePieceNeed {
  const required: string[] = [], open: string[] = [], spare: string[] = [];
  if (part.onePiece) {
    required.push(`You require it to be made in one piece${part.onePiece.reason ? `: ${part.onePiece.reason.replace(/[.\s]+$/, '')}` : ''}.`);
  }
  for (const { where, result, stale } of analyses(part, documents, facesOf, solved)) {
    const factor = result?.summary.min_safety_factor ?? null;
    if (!result) open.push(`${where} puts loads on it and has not been solved. Solve it before deciding to split.`);
    else if (stale) open.push(`${where} has changed since it was solved. Solve it again before deciding to split.`);
    else if (factor === null) open.push(`${where} gives no safety factor, so it cannot say whether a seam would hold.`);
    else if (factor < SEAM_SAFETY_FACTOR) {
      required.push(`${where} found a lowest safety factor of ${safetyText(factor)} in one solid piece, under the ${SEAM_SAFETY_FACTOR} MechaFlow asks before proposing a seam. A joint is weaker than the solid that figure assumes.`);
    } else {
      spare.push(`${where} found a lowest safety factor of ${safetyText(factor)} in one solid piece. That does not cover a seam: analyze the split design before relying on it.`);
    }
  }
  if (required.length) return { verdict: 'required', reasons: required };
  if (open.length) return { verdict: 'unknown', reasons: open };
  if (spare.length) return { verdict: 'margin', reasons: [...spare, 'No deflection limit is recorded, so stiffness is not judged. If it matters, require one piece.'] };
  return { verdict: 'unknown', reasons: ['No load on this part has been analyzed, so whether a seam is acceptable is not known. If it must stay stiff or sealed, require one piece.'] };
}

export interface SizeOption {
  id: 'split' | 'process' | 'printer';
  title: string;
  detail: string;
  /** Not to be taken. */
  ruledOut: boolean;
}

/** The shops whose stated machine sizes would take the part. */
export function shopsThatTake(shops: readonly Shop[], mesh: Mesh, up: Vec3): string[] {
  return shops.flatMap(shop => {
    const machine = shop.machines.find(item => item.sizeMm && sizeCheck(mesh, up, item.sizeMm).status !== 'no');
    return machine ? [`${shop.name} (${machine.name}, ${processes[machine.process].name})`] : [];
  });
}

export function sizeOptions({ check, need, printers, shops }: {
  check: SizeCheck;
  need: OnePieceNeed;
  /** The user's printers that do take the part, for the last option. */
  printers: readonly MachineProfile[];
  /** Null when the shop directory has not been read. */
  shops: { total: number; fitting: string[] } | null;
}): SizeOption[] {
  const split: SizeOption = need.verdict === 'required'
    ? { id: 'split', title: 'Splitting is not suitable', ruledOut: true, detail: need.reasons.join(' ') }
    : {
      id: 'split', title: 'Split it into printed pieces', ruledOut: false,
      detail: `At least ${check.pieces.toLocaleString('en-US')} pieces, joined by screws, dowels, or a keyed or glued joint. Each seam is weaker and less stiff than solid material, needs its own joint design, and adds hardware, assembly time and alignment error. ${need.reasons.join(' ')}`,
    };
  const listed = !shops ? 'Your shop directory, under Sourcing, can say who has room for it.'
    : !shops.total ? 'Your shop directory is empty: add shops under Sourcing to see who has room for it.'
      : shops.fitting.length ? `In your shop directory, large enough by stated size: ${shops.fitting.join('; ')}.`
        : `None of the ${shops.total} ${shops.total === 1 ? 'shop' : 'shops'} in your directory states a machine large enough.`;
  return [
    split,
    {
      id: 'process', title: 'Another process or an outside shop', ruledOut: false,
      detail: `Cutting it from plate or sheet, machining it, or a shop with a larger printer can keep it in one piece. Material properties, tolerances, cost and lead time change, so check it again for the process you pick. ${listed}`,
    },
    {
      id: 'printer', title: 'A larger printer', ruledOut: false,
      detail: printers.length
        ? `${printers.map(printer => printer.name).join(', ')} of yours ${printers.length === 1 ? 'takes' : 'take'} it: choose it under Printer.`
        : `It needs a build volume of at least ${boxText(check.sizeMm)}, or one it fits when rotated.`,
    },
  ];
}
