/* Builds the lifelike whole body's assets from the MakeHuman base mesh and its default skeleton:
 *
 *   node scripts/body-assets/build.mjs --makehuman <makehuman checkout>
 *
 * It writes public/body/skin.bin and src/body/lifelikeBody.json. The source, its commit and its license are in
 * docs/dependency-license-verification.md; what is built and how it is fitted and posed is in docs/lifelike-body.md.
 * Only three files of the checkout are read (makehuman/data/3dobjs/base.obj, makehuman/data/rigs/default.mhskel and
 * default_weights.mhw), so a checkout of just those, at the commit the manifest records, builds the same assets.
 *
 * Everything is written in the app's world frame at the size the source has: millimetres, x forward (the way the person
 * faces), y to the person's left, z up, the soles on the floor at z = 0 and the body's middle at y = 0. MakeHuman's own
 * frame is x to the person's left, y up and z forward, in decimetres. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]]] : pairs, []));
if (!args.makehuman) throw new Error('usage: build.mjs --makehuman <makehuman checkout>');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MH = resolve(args.makehuman);
/** The commit the checkout is at; a checkout of only the three files names it in a file of its own. */
const commitOf = dir => existsSync(join(dir, '.git')) ? execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() : readFileSync(join(dir, 'COMMIT'), 'utf8').trim();

