/* What the open feature panel marks on the model: what has been chosen, and what it will make. */
import { edgeKey, faceAxes, faceKey, fromFaceUV } from '../kernel/references';
import type { KernelFace, KernelSolid } from '../kernel/types';
import { centerlineMm, grooveOf, grooveProblem } from '../library/seals';
import { bearingSeatSize } from '../library/bearingSeats';
import { keySeat, ringSize, ringStandardFor } from '../library/shaftStandards';
import { couplingHub } from '../library/fittingStandards';
import type { AuthoringUnit } from '../types';
import { typedLength } from '../units/typedLength';
import type { PartDocument, PlaneBase, PlanePoint } from './documents';
import { copiedWith, draftDiameter, featureFrom, grooveSpec, straightDirection, type FeatureDraft, type GrooveDraft, type PatternDraft } from './featureDraft';
import { seatMade } from '../library/standards';
import type { PlaneFrame, Vec3 } from './model';
import { patternTransforms, transformPoint } from './patterns';
import { partMiddle } from './partSolid';
import { framePoint, normalFrame, offsetFrame, planeKeyOf, pointsFrame, squareOver } from './planes';
import { keywayOutline, roundSurfaces, shaftCircle, shaftFrame, surfaceRef } from './shaftSeat';
import { threadLines, threadOn, threadSize } from './threads';
import { noHighlight, type Highlight } from './TopologyScene';

export interface PreviewContext {
  part: PartDocument;
  /** The solid as it stood before the feature being defined. */
  solid: KernelSolid | null;
  frames: ReadonlyMap<string, PlaneFrame>;
  units: AuthoringUnit;
}

const faceOf = (solid: KernelSolid | null, key: string) => solid?.faces.find(face => faceKey(face.ref) === key);

function frameOfBase({ frames, solid }: PreviewContext, base: PlaneBase): PlaneFrame | null {
  if (base.kind === 'plane') return frames.get(base.planeId) ?? null;
  const face = faceOf(solid, faceKey(base.face));
  return face?.normal ? normalFrame(face.normal, face.center) : null;
}

/** Where a point a plane goes through is, if it can be found. */
export function pointAt({ part, frames, solid }: PreviewContext, point: PlanePoint): Vec3 | null {
  if (point.kind === 'sketch-point') {
    const sketch = part.features.find(feature => feature.id === point.sketchId);
    if (sketch?.kind !== 'sketch') return null;
    const frame = frames.get(planeKeyOf(sketch)), uv = sketch.points.find(item => item.id === point.pointId)?.uv;
    return frame && uv ? framePoint(frame, ...uv) : null;
  }
  const key = point.faces.map(faceKey).sort().join('|');
  return solid?.corners.find(corner => corner.index === point.index && corner.faces.map(faceKey).sort().join('|') === key)?.point ?? null;
}

/** The plane the panel describes so far. */
export function draftFrame(draft: Extract<FeatureDraft, { kind: 'plane' }>, context: PreviewContext): PlaneFrame | null {
  if (draft.mode === 'offset') {
    const base = draft.from && frameOfBase(context, draft.from);
    const offset = typedLength(draft.offset, context.units);
    return base && Number.isFinite(offset) ? offsetFrame(base, offset) : null;
  }
  const [a, b, c] = draft.points.map(point => point && pointAt(context, point));
  try { return a && b && c ? pointsFrame(a, b, c) : null; } catch { return null; }
}

/** The outlines of each copy the pattern panel describes, when it is complete enough. */
function copies(draft: PatternDraft, context: PreviewContext): Vec3[][] {
  const { part, solid, units, frames } = context;
  if (!solid) return [];
  const sources = copiedWith(part, draft.sources);
  const outlines = solid.edges.filter(edge => edge.ref?.faces.some(face => sources.has(face.featureId)))
    .map(edge => Array.from({ length: edge.points.length / 3 }, (_, i) => [edge.points[i * 3], edge.points[i * 3 + 1], edge.points[i * 3 + 2]] as Vec3));
  if (!outlines.length) return [];
  try {
    const feature = featureFrom(draft, part, units, frames);
    if (feature.kind !== 'pattern') return [];
    return patternTransforms(feature.layout, {
      mirrorPlane: about => frameOfBase(context, about),
      cylinderAxis: face => faceOf(solid, faceKey(face))?.cylinder ?? null,
      edgeDirection: edge => straightDirection(solid, edge),
    }).flatMap(matrix => outlines.map(outline => outline.map(point => transformPoint(matrix, point))));
  } catch {
    // The panel says what is missing when the feature is created.
    return [];
  }
}

