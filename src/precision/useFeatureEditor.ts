import { lengthFieldText, typedLength } from '../units/typedLength';
import { useEffect, useRef, useState } from 'react';
import { edgeKey, faceKey, toFaceUV } from '../kernel/references';
import { kernelPart, type KernelEdge, type KernelFace, type KernelPart } from '../kernel/types';
import type { AuthoringUnit } from '../types';
import type { EdgeReference, FaceReference, ModifierFeature, PartDocument } from './documents';
import type { Vec3 } from './model';
import { featureName, openSketch, putModifier, removeModifier } from './partAuthoring';
import type { Documents } from './useDocuments';
import type { Kernel } from './useKernel';

/** A cut, hole, fillet or chamfer being defined. Values are typed text in display units. */
export type FeatureDraft = { id: string | null } & (
  | { kind: 'cut'; through: boolean; depth: string }
  // `from` is the edge the hole's position is being dimensioned from.
  | { kind: 'hole'; face: FaceReference | null; u: string; v: string; diameter: string; through: boolean; depth: string; from: EdgeReference | null; distanceMm: number | null; measuring: boolean }
  | { kind: 'fillet' | 'chamfer'; edges: EdgeReference[]; size: string }
);
export type ModifierKind = ModifierFeature['kind'];
export const featureVerbs: Record<ModifierKind, { title: string; create: string; done: string }> = {
  cut: { title: 'Cut', create: 'Create cut', done: 'Cut made' },
  hole: { title: 'Hole', create: 'Create hole', done: 'Hole made' },
  fillet: { title: 'Fillet', create: 'Create fillet', done: 'Edges filleted' },
  chamfer: { title: 'Chamfer', create: 'Create chamfer', done: 'Edges chamfered' },
};

const text = lengthFieldText;
const millimetres = typedLength;

/** The part as it stood before `featureId`: what that feature's faces and edges are chosen from. */
export function partBefore(part: PartDocument, featureId: string | null): KernelPart {
  const index = featureId ? part.features.findIndex(feature => feature.id === featureId) : -1;
  return { datumPlanes: part.datumPlanes, features: index < 0 ? part.features : part.features.slice(0, index) };
}

function draftOf(kind: ModifierKind, feature: ModifierFeature | undefined, units: AuthoringUnit): FeatureDraft {
  const id = feature?.id ?? null;
  if (kind === 'cut' || kind === 'hole') {
    const made = feature && (feature.kind === 'cut' || feature.kind === 'hole') ? feature : undefined;
    const through = made ? made.depthMm === null : true;
    const depth = text(made?.depthMm ?? 5, units);
    if (kind === 'cut') return { kind, id, through, depth };
    const hole = feature?.kind === 'hole' ? feature : undefined;
    const position = hole?.metadata.holePosition;
    const from = position && typeof position === 'object' && 'edge' in position ? position.edge as EdgeReference : null;
    const distanceMm = position && typeof position === 'object' && 'distanceMm' in position && typeof position.distanceMm === 'number' && Number.isFinite(position.distanceMm) ? position.distanceMm : null;
    return { kind, id, through, depth, face: hole?.face ?? null, u: text(hole?.at[0] ?? 0, units), v: text(hole?.at[1] ?? 0, units), diameter: text(hole?.diameterMm ?? 5, units), from, distanceMm, measuring: false };
  }
  const blend = feature?.kind === 'fillet' || feature?.kind === 'chamfer' ? feature : undefined;
  return { kind, id, edges: blend?.edges ?? [], size: text(blend ? (blend.kind === 'fillet' ? blend.radiusMm : blend.distanceMm) : 2, units) };
}

/** How far a hole's center, at `center` on a face with this normal, is from a straight
 * edge running along that face, and where it goes to stand `distanceMm` off it on the same
 * side. Null for an edge that is curved or crosses the face. */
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
  const offset = (center[0] - ends[0][0]) * across[0] + (center[1] - ends[0][1]) * across[1];
  const shifted = (by: number): [number, number] => [center[0] + across[0] * by, center[1] + across[1] * by];
  return {
    distanceMm: Math.abs(offset),
    signedDistanceMm: offset,
    /** The nearest point of the edge's line to the center. */
    foot: shifted(-offset),
    place: (distanceMm: number) => shifted(Math.sign(materialSide) * distanceMm - offset),
  };
}

