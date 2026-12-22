/* The lifelike forearm and hand: MyoHand's 29 bones under a MakeHuman skin, fitted to a measured hand and moved by the
 * frames poseHand works out. The assets are built once by scripts/hand-assets/build.mjs, at the size the sources have,
 * with joints straight, as a right hand in arm coordinates; docs/lifelike-hand.md says how they are made and fitted.
 *
 * Fitting turns each point of an asset into a point in the frame of each bone that moves it, at the measured size. A
 * pose then carries those points with the bone's frame and blends them by the skin's weights, so a knuckle stays a
 * knuckle wherever the finger is. A left hand is the right one mirrored across the hand. */
import { Matrix4 } from 'three';
import { AXIS_HEIGHT_MM, type Oval } from '../armShape';
import manifestJson from './myoHand.json';
import { palmTarget, type HandModel, type PosedHand } from './handShape';

interface Layout { offset: number; length: number; type: 'Float32Array' | 'Uint16Array' | 'Uint8Array' }
interface Row { x: number; yc: number; zc: number; hw: number; hd: number }
export interface HandManifest {
  sources: Record<string, { project: string; url: string; commit: string; license: string; files: string }>;
  groups: string[];
  joints: { name: string; body: string; at: number[]; axis: number[]; rangeRad: number[]; positiveBends: boolean }[];
  frames: Record<string, { origin: number[]; x: number[]; y: number[]; z: number[] }>;
  extents: Record<string, { lengthMm: number; widthMm: number; depthMm: number }>;
  palm: Row[]; forearm: Row[];
  crease: number[]; knuckles: Record<string, number[]>;
  skin: { vertexCount: number; indexCount: number; layout: Record<string, Layout> };
  bones: { name: string; group: number; vertexCount: number; indexCount: number; positions: Layout; indices: Layout }[];
}
export const manifest = manifestJson as unknown as HandManifest;

export interface HandAssets {
  skin: { positions: Float32Array; indices: Uint16Array; groups: Uint8Array; weights: Uint8Array; nail: Uint8Array; crease: Uint8Array };
  bones: { name: string; group: number; positions: Float32Array; indices: Uint16Array }[];
}

const typed = (buffer: ArrayBuffer, layout: Layout) => {
  const Kind = { Float32Array, Uint16Array, Uint8Array }[layout.type];
  return new Kind(buffer, layout.offset, layout.length);
};

/** The two files the build wrote, read. */
export function parseHandAssets(skin: ArrayBuffer, bones: ArrayBuffer): HandAssets {
  const layout = manifest.skin.layout;
  return {
    skin: {
      positions: typed(skin, layout.positions!) as Float32Array, indices: typed(skin, layout.indices!) as Uint16Array,
      groups: typed(skin, layout.groups!) as Uint8Array, weights: typed(skin, layout.weights!) as Uint8Array,
      nail: typed(skin, layout.nail!) as Uint8Array, crease: typed(skin, layout.crease!) as Uint8Array,
    },
    bones: manifest.bones.map(b => ({ name: b.name, group: b.group, positions: typed(bones, b.positions) as Float32Array, indices: typed(bones, b.indices) as Uint16Array })),
  };
}

let loading: Promise<HandAssets> | null = null;
/** The assets, fetched once per page. */
export function loadHandAssets(): Promise<HandAssets> {
  loading ??= Promise.all(['/hand/skin.bin', '/hand/bones.bin'].map(async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.arrayBuffer();
  })).then(([skin, bones]) => parseHandAssets(skin!, bones!), error => { loading = null; throw error; });
  return loading;
}

/* ---- Fitting ---- */

/** The groups in the order of the assets' weights: the forearm, the hand, each finger's three bones, the thumb's. */
const SECTION_GROUPS = 2;