/** The two edges the groove will have where it opens. */
function grooveLoops(draft: GrooveDraft, face: KernelFace, units: AuthoringUnit): Vec3[][] | undefined {
  let spec: ReturnType<typeof grooveSpec>;
  // The panel says what is missing.
  try { spec = grooveSpec(draft, units); } catch { return undefined; }
  const groove = grooveOf(spec);
  if (!groove || grooveProblem(spec)) return undefined;
  const half = groove.widthMm / 2, { placement } = spec;
  const around = (count: number, at: (angle: number) => Vec3) => Array.from({ length: count + 1 }, (_, i) => at(i / count * 2 * Math.PI));
  if (placement.on === 'round') {
    if (!face.cylinder) return undefined;
    const { point, direction, radiusMm, fromMm, toMm } = face.cylinder;
    const center = placement.fromFarEnd ? toMm - placement.offsetMm : fromMm + placement.offsetMm;
    const { u, v } = faceAxes(direction);
    return [-half, half].map(side => around(64, angle => [0, 1, 2].map(i => point[i] + direction[i] * (center + side) + radiusMm * (u[i] * Math.cos(angle) + v[i] * Math.sin(angle))) as unknown as Vec3));
  }
  if (!face.normal) return undefined;
  const center = fromFaceUV(placement.at, face.normal, face.center), { u, v } = faceAxes(face.normal);
  const at = (a: number, b: number) => [0, 1, 2].map(i => center[i] + u[i] * a + v[i] * b) as unknown as Vec3;
  const { path } = placement;
  return [-half, half].map(side => {
    if (path.shape === 'circle') {
      const radius = centerlineMm(path, placement.pressure, groove)! / 2 + side;
      return around(64, angle => at(radius * Math.cos(angle), radius * Math.sin(angle)));
    }
    // A rounded rectangle: four quarter circles about the corner centers, joined by straight runs.
    const radius = path.cornerRadiusMm + side, x = path.lengthMm / 2 - path.cornerRadiusMm, y = path.widthMm / 2 - path.cornerRadiusMm;
    const corners = [[x, y], [-x, y], [-x, -y], [x, -y]].flatMap(([a, b], quarter) => Array.from({ length: 13 }, (_, i) => {
      const angle = (quarter + i / 12) * Math.PI / 2;
      return at(a + radius * Math.cos(angle), b + radius * Math.sin(angle));
    }));
    return [...corners, corners[0]];
  });
}

/** A plane to show while its feature is being defined. */
const shownPlane = (frame: PlaneFrame | null, { part }: PreviewContext) => frame ? squareOver(frame, partMiddle(part)) : undefined;