/** The feature a complete draft describes. Throws what is still missing. */
export function featureFrom(draft: FeatureDraft, part: PartDocument, units: AuthoringUnit): ModifierFeature {
  const existing = part.features.find((feature): feature is ModifierFeature => feature.id === draft.id);
  const base = { id: draft.id ?? crypto.randomUUID(), name: existing?.name ?? featureName(part, draft.kind), metadata: existing?.metadata ?? {} };
  // A value left as it was shown stays the stored number, whatever the display rounded it to.
  const positive = (value: string, what: string, original?: number) => {
    const result = millimetres(value, units, original);
    if (!Number.isFinite(result) || result <= 0 || result > 100000) throw Error(`Enter ${what} greater than zero.`);
    return result;
  };
  if (draft.kind === 'cut') {
    const sketchId = existing?.kind === 'cut' ? existing.sketchId : openSketch(part)?.id;
    if (!sketchId) throw Error('Sketch the area to remove first.');
    return { ...base, kind: 'cut', sketchId, depthMm: draft.through ? null : positive(draft.depth, 'a depth', existing?.kind === 'cut' && existing.depthMm !== null ? existing.depthMm : undefined) };
  }
  if (draft.kind === 'hole') {
    if (!draft.face) throw Error('Choose the flat face the hole starts on.');
    const held = existing?.kind === 'hole' ? existing : undefined;
    const at = [draft.u, draft.v].map((value, i) => millimetres(value, units, held?.at[i])) as [number, number];
    if (at.some(value => !Number.isFinite(value))) throw Error('Enter both center coordinates.');
    const metadata = draft.from && draft.distanceMm !== null
      ? { ...base.metadata, holePosition: { edge: draft.from, distanceMm: Math.abs(draft.distanceMm) } }
      : Object.fromEntries(Object.entries(base.metadata).filter(([key]) => key !== 'holePosition'));
    return { ...base, metadata, kind: 'hole', face: draft.face, at, diameterMm: positive(draft.diameter, 'a diameter', held?.diameterMm), depthMm: draft.through ? null : positive(draft.depth, 'a depth', held?.depthMm ?? undefined) };
  }
  if (!draft.edges.length) throw Error('Choose at least one edge.');
  return draft.kind === 'fillet'
    ? { ...base, kind: 'fillet', edges: draft.edges, radiusMm: positive(draft.size, 'a radius', existing?.kind === 'fillet' ? existing.radiusMm : undefined) }
    : { ...base, kind: 'chamfer', edges: draft.edges, distanceMm: positive(draft.size, 'a distance', existing?.kind === 'chamfer' ? existing.distanceMm : undefined) };
}

/** State and rules for the cut, hole, fillet and chamfer panels. A feature is
 * applied only after the kernel has built it and checked the result. */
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

  const change = (patch: Partial<Record<'through', boolean> & Record<'depth' | 'u' | 'v' | 'diameter' | 'size', string>>) => {
    setDraft(current => {
      if (!current) return current;
      const moved = current.kind === 'hole' && ('u' in patch || 'v' in patch);
      return { ...current, ...patch, ...(moved ? { from: null, distanceMm: null, measuring: false } : {}) } as FeatureDraft;
    });
    setProblem('');
  };

  const close = () => { setDraft(null); setProblem(''); setChecking(false); };

  return {
    draft, problem, checking, change, close,
    setProblem,
    open(kind: ModifierKind, featureId: string | null = null) {
      const feature = part?.features.find((item): item is ModifierFeature => item.id === featureId);
      setDraft(draftOf(kind, feature, units));
      setProblem('');
      setChecking(false);
    },
    /** Put a hole on a face, at a clicked point or the face's middle, to the nearest millimetre. */
    chooseFace(face: KernelFace, point?: readonly [number, number, number]) {
      if (!face.normal) {
        setProblem('A hole starts on a flat face.');
        return;
      }
      const [u, v] = toFaceUV(point ?? face.center, face.normal).map(value => point ? Math.round(value) + 0 : value);
      setDraft(current => current?.kind === 'hole' ? { ...current, face: face.ref, u: text(u, units), v: text(v, units), from: null, distanceMm: null, measuring: false } : current);
      setProblem('');
    },
    /** Dimension the hole's position from an edge, or stop. */
    measureFrom(edge: EdgeReference | null, distanceMm?: number) {
      setDraft(current => current?.kind === 'hole' ? { ...current, from: edge ?? current.from, distanceMm: distanceMm ?? current.distanceMm, measuring: edge !== null } : current);
      setProblem('');
    },
    rememberPosition(edge: EdgeReference, distanceMm: number) {
      setDraft(current => current?.kind === 'hole' ? { ...current, from: edge, distanceMm } : current);
    },
    setCenter(u: string, v: string) {
      setDraft(current => current?.kind === 'hole'
        ? current.u === u && current.v === v ? current : { ...current, u, v }
        : current);
    },
    positionHole(edge: EdgeReference, distanceMm: number) {
      setDraft(current => current?.kind === 'hole' ? { ...current, from: edge, distanceMm, measuring: false } : current);
    },
    toggleEdge(edge: EdgeReference) {
      setDraft(current => {
        if (current?.kind !== 'fillet' && current?.kind !== 'chamfer') return current;
        const rest = current.edges.filter(item => edgeKey(item) !== edgeKey(edge));
        return { ...current, edges: rest.length < current.edges.length ? rest : [...current.edges, edge] };
      });
      setProblem('');
    },
    async submit(kernel: Kernel) {
      if (!part || !draft || checking) return null;
      try {
        const feature = featureFrom(draft, part, units);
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
        const done = draft.id ? `${feature.name} updated` : featureVerbs[feature.kind].done;
        latest.current.documents.apply(candidate, draft.id ? `Edit ${feature.name}` : featureVerbs[feature.kind].title, failure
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