/* ---- small vector and rotation helpers; a rotation is three columns, the images of x, y and z ---- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(...a);
const unit = a => mul(a, 1 / len(a));
const apply = (R, v) => add(add(mul(R[0], v[0]), mul(R[1], v[1])), mul(R[2], v[2]));
const compose = (A, B) => B.map(column => apply(A, column));
const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** The turn by `angle` about the unit `axis` (Rodrigues). */
function about(axis, angle) {
  const [x, y, z] = axis, c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [
    [t * x * x + c, t * x * y + s * z, t * x * z - s * y],
    [t * x * y - s * z, t * y * y + c, t * y * z + s * x],
    [t * x * z + s * y, t * y * z - s * x, t * z * z + c],
  ];
}
/** The least turn that takes the unit `from` onto the unit `to`. */
function swing(from, to) {
  const axis = cross(from, to), sine = len(axis), cosine = dot(from, to);
  if (sine < 1e-9) return cosine > 0 ? IDENTITY : about(unit(cross(from, Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), Math.PI);
  return about(mul(axis, 1 / sine), Math.atan2(sine, cosine));
}
const round = (x, places) => Number(x.toFixed(places));
const DOWN = [0, 0, -1], UP = [0, 0, 1], FORWARD = [1, 0, 0];

/* ---- MakeHuman, in the app's frame ---- */
const toApp = ([x, y, z]) => [z * 100, x * 100, y * 100];
const objLines = readFileSync(join(MH, 'makehuman/data/3dobjs/base.obj'), 'utf8').split('\n');
const ALL = objLines.filter(l => l.startsWith('v ')).map(l => toApp(l.split(/\s+/).slice(1, 4).map(Number)));
const rig = JSON.parse(readFileSync(join(MH, 'makehuman/data/rigs/default.mhskel'), 'utf8'));
const weightFile = JSON.parse(readFileSync(join(MH, 'makehuman/data/rigs/default_weights.mhw'), 'utf8')).weights;

// The skin is the base mesh's "body" group; the helpers (tights, hair, eyes, teeth) are left out.
const bodyStart = objLines.findIndex(l => l === 'g body'), bodyEnd = objLines.findIndex((l, i) => i > bodyStart && l.startsWith('g '));
const quads = objLines.slice(bodyStart, bodyEnd).filter(l => l.startsWith('f ')).map(l => l.split(/\s+/).slice(1).map(p => Number(p.split('/')[0]) - 1));
const vertexCount = Math.max(...quads.flat()) + 1;
if (new Set(quads.flat()).size !== vertexCount) throw new Error('the body group does not use the first vertices in order');
// MakeHuman's quads wind counter-clockwise seen from outside, in its frame and so in ours, which is only a turn of it.
const triangles = quads.flatMap(q => q.length === 4 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [q]);
const floor = Math.min(...ALL.slice(0, vertexCount).map(v => v[2]));
const lift = v => [v[0], v[1], v[2] - floor];
const V = ALL.slice(0, vertexCount).map(lift);
const restHeight = Math.max(...V.map(v => v[2]));
const joint = name => { const ids = rig.joints[name]; return lift(ids.reduce((sum, i) => add(sum, mul(ALL[i], 1 / ids.length)), [0, 0, 0])); };
const headOf = bone => joint(rig.bones[bone].head), tailOf = bone => joint(rig.bones[bone].tail);

/* ---- The groups the app poses: MakeHuman's 163 bones gathered into the body's moving parts ---- */
const SIDES = ['L', 'R'];
/** Each group: the bone whose head is its joint, where its length runs to, its parent, and the bones it gathers. */
const GROUPS = [
  { name: 'root', origin: headOf('root'), end: add(headOf('root'), UP), parent: null },
  ...['spine05', 'spine04', 'spine03', 'spine02', 'spine01'].map((bone, i, all) => ({ name: bone, origin: headOf(bone), end: tailOf(bone), parent: i ? all[i - 1] : 'root' })),
  { name: 'neck', origin: headOf('neck01'), end: headOf('head'), parent: 'spine01' },
  { name: 'head', origin: headOf('head'), end: add(headOf('head'), UP), parent: 'neck' },
  ...SIDES.flatMap(s => [
    { name: `clavicle.${s}`, origin: headOf(`clavicle.${s}`), end: tailOf(`clavicle.${s}`), parent: 'spine01' },
    { name: `shoulder.${s}`, origin: headOf(`shoulder01.${s}`), end: tailOf(`shoulder01.${s}`), parent: `clavicle.${s}` },
    { name: `upperarm01.${s}`, origin: headOf(`upperarm01.${s}`), end: headOf(`upperarm02.${s}`), parent: `shoulder.${s}` },
    { name: `upperarm02.${s}`, origin: headOf(`upperarm02.${s}`), end: headOf(`lowerarm01.${s}`), parent: `upperarm01.${s}` },
    { name: `lowerarm01.${s}`, origin: headOf(`lowerarm01.${s}`), end: headOf(`lowerarm02.${s}`), parent: `upperarm02.${s}` },
    { name: `lowerarm02.${s}`, origin: headOf(`lowerarm02.${s}`), end: headOf(`wrist.${s}`), parent: `lowerarm01.${s}` },
    { name: `hand.${s}`, origin: headOf(`wrist.${s}`), end: tailOf(`finger3-3.${s}`), parent: `lowerarm02.${s}` },
    { name: `upperleg01.${s}`, origin: headOf(`upperleg01.${s}`), end: headOf(`upperleg02.${s}`), parent: 'root' },
    { name: `upperleg02.${s}`, origin: headOf(`upperleg02.${s}`), end: headOf(`lowerleg01.${s}`), parent: `upperleg01.${s}` },
    { name: `lowerleg01.${s}`, origin: headOf(`lowerleg01.${s}`), end: headOf(`lowerleg02.${s}`), parent: `upperleg02.${s}` },
    { name: `lowerleg02.${s}`, origin: headOf(`lowerleg02.${s}`), end: headOf(`foot.${s}`), parent: `lowerleg01.${s}` },
    { name: `foot.${s}`, origin: headOf(`foot.${s}`), end: tailOf(`foot.${s}`), parent: `lowerleg02.${s}` },
  ]),
];
const groupIndex = name => { const i = GROUPS.findIndex(g => g.name === name); if (i < 0) throw new Error(`no group ${name}`); return i; };
function groupOfBone(bone) {
  const side = bone.match(/\.([LR])$/)?.[1];
  if (bone === 'root' || /^pelvis\./.test(bone)) return 'root';
  if (/^spine0[1-5]$/.test(bone)) return bone;
  if (/^breast\./.test(bone)) return 'spine02';
  if (/^neck0[1-3]$/.test(bone)) return 'neck';
  if (/^clavicle\./.test(bone)) return `clavicle.${side}`;
  if (/^shoulder01\./.test(bone)) return `shoulder.${side}`;
  if (/^(upperarm|lowerarm|upperleg|lowerleg)0[12]\./.test(bone)) return bone;
  if (/^(wrist|metacarpal\d|finger\d-\d)\./.test(bone)) return `hand.${side}`;
  if (/^(foot|toe\d-\d)\./.test(bone)) return `foot.${side}`;
  // The head, the jaw and the face's bones move with the head.
  return 'head';
}
for (const bone of Object.keys(rig.bones)) groupOfBone(bone);

/* ---- Each group's frame at rest: x along it, z toward the front (or up, for the feet), y = z × x ---- */
for (const g of GROUPS) {
  const x = unit(sub(g.end, g.origin)), reference = Math.abs(dot(x, FORWARD)) > 0.8 ? UP : FORWARD;
  const z = unit(sub(reference, mul(x, dot(reference, x))));
  g.rest = [x, cross(z, x), z];
  g.lengthMm = len(sub(g.end, g.origin));
}

/* ---- Each group's frame in the zero pose. The trunk and the head stand as the mesh does. Each leg stands straight, the
 * thigh and shank straight down from the hip (the mesh's lean a few degrees out and forward), the foot flat as the mesh has
 * it. Each arm hangs straight down, the elbow straight, the forearm turned so the thumb is forward and the palm faces the
 * thigh, the wrist straight: each bone of a limb is swung down from the way its parent left it, so a joint unbends about its
 * own hinge. */
const turnOf = {};
for (const g of GROUPS) g.zero = g.rest;
for (const s of SIDES) {
  let carried = IDENTITY;
  for (const g of ['upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02'].map(n => GROUPS[groupIndex(`${n}.${s}`)])) {
    carried = compose(swing(apply(carried, g.rest[0]), DOWN), carried);
    g.zero = compose(carried, g.rest);
  }
}
for (const s of SIDES) {
  const chain = ['upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'hand'].map(n => GROUPS[groupIndex(`${n}.${s}`)]);
  let carried = IDENTITY;
  for (const g of chain) {
    const along = apply(carried, g.rest[0]);
    carried = compose(swing(along, DOWN), carried);
    turnOf[g.name] = carried;
  }
  // The elbow's hinge, from how the mesh's elbow is bent: forward bending turns the forearm about -y when the arm hangs.
  const upper = unit(sub(headOf(`lowerarm01.${s}`), headOf(`upperarm01.${s}`))), fore = unit(sub(headOf(`wrist.${s}`), headOf(`lowerarm01.${s}`)));
  const hinge = apply(turnOf[`upperarm01.${s}`], unit(cross(upper, fore)));
  const humeral = Math.atan2(hinge[1], hinge[0]) - Math.atan2(-1, 0);
  // The thumb's side of the hand, from the little finger's knuckle to the index finger's, after the elbow is unbent.
  const handTurn = compose(about(UP, -humeral), turnOf[`hand.${s}`]);
  const radial = apply(handTurn, sub(headOf(`finger2-1.${s}`), headOf(`finger5-1.${s}`)));
  const thumb = Math.atan2(radial[1], radial[0]);
  // The upper arm takes the whole hinge correction; the forearm's turn is shared along it as the radius turns about the
  // ulna, a third at the elbow end, two thirds at the wrist end and all of it at the hand.
  const share = { upperarm01: 0, upperarm02: 0, lowerarm01: 1 / 3, lowerarm02: 2 / 3, hand: 1 };
  for (const g of chain) {
    const part = g.name.split('.')[0];
    g.zero = compose(compose(about(UP, -thumb * share[part]), compose(about(UP, -humeral), turnOf[g.name])), g.rest);
  }
  console.log(`${s} arm: hinge turned ${(humeral * 180 / Math.PI).toFixed(1)}°, thumb turned ${(-thumb * 180 / Math.PI).toFixed(1)}° to face forward`);
}

/* ---- Weights: MakeHuman's per bone, gathered per group, the four largest kept ---- */
const weightsOf = Array.from({ length: vertexCount }, () => new Map());
for (const [bone, list] of Object.entries(weightFile)) {
  const group = groupIndex(groupOfBone(bone));
  for (const [index, weight] of list) if (index < vertexCount) weightsOf[index].set(group, (weightsOf[index].get(group) ?? 0) + weight);
}
const skinWeights = weightsOf.map((w, i) => {
  const entries = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const total = entries.reduce((s, [, x]) => s + x, 0);
  if (!(total > 0)) throw new Error(`vertex ${i} has no weight`);
  return entries.map(([g, x]) => [g, x / total]);
});
const dominant = i => skinWeights[i][0][0];
/** The MakeHuman bone that moves a vertex most, before the bones are gathered into groups. */
const dominantBone = Array.from({ length: vertexCount }, () => [null, 0]);
for (const [bone, list] of Object.entries(weightFile)) for (const [index, weight] of list) if (index < vertexCount && weight > dominantBone[index][1]) dominantBone[index] = [bone, weight];
for (let i = 0; i < vertexCount; i++) dominantBone[i] = dominantBone[i][0];

/* ---- Measures of the mesh, for fitting it to a person ---- */
/** The rest point `p` in group g's own frame. */
const local = (g, p) => { const d = sub(p, g.origin); return g.rest.map(axis => dot(d, axis)); };
/** The perimeter of the convex hull of 2D points: what a tape measure round them reads. */
function hullPerimeter(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && turn(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (const q of [...p].reverse()) { while (upper.length >= 2 && turn(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  return hull.reduce((sum, q, k) => sum + len([...sub([...q, 0], [...hull[(k + 1) % hull.length], 0])]), 0);
}
/** The way round the skin of `names`' groups across the line from `from` to `to`, at `share` of the way. */
function girthAt(names, from, to, share) {
  const axis = unit(sub(to, from)), at = add(from, mul(sub(to, from), share));
  const reference = Math.abs(dot(axis, FORWARD)) > 0.8 ? UP : FORWARD;
  const v = unit(sub(reference, mul(axis, dot(reference, axis)))), u = cross(v, axis);
  const mine = new Set(names.map(groupIndex)), points = [];
  for (const [a, b, c] of triangles) for (const [p, q] of [[a, b], [b, c], [c, a]]) {
    if (!mine.has(dominant(p)) || !mine.has(dominant(q))) continue;
    const dp = dot(sub(V[p], at), axis), dq = dot(sub(V[q], at), axis);
    if (dp * dq >= 0) continue;
    const point = add(V[p], mul(sub(V[q], V[p]), dp / (dp - dq))), d = sub(point, at);
    points.push([dot(d, u), dot(d, v)]);
  }
  if (points.length < 8) throw new Error(`no section of ${names} at ${share}`);
  return hullPerimeter(points);
}
const measures = {};
for (const s of SIDES) {
  const shoulder = headOf(`upperarm01.${s}`), elbow = headOf(`lowerarm01.${s}`), wrist = headOf(`wrist.${s}`);
  const upper = [`upperarm01.${s}`, `upperarm02.${s}`], fore = [`lowerarm01.${s}`, `lowerarm02.${s}`];
  // The upper arm's way round half way down; the forearm's at its widest, which is a little below the elbow.
  const foreGirths = [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5].map(share => girthAt(fore, elbow, wrist, share));
  const hand = GROUPS[groupIndex(`hand.${s}`)];
  // The hand's length: from the wrist to the far end of the middle finger's skin; its breadth: across the knuckles.
  const handVertices = V.map((v, i) => [v, i]).filter(([, i]) => dominant(i) === groupIndex(`hand.${s}`)).map(([v]) => local(hand, v));
  const knuckleAt = local(hand, headOf(`finger3-1.${s}`))[0];
  // Across the knuckles is across the palm and the four fingers' bases, not the thumb, which the rest pose holds out.
  const palmBones = new RegExp(`^(metacarpal\\d|finger[2-5]-\\d)\\.${s}$`);
  const nearKnuckles = V.map((v, i) => [v, i]).filter(([, i]) => palmBones.test(dominantBone[i])).map(([v]) => local(hand, v)).filter(p => Math.abs(p[0] - knuckleAt) < 6);
  const across = unit(sub(local(hand, headOf(`finger2-1.${s}`)), local(hand, headOf(`finger5-1.${s}`))));
  const breadth = Math.max(...nearKnuckles.map(p => dot(p, across))) - Math.min(...nearKnuckles.map(p => dot(p, across)));
  measures[s] = {
    upperArmGirthMm: round(girthAt(upper, shoulder, elbow, 0.5), 1),
    forearmGirthMm: round(Math.max(...foreGirths), 1),
    wristGirthMm: round(girthAt(fore, elbow, wrist, 0.95), 1),
    handLengthMm: round(Math.max(...handVertices.map(p => p[0])), 1),
    handBreadthMm: round(breadth, 1),
  };
}
/** The lowest point of each sole and the top of the head, in their groups' frames: the body stands on the one and is as tall as the other. */
const extremeOf = (group, pick) => {
  const g = GROUPS[groupIndex(group)], own = V.map((v, i) => [v, i]).filter(([, i]) => dominant(i) === groupIndex(group)).map(([v]) => v);
  return local(g, own.reduce((best, v) => pick(v, best) ? v : best));
};
const soles = Object.fromEntries(SIDES.map(s => [s, extremeOf(`foot.${s}`, (v, best) => v[2] < best[2]).map(x => round(x, 2))]));
const crown = extremeOf('head', (v, best) => v[2] > best[2]).map(x => round(x, 2));

/* ---- Write ---- */
const out = { skin: join(root, 'public/body/skin.bin'), manifest: join(root, 'src/body/lifelikeBody.json') };
mkdirSync(dirname(out.skin), { recursive: true });
const pack = parts => {
  let at = 0;
  const layout = {}, chunks = [];
  for (const [name, array] of parts) {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength), pad = (4 - at % 4) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); at += pad; }
    layout[name] = { offset: at, length: array.length, type: array.constructor.name };
    chunks.push(bytes); at += bytes.length;
  }
  return { buffer: Buffer.concat(chunks), layout };
};
if (vertexCount > 65535) throw new Error('the skin has too many vertices for 16-bit indices');
const skin = pack([
  ['positions', new Float32Array(V.flatMap(v => v.map(x => round(x, 2))))],
  ['indices', new Uint16Array(triangles.flat())],
  ['groups', new Uint8Array(skinWeights.flatMap(w => [0, 1, 2, 3].map(k => w[k] ? w[k][0] : 255)))],
  ['weights', new Uint8Array(skinWeights.flatMap(w => {
    const q = [0, 1, 2, 3].map(k => w[k] ? Math.round(w[k][1] * 255) : 0);
    q[q.indexOf(Math.max(...q))] += 255 - q.reduce((a, b) => a + b, 0);
    return q;
  }))],
]);
writeFileSync(out.skin, skin.buffer);

const frame = R => R.map(axis => axis.map(x => round(x, 5)));
const manifest = {
  sources: {
    makeHuman: {
      project: 'makehumancommunity/makehuman', url: 'https://github.com/makehumancommunity/makehuman', commit: commitOf(MH), license: 'CC0-1.0',
      files: 'makehuman/data/3dobjs/base.obj (body group), makehuman/data/rigs/default.mhskel, makehuman/data/rigs/default_weights.mhw',
    },
  },
  restHeightMm: round(restHeight, 2),
  groups: GROUPS.map(g => ({
    name: g.name, parent: g.parent === null ? -1 : groupIndex(g.parent), origin: g.origin.map(x => round(x, 2)), lengthMm: round(g.lengthMm, 2),
    rest: frame(g.rest), zero: frame(g.zero),
  })),
  measures, soles, crown,
  skin: { vertexCount, indexCount: triangles.length * 3, layout: skin.layout },
};
writeFileSync(out.manifest, JSON.stringify(manifest, null, 1) + '\n');
console.log(`skin ${vertexCount} vertices ${triangles.length} triangles (${skin.buffer.length} bytes); ${GROUPS.length} groups; rest height ${restHeight.toFixed(1)} mm`);
console.log('measures', JSON.stringify(measures));
for (const name of ['upperarm01.R', 'lowerarm01.R', 'hand.R', 'upperleg01.R', 'lowerleg01.R', 'foot.R', 'neck', 'head']) {
  const g = GROUPS[groupIndex(name)];
  console.log(name, 'at', g.origin.map(x => x.toFixed(1)).join(' '), `height share ${(g.origin[2] / restHeight).toFixed(4)}`, 'length', g.lengthMm.toFixed(1));
}