const rowAt = (rows: Row[], x: number): Row => {
  const first = rows[0]!, last = rows.at(-1)!;
  if (x <= first.x) return first;
  if (x >= last.x) return last;
  const k = Math.min(rows.length - 2, Math.floor((x - first.x) / (rows[1]!.x - first.x)));
  const a = rows[k]!, b = rows[k + 1]!, t = (x - a.x) / (b.x - a.x);
  const mix = (p: number, q: number) => p + (q - p) * t;
  return { x, yc: mix(a.yc, b.yc), zc: mix(a.zc, b.zc), hw: mix(a.hw, b.hw), hd: mix(a.hd, b.hd) };
};

/** Half a section's width and depth at `atMm` along a forearm drawn as sections, from the wrist crease. */
function ovalAt(sections: { atMm: number; oval: Oval }[], atMm: number): { hw: number; hd: number } {
  let k = 0;
  while (k + 2 < sections.length && sections[k + 1]!.atMm < atMm) k++;
  const a = sections[k]!, b = sections[k + 1] ?? a, span = b.atMm - a.atMm, t = span > 0 ? Math.min(1, Math.max(0, (atMm - a.atMm) / span)) : 0;
  return { hw: a.oval.halfWidth + (b.oval.halfWidth - a.oval.halfWidth) * t, hd: a.oval.halfDepth + (b.oval.halfDepth - a.oval.halfDepth) * t };
}

export interface FittedBody {
  vertexCount: number;
  /** Four influences a vertex: each's group, its weight, and where the vertex is in that group's frame. */
  group: Uint8Array; weight: Float32Array; local: Float32Array;
  indices: Uint16Array;
  nail: Uint8Array; crease: Uint8Array;
  bones: { name: string; group: number; local: Float32Array; indices: Uint16Array }[];
}

