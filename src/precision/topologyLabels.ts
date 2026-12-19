/* Words for the kernel's face and edge names, for lists a person reads. */
import { edgeKey, faceKey, unsplit } from '../kernel/references';
import type { KernelEdge, KernelFace, KernelSolid } from '../kernel/types';
import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { isBoss, isScrewHole, type PartDocument } from './documents';
import type { Vec3 } from './model';

export interface Labelled<T> { key: string; label: string; item: T }
/** What a name needs from the part: which feature made each face. */
export type FeatureHistory = Pick<PartDocument, 'body' | 'features'>;

const directions: [Vec3, string][] = [
  [[0, 0, 1], 'Top'], [[0, 0, -1], 'Bottom'], [[0, -1, 0], 'Front'],
  [[0, 1, 0], 'Back'], [[1, 0, 0], 'Right'], [[-1, 0, 0], 'Left'],
];
const direction = (normal: Vec3 | null) => normal && directions.find(([axis]) => axis.every((value, i) => Math.abs(value - normal[i]) < 1e-6))?.[1];

/** Both lists read top first, then the other sides of the box, then everything else. */
const rank = (name: string) => {
  const index = directions.findIndex(([, side]) => name === side || name.startsWith(`${side} `));
  return index < 0 ? directions.length : index;
};

/** Repeated names get a number, in the kernel's stable face and edge order. */
function numbered<T>(entries: Labelled<T>[]): Labelled<T>[] {
  const total = new Map<string, number>();
  for (const entry of entries) total.set(entry.label, (total.get(entry.label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return entries.map(entry => {
    if (total.get(entry.label)! < 2) return entry;
    const n = (seen.get(entry.label) ?? 0) + 1;
    seen.set(entry.label, n);
    return { ...entry, label: `${entry.label} ${n}` };
  });
}

export function faceLabels(solid: KernelSolid, part: FeatureHistory): Labelled<KernelFace>[] {
  const base = part.body?.featureId;
  const named = numbered(solid.faces.map(face => {
    const maker = part.features.find(feature => feature.id === face.ref.featureId);
    const side = direction(face.normal);
    const shape = face.surface === 'plane' ? side ? `${side} face` : 'Angled face' : 'Curved face';
    const label = !maker || maker.id === base ? shape
      : maker.kind === 'hole' ? `${maker.name} ${face.ref.face.startsWith('floor') ? 'floor' : face.ref.face.startsWith('seat') ? `${(isScrewHole(maker.standard) ? maker.standard.seat : undefined) ?? 'seat'}${face.ref.face.startsWith('seat-floor') ? ' floor' : ''}` : 'wall'}`
        // A seat's faces go by what they are to the bearing: its bore or journal, and the shoulder that stops it.
        : maker.kind === 'bearing-seat' ? `${maker.name} ${{ bore: 'bore', journal: 'journal', shoulder: 'shoulder', collar: 'collar', wall: 'shoulder bore', floor: 'floor' }[unsplit(face.ref.face)] ?? 'face'}`
        : maker.kind === 'coupling-seat' ? `${maker.name} ${unsplit(face.ref.face) === 'journal' ? 'journal' : 'shoulder'}`
        : maker.kind === 'cut' || maker.kind === 'pattern' || maker.kind === 'seal-groove' ? `${maker.name} ${face.ref.face.startsWith('floor') ? 'floor' : side ? `${side.toLowerCase()}-facing wall` : 'wall'}`
          // An added boss or revolve says which way its flat faces look, as the first solid's do.
          : isBoss(maker) ? `${maker.name} ${face.surface !== 'plane' ? 'wall' : side ? `${side.toLowerCase()} face` : 'angled face'}`
            : `${maker.name} ${face.ref.face.startsWith('corner') ? 'corner' : 'face'}`;
    return { key: faceKey(face.ref), label, item: face };
  }));
  return named.sort((a, b) => rank(a.label) - rank(b.label));
}

/** Edges named by the two faces they join, "Top / Front", sides of the box first. */
function edgesByName(solid: KernelSolid, part: FeatureHistory) {
  const faces = new Map(faceLabels(solid, part).map(face => [face.key, face.label.replace(/^(Top|Bottom|Front|Back|Right|Left) face/, '$1')]));
  const listed = solid.edges.flatMap(edge => {
    if (!edge.ref) return [];
    const sides = edge.ref.faces.map(face => faces.get(faceKey(face)) ?? 'Face').sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    return [{ key: edgeKey(edge.ref), name: sides.join(' / '), sides, item: edge }];
  });
  // The list reads top first, not in whatever order the kernel holds the edges.
  return listed.sort((a, b) => rank(a.sides[0]) - rank(b.sides[0]) || rank(a.sides[1]) - rank(b.sides[1])
    || a.name.localeCompare(b.name, 'en', { numeric: true }) || a.item.lengthMm - b.item.lengthMm);
}

export function edgeNames(solid: KernelSolid, part: FeatureHistory): Labelled<KernelEdge>[] {
  return numbered(edgesByName(solid, part).map(({ key, name, item }) => ({ key, label: name, item })));
}

/** "Top / Front, 80 mm": edge names with their lengths, for choosing from a list. */
export function edgeLabels(solid: KernelSolid, part: FeatureHistory, units: AuthoringUnit): Labelled<KernelEdge>[] {
  const length = new Intl.NumberFormat('en-US', { maximumFractionDigits: units === 'm' ? 4 : 2 });
  return numbered(edgesByName(solid, part).map(({ key, name, item }) => ({ key, label: `${name}, ${length.format(lengthFromMm(item.lengthMm, units))} ${units}`, item })));
}
