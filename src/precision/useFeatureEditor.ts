import { useEffect, useRef, useState } from 'react';
import { kernelPart, type KernelFace, type KernelPart, type KernelSolid } from '../kernel/types';
import type { AuthoringUnit } from '../types';
import type { EdgeReference, PartDocument } from './documents';
import { draftOf, earlier, featureFrom, pickedEdge, pickedFace, verbsFor, type AuthoredFeature, type DraftPatch, type FeatureDraft, type OpenKind } from './featureDraft';
import type { PlaneFrame, Vec3 } from './model';
import { putModifier, removeModifier } from './partAuthoring';
import type { Documents } from './useDocuments';
import type { Kernel } from './useKernel';

export type { FeatureDraft } from './featureDraft';

/** The part as it stood before `featureId`: what that feature's faces and edges are chosen from. */
export function partBefore(part: PartDocument, featureId: string | null): KernelPart {
  return { datumPlanes: part.datumPlanes, features: earlier(part, featureId) };
}

/** State and rules for the feature panels. A feature is applied only after the
 * kernel has built it and checked the result. */
export function useFeatureEditor(documents: Documents, part: PartDocument | undefined, units: AuthoringUnit) {
  const [draft, setDraft] = useState<FeatureDraft | null>(null);
  const [problem, setProblem] = useState('');
  const [checking, setChecking] = useState(false);
  const latest = useRef({ documents, part, draft });
  useEffect(() => { latest.current = { documents, part, draft }; });

  const documentId = documents.active?.file.document.id ?? '';
  const [owner, setOwner] = useState(documentId);
  if (owner !== documentId) {
    setOwner(documentId);
    setDraft(null);
    setProblem('');
    setChecking(false);
  }

  const change = (patch: DraftPatch) => {
    setDraft(current => current && { ...current, ...patch } as FeatureDraft);
    setProblem('');
  };

  const close = () => { setDraft(null); setProblem(''); setChecking(false); };

  return {
    draft, problem, checking, change, close,
    setProblem,
    open(kind: OpenKind, featureId: string | null = null, selected?: string) {
      if (!part) return;
      const feature = part.features.find((item): item is AuthoredFeature => item.id === featureId);
      setDraft(draftOf(kind, part, feature, units, selected));
      setProblem('');
      setChecking(false);
    },
    /** A face clicked in the view or chosen in a list. */
    chooseFace(face: KernelFace, point?: Vec3, solid: KernelSolid | null = null) {
      if (!part || !draft) return;
      const picked = pickedFace(draft, part, solid, face, units, point);
      if ('problem' in picked) setProblem(picked.problem);
      else {
        setDraft(picked.draft);
        setProblem('');
      }
    },
    toggleEdge(edge: EdgeReference, solid: KernelSolid | null = null) {
      if (!draft) return;
      const picked = pickedEdge(draft, solid, edge);
      if ('problem' in picked) setProblem(picked.problem);
      else {
        setDraft(picked.draft);
        setProblem('');
      }
    },
    async submit(kernel: Kernel, frames: ReadonlyMap<string, PlaneFrame>) {
      if (!part || !draft || checking) return null;
      try {
        const feature = featureFrom(draft, part, units, frames);
        const candidate = putModifier(part, feature);
        setChecking(true);
        setProblem('');
        const { failure } = await kernel.check(kernelPart(candidate));
        // The answer is only good for the part and the panel it was asked about.
        if (latest.current.part !== part || !latest.current.draft) return null;
        const failedAt = failure ? candidate.features.findIndex(item => item.id === failure.featureId) : -1;
        if (failure && failedAt <= candidate.features.findIndex(item => item.id === feature.id)) {
          setProblem(failure.message);
          setChecking(false);
          return null;
        }
        const done = draft.id ? `${feature.name} updated` : verbsFor(draft).done;
        latest.current.documents.apply(candidate, draft.id ? `Edit ${feature.name}` : verbsFor(draft).title, failure
          ? `${done}. ${candidate.features[failedAt].name} no longer rebuilds.`
          : `${done}. Save the part to keep it.`);
        close();
        return feature.id;
      } catch (cause) {
        setProblem(cause instanceof Error ? cause.message : String(cause));
        setChecking(false);
        return null;
      }
    },
    remove(featureId: string): boolean {
      if (!part) return false;
      try {
        const name = part.features.find(item => item.id === featureId)?.name ?? 'Feature';
        documents.apply(removeModifier(part, featureId), `Remove ${name}`, `${name} removed.`);
        close();
        return true;
      } catch (cause) {
        setProblem(cause instanceof Error ? cause.message : String(cause));
        return false;
      }
    },
  };
}
export type FeatureEditorState = ReturnType<typeof useFeatureEditor>;