/** How the assets are turned into this hand: the forearm sections to fit, or null to leave the forearm to the measured arm. */
export function fitBody(assets: HandAssets, model: HandModel, forearm: { atMm: number; oval: Oval }[] | null): FittedBody {
  const mirror = model.toThumb === 1 ? -1 : 1;
  const middleKnuckleC = manifest.knuckles.middle![0]!;
  const handStretch = model.fingers.middle.knuckle.x / middleKnuckleC;
  // The skin's own end, not the last 4 mm section row: the stretch has to put the cut exactly at the measured arm's end.
  let cutC = 0;
  for (let i = 0; i < manifest.skin.vertexCount; i++) cutC = Math.max(cutC, assets.skin.positions[i * 3]!);
  const armLength = forearm ? forearm.at(-1)!.atMm : 0;
  const armStretch = armLength / cutC;
  const { wrist } = model;

  /** A point of the forearm or palm, taken to the measured section there, in the arm's coordinates. */
  const section = (x: number, y: number, z: number): [number, number, number] => {
    const rows = x > 0 ? manifest.forearm : manifest.palm, row = rowAt(rows, x);
    let target: { hw: number; hd: number }, xa: number;
    if (x > 0) {
      xa = forearm ? x * armStretch : 0;
      target = forearm ? ovalAt(forearm, xa) : { hw: wrist.widthMm / 2, hd: wrist.depthMm / 2 };
    } else {
      xa = x * handStretch;
      const t = palmTarget(model, xa);
      target = { hw: t.halfWidth, hd: t.halfDepth };
    }
    // The forearm's sections are squarer than the measured ovals: drawn at their own corners they would stand out past the
    // cuff, which is made to the oval, so a corner is drawn on the oval. The hand is not squeezed: the back-of-hand piece
    // and the rings are made to the skin as it is (fit.ts), except the thumb's side of the palm: the thumb's base is placed from
    // the model, not the skin, and its web there runs wider than the breadth measured across the knuckles.
    const u = (y - row.yc) / row.hw, v = (z - row.zc) / row.hd;
    const squeeze = x > 0 || (u < 0 && v < 0);
    const r = squeeze ? Math.max(1, Math.hypot(u, v)) : 1;
    // The arm's middle line is AXIS_HEIGHT_MM above the floor, where the fingers, the measured arm and the parts are.
    return [xa, (u / r) * target.hw, AXIS_HEIGHT_MM + (v / r) * target.hd];
  };

  const segment = (group: number) => {
    const name = manifest.groups[group]!, number = Number(name.at(-1));
    return name.startsWith('thumb') ? model.thumb.segments[number]! : model.fingers[name.slice(0, -1) as keyof HandModel['fingers']].segments[number]!;
  };
  const scales = manifest.groups.map((name, g) => {
    if (g < SECTION_GROUPS) return null;
    const e = manifest.extents[name]!, s = segment(g);
    return [s.lengthMm / e.lengthMm, s.widthMm / e.widthMm, s.depthMm / e.depthMm] as const;
  });
  /** A point of the assets, in the frame of the group that moves it, at this hand's size. */
  const local = (group: number, x: number, y: number, z: number, out: Float32Array, at: number) => {
    let p: [number, number, number];
    if (group < SECTION_GROUPS) p = section(x, y, z);
    else {
      const f = manifest.frames[manifest.groups[group]!]!, s = scales[group]!;
      const dx = x - f.origin[0]!, dy = y - f.origin[1]!, dz = z - f.origin[2]!;
      p = [(dx * f.x[0]! + dy * f.x[1]! + dz * f.x[2]!) * s[0], (dx * f.y[0]! + dy * f.y[1]! + dz * f.y[2]!) * s[1], (dx * f.z[0]! + dy * f.z[1]! + dz * f.z[2]!) * s[2]];
    }
    out[at] = p[0]; out[at + 1] = mirror * p[1]; out[at + 2] = p[2];
  };

  const { skin } = assets, count = manifest.skin.vertexCount;
  const group = new Uint8Array(skin.groups), weight = new Float32Array(count * 4), placed = new Float32Array(count * 12);
  for (let i = 0; i < count; i++) {
    const x = skin.positions[i * 3]!, y = skin.positions[i * 3 + 1]!, z = skin.positions[i * 3 + 2]!;
    for (let k = 0; k < 4; k++) {
      const g = group[i * 4 + k]!;
      weight[i * 4 + k] = skin.weights[i * 4 + k]! / 255;
      if (g === 255 || weight[i * 4 + k] === 0) { group[i * 4 + k] = 0; weight[i * 4 + k] = 0; continue; }
      local(g, x, y, z, placed, (i * 4 + k) * 3);
    }
  }
  // A left hand is the right one turned inside out, so its triangles run the other way round.
  const flip = (indices: Uint16Array) => {
    const out = new Uint16Array(indices);
    if (mirror === -1) for (let t = 0; t < out.length; t += 3) { const b = out[t + 1]!; out[t + 1] = out[t + 2]!; out[t + 2] = b; }
    return out;
  };
  const bones = assets.bones.map(b => {
    const points = new Float32Array(b.positions.length);
    for (let i = 0; i < b.positions.length; i += 3) local(b.group, b.positions[i]!, b.positions[i + 1]!, b.positions[i + 2]!, points, i);
    return { name: b.name, group: b.group, local: points, indices: flip(b.indices) };
  });
  return { vertexCount: count, group, weight, local: placed, indices: flip(skin.indices), nail: skin.nail, crease: skin.crease, bones };
}

/** The frames that move the groups, in the assets' order. */
export const groupFrames = (posed: PosedHand): Matrix4[] =>
  [posed.forearm, posed.hand, ...Object.values(posed.fingers).flat(), ...posed.thumb];

/** The skin's vertices with each group moved to its frame, into `out` (three numbers a vertex). */
export function poseSkin(body: FittedBody, frames: readonly Matrix4[], out: Float32Array): void {
  for (let i = 0; i < body.vertexCount; i++) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = body.weight[i * 4 + k]!;
      if (w === 0) continue;
      const e = frames[body.group[i * 4 + k]!]!.elements, at = (i * 4 + k) * 3;
      const px = body.local[at]!, py = body.local[at + 1]!, pz = body.local[at + 2]!;
      x += w * (e[0]! * px + e[4]! * py + e[8]! * pz + e[12]!);
      y += w * (e[1]! * px + e[5]! * py + e[9]! * pz + e[13]!);
      z += w * (e[2]! * px + e[6]! * py + e[10]! * pz + e[14]!);
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
}
