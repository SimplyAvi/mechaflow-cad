import { useEffect, useRef, useState } from 'react';
import { faceKey, toFaceUV, type EdgeDatum, type HeldPosition } from '../kernel/references';
import { kernelPart, type KernelEdge, type KernelFace, type KernelPart, type KernelSolid } from '../kernel/types';
import type { AuthoringUnit } from '../types';
import type { EdgeReference, FaceReference, PartDocument } from './documents';
import { draftOf, earlier, featureFrom, isPlacedDraft, pickedEdge, pickedFace, verbsFor, type AuthoredFeature, type DraftPatch, type FeatureDraft, type OpenKind } from './featureDraft';
import type { PlaneFrame, Vec3 } from './model';
import { putBoss, putModifier, removeFeature, settleHoles } from './partAuthoring';
import type { Documents } from './useDocuments';
import type { Kernel } from './useKernel';

export type { FeatureDraft } from './featureDraft';

/** The part as it stood before `featureId`: what that feature's faces and edges are chosen from. */
export function partBefore(part: PartDocument, featureId: string | null): KernelPart {
  return { datumPlanes: part.datumPlanes, features: earlier(part, featureId) };
}

/** How far a hole's center, at `center` on a face with this normal, is from a straight
 * edge running along that face: signed, positive toward the material beside
 * the edge. Null for an edge that is curved or crosses the face. */
export function edgeDistance(edge: KernelEdge, normal: Vec3, center: readonly [number, number], face: FaceReference) {
  const ends = [0, edge.points.length / 3 - 1].map(i => toFaceUV([edge.points[i * 3], edge.points[i * 3 + 1], edge.points[i * 3 + 2]], normal));
  const span = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
  if (!(span > 1e-6) || Math.abs(span - edge.lengthMm) > 1e-4 * Math.max(1, edge.lengthMm)) return null;
  const across: [number, number] = [(ends[0][1] - ends[1][1]) / span, (ends[1][0] - ends[0][0]) / span];
  const inward = edge.materialSides?.find(item => faceKey(item.face) === faceKey(face))?.inward;
  if (!inward) return null;
  const inwardUv = toFaceUV(inward, normal);
  const materialSide = across[0] * inwardUv[0] + across[1] * inwardUv[1];
  if (Math.abs(materialSide) <= 1e-6) return null;
  const side = Math.sign(materialSide);
  const offset = (center[0] - ends[0][0]) * across[0] + (center[1] - ends[0][1]) * across[1];
  return {
    distanceMm: Math.abs(offset),
    signedDistanceMm: side * offset,
    /** The nearest point of the edge's line to the center. */
    foot: [center[0] - across[0] * offset, center[1] - across[1] * offset] as [number, number],
    datum: { start: ends[0], toward: [across[0] * side, across[1] * side] } satisfies EdgeDatum,
  };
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
  }

  const change = (patch: DraftPatch) => {
    setDraft(current => {
      if (!current) return current;
      // Moving a hole or a seat by hand stops the edges holding it.
      const moved = isPlacedDraft(current) && ('u' in patch || 'v' in patch);
      return { ...current, ...patch, ...(moved ? { held: [], replaced: false, measuring: null } : {}) } as FeatureDraft;
    });
    setProblem('');
  };

  // Which panel is open, counted, so a check knows whether the one that asked still is.
  const opened = useRef(0);
  // The check under way. Opening another panel leaves it to finish; only cancelling the panel that asked calls it off.
  const running = useRef<{ panel: number; label: string } | null>(null);
  const close = () => { opened.current++; setDraft(null); setProblem(''); };
  const cancel = () => {
    if (running.current?.panel === opened.current) {
      latest.current.documents.announce(`${running.current.label} cancelled before it was applied.`);
      running.current = null;
      setChecking(false);
    }
    close();
  };

  /** Apply `candidate` once the kernel has built it up to the feature being made. It is applied whatever panel is
   * open by then, or refused in words. Says whether it was applied with the panel that asked still open
   * (`here`) or another (`elsewhere`), and null when it was not applied. */
  const commit = async (kernel: Kernel, candidate: PartDocument, featureId: string, label: string, done: string): Promise<'here' | 'elsewhere' | null> => {
    const run = { panel: opened.current, label };
    running.current = run;
    let settled = false;
    const settle = () => {
      if (running.current !== run) return false;
      running.current = null;
      setChecking(false);
      settled = true;
      return true;
    };
    const refuse = (reason: string) => {
      if (run.panel === opened.current) setProblem(reason);
      else latest.current.documents.announce(`${label} was not applied. ${reason}`);
      return null;
    };
    try {
      setChecking(true);
      setProblem('');
      const { failure, holes } = await kernel.check(kernelPart(candidate));
      if (!settle()) return null;
      if (latest.current.part !== part) {
        latest.current.documents.announce(`${label} was not applied: the part changed, or another document was opened, while it was being checked. Do it again.`);
        return null;
      }
      const failedAt = failure ? candidate.features.findIndex(item => item.id === failure.featureId) : -1;
      if (failure && failedAt <= candidate.features.findIndex(item => item.id === featureId)) return refuse(failure.message);
      latest.current.documents.apply(settleHoles(candidate, holes), label, failure ? `${done.replace(/ Save the part to keep it\.$/, '')} ${candidate.features[failedAt].name} no longer rebuilds.` : done);
      if (run.panel !== opened.current) return 'elsewhere';
      close();
      return 'here';
    } catch (cause) {
      return settled || settle() ? refuse(cause instanceof Error ? cause.message : String(cause)) : null;
    }
  };

  return {
    draft, problem, checking, change, close, cancel, commit,
    setProblem,
    /** A revolve or a loft, which start from sketches the caller has chosen. */
    openFrom(next: Extract<FeatureDraft, { kind: 'revolve' | 'loft' }>) {
      opened.current++;
      setDraft(next);
      setProblem('');
    },
    open(kind: OpenKind, featureId: string | null = null, selected?: string) {
      if (!part) return;
      opened.current++;
      const feature = part.features.find((item): item is AuthoredFeature => item.id === featureId);
      setDraft(draftOf(kind, part, feature, units, selected));
      setProblem('');
    },
    /** The panel on a screw or pin part that was just made, before it is the open document. */
    openFastener(made: PartDocument) {
      const [feature] = made.features as AuthoredFeature[];
      setOwner(made.id);
      opened.current++;
      setDraft(draftOf('fastener', made, feature, units));
      setProblem('');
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
    /** Dimension the hole's position from an edge, or stop. The edge does not hold it until `positionHole`. */
    measureFrom(edge: EdgeReference | null) {
      setDraft(current => isPlacedDraft(current) ? { ...current, measuring: edge } : current);
      setProblem('');
    },
    setCenter(u: string, v: string) {
      setDraft(current => isPlacedDraft(current)
        ? current.u === u && current.v === v ? current : { ...current, u, v }
        : current);
    },
    positionHole(held: HeldPosition[], replaced: boolean, u: string, v: string) {
      setDraft(current => isPlacedDraft(current) ? { ...current, held, replaced, u, v, measuring: null } : current);
      setProblem('');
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
        const candidate = feature.kind === 'revolve' || feature.kind === 'loft' ? putBoss(part, feature) : putModifier(part, feature);
        const done = draft.id ? `${feature.name} updated` : verbsFor(draft).done;
        const applied = await commit(kernel, candidate, feature.id, draft.id ? `Edit ${feature.name}` : verbsFor(draft).title, `${done}. Save the part to keep it.`);
        return applied === 'here' ? feature.id : null;
      } catch (cause) {
        setProblem(cause instanceof Error ? cause.message : String(cause));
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
