/* A part with a solved study of it as it is now, which is what a process recommendation waits for. */
import { kernelPart } from '../kernel/types';
import { editDocument } from '../precision/documentFile';
import type { PartDocument } from '../precision/documents';
import { createStudy, studiesOf } from '../precision/studies';
import { kernelKey } from '../precision/useKernel';
import { solverResult } from '../solver/testResult';

export function analyzed(part: PartDocument, safetyFactor = 3.2): PartDocument {
  const { document, studyId } = createStudy(part, null);
  return editDocument(document, draft => {
    const study = studiesOf(draft).find(item => item.id === studyId)!;
    const result = solverResult();
    result.summary.min_safety_factor = safetyFactor;
    study.solvedResult = {
      fingerprint: JSON.stringify({ materialId: draft.material?.materialId, fixtures: study.fixtures, loads: [] }),
      documentRevision: draft.revision, geometryRevision: kernelKey(kernelPart(draft)), result, notes: [],
    };
  });
}
