import { useEffect, useRef, useState } from 'react';
import { kernelPart, type KernelFace, type KernelPart, type KernelSolid } from '../kernel/types';
import type { AuthoringUnit } from '../types';
import type { EdgeReference, PartDocument } from './documents';
import { draftOf, earlier, featureFrom, pickedEdge, pickedFace, verbsFor, type AuthoredFeature, type DraftPatch, type FeatureDraft, type OpenKind } from './featureDraft';
import type { PlaneFrame, Vec3 } from './model';
import { putBoss, putModifier, removeFeature } from './partAuthoring';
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

  // A kernel answer is only good while the panel that asked is still the one open.
  const asked = useRef(0);
  const close = () => { asked.current++; setDraft(null); setProblem(''); setChecking(false); };

  /** Apply `candidate` once the kernel has built it up to the feature being made. */
  const commit = async (kernel: Kernel, candidate: PartDocument, featureId: string, label: string, done: string): Promise<boolean> => {
    const asking = ++asked.current;
    const stale = () => asking !== asked.current || latest.current.part !== part;
    try {
      setChecking(true);
      setProblem('');
      const { failure } = await kernel.check(kernelPart(candidate));
      if (stale()) return false;
      const failedAt = failure ? candidate.features.findIndex(item => item.id === failure.featureId) : -1;
      if (failure && failedAt <= candidate.features.findIndex(item => item.id === featureId)) {
        setProblem(failure.message);
        setChecking(false);
        return false;
      }
      latest.current.documents.apply(candidate, label, failure ? `${done.replace(/ Save the part to keep it\.$/, '')} ${candidate.features[failedAt].name} no longer rebuilds.` : done);
      close();
      return true;
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
      setChecking(false);
      return false;
    }
  };

  return {
    draft, problem, checking, change, close, commit,
    setProblem,
    openRevolve(next: Extract<FeatureDraft, { kind: 'revolve' }>) {
      asked.current++;
      setDraft(next);
      setProblem('');
      setChecking(false);
    },
    open(kind: OpenKind, featureId: string | null = null, selected?: string) {
      if (!part) return;
      asked.current++;
      const feature = part.features.find((item): item is AuthoredFeature => item.id === featureId);
      setDraft(draftOf(kind, part, feature, units, selected));
      setProblem('');
      setChecking(false);
    },
    /** The panel on a screw or pin part that was just made, before it is the open document. */
    openFastener(made: PartDocument) {
      const [feature] = made.features as AuthoredFeature[];
      setOwner(made.id);
      setDraft(draftOf('fastener', made, feature, units));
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
        const candidate = feature.kind === 'revolve' ? putBoss(part, feature) : putModifier(part, feature);
        const done = draft.id ? `${feature.name} updated` : verbsFor(draft).done;
        const applied = await commit(kernel, candidate, feature.id, draft.id ? `Edit ${feature.name}` : verbsFor(draft).title, `${done}. Save the part to keep it.`);
        return applied ? feature.id : null;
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
        documents.apply(removeFeature(part, featureId), `Remove ${name}`, `${name} removed.`);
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
