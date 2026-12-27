/* The lifelike whole body's skin: read from public/body/skin-32-groups.bin and moved with the posed skeleton (lifelikeBody.ts) by
 * linear-blend skinning, four groups a vertex, on the CPU each time the body is set. */
import { bodyManifest, groupOf, type FittedBody, type PosedBody, type Side } from './lifelikeBody';

export interface BodySkin {
  /** At rest, at the source's size, three numbers a vertex, in millimetres. */
  positions: Float32Array;
  indices: Uint16Array;
  /** Each vertex's four groups (255 for none) and their weights, which add up to 255. */
  groups: Uint8Array;
  weights: Uint8Array;
}

export function parseBodySkin(buffer: ArrayBuffer): BodySkin {
  const { layout } = bodyManifest.skin;
  const view = <T>(name: string, make: new (buffer: ArrayBuffer, offset: number, length: number) => T): T => new make(buffer, layout[name]!.offset, layout[name]!.length);
  const expected = Object.values(layout).reduce((end, part) => Math.max(end, part.offset + part.length * (part.type === 'Float32Array' ? 4 : part.type === 'Uint16Array' ? 2 : 1)), 0);
  if (buffer.byteLength !== expected) throw new Error(`The body's skin is ${buffer.byteLength} bytes; its manifest says ${expected}.`);
  return {
    positions: view('positions', Float32Array), indices: view('indices', Uint16Array),
    groups: view('groups', Uint8Array), weights: view('weights', Uint8Array),
  };
}

let loading: Promise<BodySkin> | null = null;
/** The skin, fetched once per page. */
export function loadBodySkin(): Promise<BodySkin> {
  loading ??= fetch('/body/skin-32-groups.bin').then(async response => {
    if (!response.ok) throw new Error(`/body/skin-32-groups.bin: ${response.status}`);
    return parseBodySkin(await response.arrayBuffer());
  }).catch(error => { loading = null; throw error; });
  return loading;
}

/** For each group, the twelve numbers of the move that takes a vertex at rest, at the source's size, to where the posed
 * body puts it: a 3 by 3 matrix by rows, then the offset. It is the group's frame after scaling its rest frame's axes. */
function groupMoves(posed: PosedBody): Float64Array {
  const moves = new Float64Array(bodyManifest.groups.length * 12);
  bodyManifest.groups.forEach((group, g) => {
    const { rest, origin } = group, frame = posed.frames[g]!, at = posed.origins[g]!;
    const scale = [posed.fitted.along[g]!, posed.fitted.across[g]!, posed.fitted.across[g]!];
    // world = at + frame · diag(scale) · restᵀ · (v - origin)
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += frame[k]![row]! * scale[k]! * rest[k]![col]!;
        moves[g * 12 + row * 3 + col] = sum;
      }
    }
    for (let row = 0; row < 3; row++) {
      const m = g * 12 + row * 3;
      moves[g * 12 + 9 + row] = at[row]! - (moves[m]! * origin[0] + moves[m + 1]! * origin[1] + moves[m + 2]! * origin[2]);
    }
  });
  return moves;
}

/** The skin's points in the pose, three numbers a vertex, written into `out`. */
export function poseSkin(skin: BodySkin, posed: PosedBody, out: Float32Array<ArrayBuffer> = new Float32Array(skin.positions.length)): Float32Array<ArrayBuffer> {
  const moves = groupMoves(posed), { positions, groups, weights } = skin, count = positions.length / 3;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3]!, y = positions[i * 3 + 1]!, z = positions[i * 3 + 2]!;
    let px = 0, py = 0, pz = 0;
    for (let k = 0; k < 4; k++) {
      const g = groups[i * 4 + k]!;
      if (g === 255) continue;
      const w = weights[i * 4 + k]! / 255, m = g * 12;
      px += w * (moves[m]! * x + moves[m + 1]! * y + moves[m + 2]! * z + moves[m + 9]!);
      py += w * (moves[m + 3]! * x + moves[m + 4]! * y + moves[m + 5]! * z + moves[m + 10]!);
      pz += w * (moves[m + 6]! * x + moves[m + 7]! * y + moves[m + 8]! * z + moves[m + 11]!);
    }
    out[i * 3] = px; out[i * 3 + 1] = py; out[i * 3 + 2] = pz;
  }
  return out;
}

/**
 * The skin's triangles without one side's forearm and hand from `keepMm` past the elbow, for where another forearm and hand
 * are drawn in their place. A vertex is in the forearm or hand by the group that moves it most; how far it is from the elbow
 * is along the forearm at the fitted size. A triangle with any vertex past the cut goes.
 */
export function trimmedIndices(skin: BodySkin, fitted: FittedBody, side: Side, keepMm: number): Uint16Array {
  const [upper, lower, hand] = (['lowerarm01', 'lowerarm02', 'hand'] as const).map(part => groupOf(part, side));
  const groups = bodyManifest.groups, startMm = { [upper]: 0, [lower]: groups[upper]!.lengthMm * fitted.along[upper]! };
  const count = skin.positions.length / 3, gone = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const g = skin.groups[i * 4]!;
    if (g === hand) { gone[i] = 1; continue; }
    if (g !== upper && g !== lower) continue;
    const { origin, rest } = groups[g]!;
    const along = (skin.positions[i * 3]! - origin[0]) * rest[0][0] + (skin.positions[i * 3 + 1]! - origin[1]) * rest[0][1] + (skin.positions[i * 3 + 2]! - origin[2]) * rest[0][2];
    gone[i] = startMm[g]! + along * fitted.along[g]! > keepMm ? 1 : 0;
  }
  const kept: number[] = [];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const [a, b, c] = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!gone[a] && !gone[b] && !gone[c]) kept.push(a, b, c);
  }
  return Uint16Array.from(kept);
}