export function featurePreview(draft: FeatureDraft, context: PreviewContext, hovered: Highlight = noHighlight): Highlight {
  const { solid, units } = context;
  if (draft.kind === 'fillet' || draft.kind === 'chamfer') return { faces: [], edges: [...draft.edges.map(edgeKey), ...hovered.edges] };
  if (draft.kind === 'hole') {
    const face = draft.face && faceOf(solid, faceKey(draft.face));
    const [u, v, typed] = [draft.u, draft.v, draft.diameter].map(value => typedLength(value, units));
    // A seated hole opens on the face as wide as its seat.
    const diameter = seatMade(draftDiameter(draft, context.units), draft.standard ?? undefined)?.diameterMm ?? typed;
    return {
      faces: [...draft.face ? [faceKey(draft.face)] : [], ...hovered.faces],
      edges: [],
      circle: face?.normal && [u, v].every(Number.isFinite) && diameter > 0 && diameter <= 100000
        ? { center: fromFaceUV([u, v], face.normal, face.center), normal: face.normal, radius: diameter / 2 } : undefined,
    };
  }
  if (draft.kind === 'seal-groove') {
    const face = draft.face && faceOf(solid, faceKey(draft.face));
    return { faces: [...draft.face ? [faceKey(draft.face)] : [], ...hovered.faces], edges: [], loops: face ? grooveLoops(draft, face, units) : undefined };
  }
  if (draft.kind === 'plane') {
    return {
      faces: [...draft.mode === 'offset' && draft.from?.kind === 'face' ? [faceKey(draft.from.face)] : [], ...hovered.faces],
      edges: [],
      plane: shownPlane(draftFrame(draft, context), context),
      marks: draft.mode === 'points' ? draft.points.flatMap(point => (point && pointAt(context, point)) ? [pointAt(context, point)!] : []) : undefined,
    };
  }
  if (draft.kind === 'thread') {
    const face = draft.face && faceOf(solid, faceKey(draft.face)), size = threadSize(draft.designation);
    const length = typedLength(draft.length, units);
    let loops: Vec3[][] | undefined;
    if (face?.cylinder && size && (draft.full || length > 0)) {
      const mark = threadOn(face.cylinder, { featureId: '', lengthMm: draft.full ? null : length, fromFarEnd: !draft.full && draft.fromFarEnd, ...size });
      const { helix, circle } = threadLines(mark);
      loops = [helix, circle];
    }
    return { faces: [...draft.face ? [faceKey(draft.face)] : [], ...hovered.faces], edges: [], loops };
  }
  if (draft.kind === 'bearing-seat') {
    const size = bearingSeatSize(draft.designation);
    if (draft.seat === 'bore') {
      const face = draft.face && faceOf(solid, faceKey(draft.face));
      const [u, v] = [draft.u, draft.v].map(value => typedLength(value, units));
      return {
        faces: [...draft.face ? [faceKey(draft.face)] : [], ...hovered.faces],
        edges: [],
        circle: size && face?.normal && [u, v].every(Number.isFinite) ? { center: fromFaceUV([u, v], face.normal, face.center), normal: face.normal, radius: size.outerMm / 2 } : undefined,
      };
    }
    const surface = draft.face && solid && roundSurfaces(solid, context.part).find(item => item.key === faceKey(draft.face!));
    const at = typedLength(draft.at, units);
    // Where the bearing will sit: its two faces round the shaft.
    const frame = surface && shaftFrame(surface.cylinder, draft.fromFarEnd);
    const loops = size && frame && at >= 0 ? [shaftCircle(frame, at), shaftCircle(frame, at + size.widthMm)] : undefined;
    const shown = surface ? solid!.faces.filter(face => faceKey(surfaceRef(face.ref)) === surface.key).map(face => faceKey(face.ref)) : [];
    return { faces: [...shown, ...hovered.faces], edges: [], loops };
  }
  if (draft.kind === 'coupling-seat') {
    const surface = draft.face && solid && roundSurfaces(solid, context.part).find(item => item.key === faceKey(draft.face!));
    const hub = couplingHub(draft.sizeMm);
    // How far the hub comes down the shaft.
    const loops = surface && hub ? [shaftCircle(shaftFrame(surface.cylinder, draft.fromFarEnd), hub.hubMm)] : undefined;
    const shown = surface ? solid!.faces.filter(face => faceKey(surfaceRef(face.ref)) === surface.key).map(face => faceKey(face.ref)) : [];
    return { faces: [...shown, ...hovered.faces], edges: [], loops };
  }
  if (draft.kind === 'keyway' || draft.kind === 'ring-groove') {
    const surface = draft.face && solid && roundSurfaces(solid, context.part).find(item => item.key === faceKey(draft.face!));
    const loops: Vec3[][] = [];
    const at = typedLength(draft.at, units);
    if (surface && draft.kind === 'ring-groove') {
      const ring = ringSize(surface.cylinder.radiusMm * 2, ringStandardFor(surface.cylinder.internal));
      if (ring && at >= 0) {
        const frame = shaftFrame(surface.cylinder, draft.fromFarEnd);
        loops.push(shaftCircle(frame, at), shaftCircle(frame, at + ring.grooveWidthMm));
      }
    } else if (surface && draft.kind === 'keyway') {
      const seat = keySeat(draft.keyStandard, surface.cylinder.radiusMm * 2);
      const angle = draft.angle.trim() ? Number(draft.angle) : NaN;
      const length = typedLength(draft.length, units);
      // A bore's keyseat runs its whole length, and lies inside it, where an outline would not show.
      if (seat && !surface.cylinder.internal && at >= 0 && length > 0 && Number.isFinite(angle)) {
        loops.push(keywayOutline(shaftFrame(surface.cylinder, draft.fromFarEnd, angle), at, length, seat.widthMm, draft.form === 'A'));
      }
    }
    const shown = surface ? solid!.faces.filter(face => faceKey(surfaceRef(face.ref)) === surface.key).map(face => faceKey(face.ref)) : [];
    return { faces: [...shown, ...hovered.faces], edges: [], ...loops.length && { loops } };
  }
  if (draft.kind === 'pattern') {
    const sources = copiedWith(context.part, draft.sources);
    return {
      // What is being copied, and the faces the layout refers to.
      faces: [
        ...solid?.faces.filter(face => sources.has(face.ref.featureId)).map(face => faceKey(face.ref)) ?? [],
        ...draft.layout === 'circular' && typeof draft.around !== 'string' ? [faceKey(draft.around)] : [],
        ...hovered.faces,
      ],
      edges: [
        ...draft.layout === 'linear' ? [draft.along, ...draft.second ? [draft.along2] : []].flatMap(along => typeof along === 'string' ? [] : [edgeKey(along)]) : [],
        ...hovered.edges,
      ],
      loops: copies(draft, context),
      plane: draft.layout === 'mirror' && draft.about ? shownPlane(frameOfBase(context, draft.about), context) : undefined,
    };
  }
  return noHighlight;
}
