/* Builds the lifelike hand's assets from two upstream projects, both checked out beside each other:
 *
 *   node scripts/hand-assets/build.mjs --myo <myo_sim checkout> --makehuman <makehuman checkout>
 *
 * It writes public/hand/skin.bin, public/hand/bones.bin and src/measure/hand/myoHand.json. Sources, versions and
 * licenses are in docs/dependency-license-verification.md; what is built and how it is fitted is in docs/lifelike-hand.md.
 *
 * Everything is written in the "C frame": a right hand in the app's arm coordinates (x from the wrist crease toward the
 * elbow, y toward the little finger, z from the palm to the back of the hand), millimetres, joints straight, at the
 * size the sources have. The app fits it to a measured hand at run time (src/measure/hand/lifelike.ts). */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]]] : pairs, []));
if (!args.myo || !args.makehuman) throw new Error('usage: build.mjs --myo <myo_sim> --makehuman <makehuman>');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MYO = resolve(args.myo), MH = resolve(args.makehuman);
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();

/* ---- small vector helpers ---- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(...a);
const unit = a => mul(a, 1 / len(a));
const lerp = (a, b, t) => add(mul(a, 1 - t), mul(b, t));

/** A frame: an origin and three axes; `to` takes a point into it, `from` takes a point out of it. */
const frame = (origin, x, y, z) => ({
  origin, x, y, z,
  to: p => { const d = sub(p, origin); return [dot(d, x), dot(d, y), dot(d, z)]; },
  from: q => add(origin, add(add(mul(x, q[0]), mul(y, q[1])), mul(z, q[2]))),
  dir: q => add(add(mul(x, q[0]), mul(y, q[1])), mul(z, q[2])),
});
/** A bone's frame as the app keeps it: origin at its joint, x back along the bone, z toward the back of the hand. */
function boneFrame(origin, towardTip, back) {
  const x = unit(mul(towardTip, -1));
  const z = unit(sub(back, mul(x, dot(back, x))));
  return frame(origin, x, cross(z, x), z);
}

/* ---- the groups the app poses: the forearm, the hand, each finger's three bones, the thumb's ---- */
const FINGER_NAMES = ['index', 'middle', 'ring', 'little'];
const GROUPS = ['forearm', 'hand', ...FINGER_NAMES.flatMap(f => [0, 1, 2].map(i => `${f}${i}`)), 'thumb0', 'thumb1', 'thumb2'];
const groupOf = name => GROUPS.indexOf(name);

/* ---- MyoHand ---- */
const chain = readFileSync(join(MYO, 'myo_sim/models/arm/assets/myoarm_r_chain.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const assetsXml = readFileSync(join(MYO, 'myo_sim/models/arm/assets/myoarm_r_assets.xml'), 'utf8');
const meshFile = Object.fromEntries([...assetsXml.matchAll(/<mesh name="([^"]+)" file="([^"]+)"/g)].map(m => [m[1], m[2]]));
const attr = (text, name) => { const m = text.match(new RegExp(`\\b${name}="([^"]*)"`)); return m ? m[1] : null; };
const nums = text => text.trim().split(/\s+/).map(Number);

const bodies = [];
{
  const stack = [];
  for (const m of chain.matchAll(/<(\/?)(body|joint|geom)\b([^>]*?)(\/?)>/g)) {
    const [, close, tag, rest, selfClose] = m;
    if (tag === 'body') {
      if (close) { stack.pop(); continue; }
      const parent = stack.at(-1), pos = nums(attr(rest, 'pos') ?? '0 0 0');
      if (attr(rest, 'quat') || attr(rest, 'euler')) throw new Error(`body ${attr(rest, 'name')} is rotated; the neutral pose is not a sum of offsets`);
      const body = { name: attr(rest, 'name'), parent, pos, world: parent ? add(parent.world, pos) : pos, joints: [], meshes: [] };
      bodies.push(body);
      if (!selfClose) stack.push(body);
    } else if (stack.length && !close) {
      const body = stack.at(-1);
      if (tag === 'joint') body.joints.push({ name: attr(rest, 'name'), axis: nums(attr(rest, 'axis')), range: nums(attr(rest, 'range')) });
      if (tag === 'geom' && attr(rest, 'mesh') && attr(rest, 'type') === 'mesh') {
        if (attr(rest, 'pos') || attr(rest, 'quat') || attr(rest, 'euler')) throw new Error(`mesh geom ${attr(rest, 'name')} is placed`);
        body.meshes.push(attr(rest, 'mesh'));
      }
    }
  }
}
const body = name => { const b = bodies.find(item => item.name === name); if (!b) throw new Error(`no body ${name}`); return b; };
const FINGER_NUMBER = { index: 2, middle: 3, ring: 4, little: 5 };
const myoBody = {
  radius: 'radius_r', ulna: 'ulna_r', lunate: 'lunate_r', scaphoid: 'scaphoid_r', pisiform: 'pisiform_r', triquetrum: 'triquetrum_r',
  capitate: 'capitate_r', trapezium: 'trapezium_r', trapezoid: 'trapezoid_r', hamate: 'hamate_r',
  '1mc': 'firstmc_r', thumbprox: 'proximal_thumb_r', thumbdist: 'distal_thumb_r',
};
const MC = { index: 'secondmc_r', middle: 'thirdmc_r', ring: 'fourthmc_r', little: 'fifthmc_r' };
const phalanx = (finger, i) => body(i === 0 ? `${FINGER_NUMBER[finger]}proxph_r` : `${i === 1 ? 'midph' : 'distph'}${FINGER_NUMBER[finger]}_r`);

const lunate = body('lunate_r').world;
const mcpOf = finger => phalanx(finger, 0).world;
// The hand's own axes: toward the fingers, toward the thumb, and so the back of the hand (d × t for a right hand).
const d0 = unit(sub(mcpOf('middle'), lunate));
let t0 = sub(mcpOf('index'), mcpOf('little'));
t0 = unit(sub(t0, mul(d0, dot(t0, d0))));
const dorsal0 = unit(cross(d0, t0));
const C = frame(lunate, mul(d0, -1), cross(dorsal0, mul(d0, -1)), dorsal0);
const toC = p => mul(C.to(p), 1000);
/** A direction (axis or offset), no origin. */
const dirC = v => [dot(v, C.x), dot(v, C.y), dot(v, C.z)];

/** The mesh's vertices in metres in its body's frame, repeated corners merged. */
function readStl(file) {
  const buffer = readFileSync(join(MYO, 'myo_sim/models', file));
  const count = buffer.readUInt32LE(80), keys = new Map(), vertices = [], indices = [];
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 3; k++) {
      const at = 84 + t * 50 + 12 + k * 12, v = [buffer.readFloatLE(at), buffer.readFloatLE(at + 4), buffer.readFloatLE(at + 8)];
      const key = v.map(x => Math.round(x * 1e6)).join(',');
      if (!keys.has(key)) { keys.set(key, vertices.length); vertices.push(v); }
      indices.push(keys.get(key));
    }
  }
  return { vertices, indices };
}

/** The 29 bones: where each is, which group moves it, and its mesh in the C frame. */
const boneSpecs = [
  ['radius', 'forearm'], ['ulna', 'forearm'],
  ...['lunate', 'scaphoid', 'pisiform', 'triquetrum', 'capitate', 'trapezium', 'trapezoid', 'hamate'].map(n => [n, 'hand']),
  ...FINGER_NAMES.map(f => [`${FINGER_NUMBER[f]}mc`, 'hand']),
  ['1mc', 'thumb0'], ['thumbprox', 'thumb1'], ['thumbdist', 'thumb2'],
  ...FINGER_NAMES.flatMap(f => [0, 1, 2].map(i => [`${FINGER_NUMBER[f]}${['proxph', 'midph', 'distph'][i]}`, `${f}${i}`])),
];
const FINGER_OF_NUMBER = Object.fromEntries(Object.entries(FINGER_NUMBER).map(([f, n]) => [n, f]));
const ownerOf = name => {
  if (myoBody[name]) return body(myoBody[name]);
  const n = Number(name[0]), kind = name.slice(1);
  if (kind === 'mc') return body(MC[FINGER_OF_NUMBER[n]]);
  return body(kind === 'proxph' ? `${n}proxph_r` : `${kind}${n}_r`);
};
const bones = boneSpecs.map(([name, group]) => {
  const owner = ownerOf(name);
  if (owner.meshes.length !== 1) throw new Error(`bone ${name} has ${owner.meshes.length} meshes`);
  const stl = readStl(meshFile[owner.meshes[0]]);
  return { name, group, owner, vertices: stl.vertices.map(v => toC(add(owner.world, v))), indices: stl.indices };
});
if (bones.length !== 29) throw new Error(`expected 29 bones, found ${bones.length}`);

/** Where the bone's far end is: its farthest vertex from the joint along the way it points. */
const farthest = (verts, origin, dir) => Math.max(...verts.map(v => dot(sub(v, origin), dir)));

// Joint origins in C (mm). The hand's back direction is +z; each finger's bones point along the finger.
const J = {};
J.crease = [0, 0, 0];
for (const f of FINGER_NAMES) for (const i of [0, 1, 2]) J[`${f}${i}`] = toC(phalanx(f, i).world);
J.thumb0 = toC(body('firstmc_r').world);
J.thumb1 = toC(body('proximal_thumb_r').world);
J.thumb2 = toC(body('distal_thumb_r').world);
const boneByName = name => bones.find(b => b.name === name);
const tipOf = (group, from) => {
  const own = bones.filter(b => b.group === group);
  const dir = unit(sub(from, J[group]));
  return add(J[group], mul(dir, Math.max(...own.map(b => farthest(b.vertices, J[group], dir)))));
};
const nextJoint = {};
for (const f of FINGER_NAMES) { nextJoint[`${f}0`] = J[`${f}1`]; nextJoint[`${f}1`] = J[`${f}2`]; }
nextJoint.thumb0 = J.thumb1; nextJoint.thumb1 = J.thumb2;
for (const f of FINGER_NAMES) nextJoint[`${f}2`] = tipOf(`${f}2`, add(J[`${f}2`], sub(J[`${f}2`], J[`${f}1`])));
nextJoint.thumb2 = tipOf('thumb2', add(J.thumb2, sub(J.thumb2, J.thumb1)));
const DIGIT_BACK = [0, 0, 1];
// The forearm runs from the crease to the radius's head, which MyoHand sets almost straight along the hand's own line.
const forearmAxisC = unit(toC(body('radius_r').world));
const frameC = { forearm: boneFrame([0, 0, 0], mul(forearmAxisC, -1), DIGIT_BACK), hand: frame([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]) };
for (const g of GROUPS.slice(2)) frameC[g] = boneFrame(J[g], sub(nextJoint[g], J[g]), DIGIT_BACK);

/* ---- the joints, in the C frame, with the way each one bends ---- */
const palmward = [0, 0, -1];
const joints = [];
const handBodies = new Set(['radius_r', 'lunate_r', 'firstmc_r', 'proximal_thumb_r', 'distal_thumb_r',
  ...Object.values(FINGER_NUMBER).flatMap(n => [`${n}proxph_r`, `midph${n}_r`, `distph${n}_r`])]);
for (const b of bodies) for (const joint of b.joints) {
  if (!handBodies.has(b.name)) continue;
  const axis = unit(dirC(joint.axis)), at = toC(b.world);
  // Which way a positive turn takes the part beyond it: palmward is bending, whatever the axis's sign.
  const sense = dot(cross(axis, sub(farBeyond(b), at)), palmward);
  joints.push({ name: joint.name, body: b.name, at: at.map(round1), axis: axis.map(round4), rangeRad: joint.range, positiveBends: sense > 0 });
}
/** A point beyond a body, for working out which way its joint turns it: the next joint down its line, or its mesh's far end. */
function farBeyond(b) {
  const group = Object.keys(frameC).find(g => bones.some(x => x.owner === b && x.group === g));
  if (group && nextJoint[group]) return nextJoint[group];
  const own = bones.find(x => x.owner === b);
  return own ? own.vertices.reduce((best, v) => v[0] < best[0] ? v : best) : [-80, 0, 0];
}
function round1(x) { return Math.round(x * 10) / 10; }
function round4(x) { return Math.round(x * 1e4) / 1e4; }
if (joints.length !== 23) throw new Error(`expected 23 joints, found ${joints.length}: ${joints.map(j => j.name).join(' ')}`);

/* ---- MakeHuman ---- */
const rig = JSON.parse(readFileSync(join(MH, 'makehuman/data/rigs/default.mhskel'), 'utf8'));
const weightFile = JSON.parse(readFileSync(join(MH, 'makehuman/data/rigs/default_weights.mhw'), 'utf8')).weights;
const objLines = readFileSync(join(MH, 'makehuman/data/3dobjs/base.obj'), 'utf8').split('\n');
const V = objLines.filter(l => l.startsWith('v ')).map(l => l.split(' ').slice(1).map(Number).map(x => x * 100));
const mhJoint = name => {
  const ids = rig.joints[name];
  return ids.reduce((sum, i) => add(sum, mul(V[i], 1 / ids.length)), [0, 0, 0]);
};
const mhBone = name => ({ head: mhJoint(rig.bones[name].head), tail: mhJoint(rig.bones[name].tail) });
const MH_GROUP = {};
for (const n of ['lowerarm01.R', 'lowerarm02.R']) MH_GROUP[n] = 'forearm';
for (const n of ['wrist.R', 'metacarpal1.R', 'metacarpal2.R', 'metacarpal3.R', 'metacarpal4.R']) MH_GROUP[n] = 'hand';
FINGER_NAMES.forEach((f, k) => [0, 1, 2].forEach(i => { MH_GROUP[`finger${k + 2}-${i + 1}.R`] = `${f}${i}`; }));
[0, 1, 2].forEach(i => { MH_GROUP[`finger1-${i + 1}.R`] = `thumb${i}`; });

// MakeHuman's hand axes, the same way as MyoHand's.
const wristHead = mhBone('wrist.R').head;
const mhMiddleKnuckle = mhBone('finger3-1.R').head;
const md = unit(sub(mhMiddleKnuckle, wristHead));
let mt = sub(mhBone('finger2-1.R').head, mhBone('finger5-1.R').head);
mt = unit(sub(mt, mul(md, dot(mt, md))));
const mhBack = unit(cross(md, mt));
const frameMH = { hand: frame(wristHead, mul(md, -1), cross(mhBack, mul(md, -1)), mhBack) };
// MakeHuman's forearm is bent at the wrist against its hand; it is straightened onto MyoHand's.
frameMH.forearm = boneFrame(wristHead, mul(unit(sub(mhBone('lowerarm01.R').head, wristHead)), -1), mhBack);
const mhDigit = (group) => {
  const [f, i] = [group.slice(0, -1), Number(group.at(-1))];
  const number = f === 'thumb' ? 1 : FINGER_NUMBER[f];
  const b = mhBone(`finger${number}-${i + 1}.R`);
  return { head: b.head, tail: b.tail };
};
for (const g of GROUPS.slice(2)) { const { head, tail } = mhDigit(g); frameMH[g] = boneFrame(head, sub(tail, head), mhBack); }

// Scales: the whole hand by its palm, each bone along itself by its own length, across by the whole hand's.
const SKIN_TIP_MM = 3;
const handScale = len(sub(J.middle0, J.crease)) / len(sub(mhMiddleKnuckle, wristHead));
const along = {};
for (const g of GROUPS.slice(2)) {
  const mh = mhDigit(g), lengthMH = len(sub(mh.tail, mh.head)), lengthC = len(sub(nextJoint[g], J[g])) + (g.endsWith('2') ? SKIN_TIP_MM : 0);
  along[g] = lengthC / lengthMH;
}
/** MakeHuman's point v, registered onto MyoHand's bones as bone g sees it. */
function register(g, v) {
  if (g === 'forearm' || g === 'hand') return frameC[g].from(mul(frameMH[g].to(v), handScale));
  const [sx] = [along[g]], local = frameMH[g].to(v);
  return frameC[g].from([local[0] * sx, local[1] * handScale, local[2] * handScale]);
}

// The skin: the right forearm and hand's vertices, cut across the forearm.
const weightsOf = Array.from({ length: V.length }, () => ({}));
for (const [bone, list] of Object.entries(weightFile)) {
  const group = MH_GROUP[bone];
  for (const [index, weight] of list) if (group) weightsOf[index][group] = (weightsOf[index][group] ?? 0) + weight;
  if (!group) for (const [index, weight] of list) weightsOf[index].other = (weightsOf[index].other ?? 0) + weight;
}
const forearmAxis = unit(sub(mhBone('lowerarm01.R').head, wristHead));
const forearmLength = len(sub(mhBone('lowerarm01.R').head, wristHead));
const CUT = 0.75 * forearmLength;
const along_ = v => dot(sub(v, wristHead), forearmAxis);
const bodyStart = objLines.findIndex(l => l === 'g body'), bodyEnd = objLines.findIndex((l, i) => i > bodyStart && l.startsWith('g '));
const faces = [];
for (const l of objLines.slice(bodyStart, bodyEnd)) if (l.startsWith('f ')) {
  const ids = l.split(' ').slice(1).map(p => Number(p.split('/')[0]) - 1);
  for (let k = 1; k + 1 < ids.length; k++) faces.push([ids[0], ids[k], ids[k + 1]]);
}
const selected = new Set();
for (let i = 0; i < V.length; i++) {
  const w = weightsOf[i], mapped = Object.entries(w).filter(([k]) => k !== 'other').reduce((s, [, x]) => s + x, 0);
  if (mapped >= 0.5 && (w.other ?? 0) < 0.5 && along_(V[i]) <= CUT && V[i][0] < 0) selected.add(i);
}
const keptFaces = faces.filter(f => f.every(i => selected.has(i)));
const used = [...new Set(keptFaces.flat())].sort((a, b) => a - b);
const remap = new Map(used.map((id, k) => [id, k]));
let triangles = keptFaces.map(f => f.map(i => remap.get(i)));
let skinMH = used.map(i => V[i]);
let skinWeights = used.map(i => {
  const entries = Object.entries(weightsOf[i]).filter(([k]) => k !== 'other').sort((a, b) => b[1] - a[1]).slice(0, 4);
  const total = entries.reduce((s, [, x]) => s + x, 0);
  return entries.map(([k, x]) => [groupOf(k), x / total]);
});
// The cut: its ring of vertices is pressed flat on the plane and closed with a fan, so the forearm ends in a clean disc.
{
  const count = new Map();
  const edge = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (const [a, b, c] of triangles) for (const [p, q] of [[a, b], [b, c], [c, a]]) count.set(edge(p, q), (count.get(edge(p, q)) ?? 0) + 1);
  const ring = new Set();
  for (const [key, n] of count) if (n === 1) key.split(',').forEach(x => ring.add(Number(x)));
  const loop = [...ring].filter(i => along_(skinMH[i]) > CUT - 0.12 * forearmLength);
  const others = [...ring].filter(i => !loop.includes(i));
  if (others.length) throw new Error(`the skin has ${others.length} open edges that are not the cut`);
  for (const i of loop) skinMH[i] = add(skinMH[i], mul(forearmAxis, CUT - along_(skinMH[i])));
  const middle = loop.reduce((s, i) => add(s, mul(skinMH[i], 1 / loop.length)), [0, 0, 0]);
  const centerIndex = skinMH.length;
  skinMH.push(middle);
  skinWeights.push([[groupOf('forearm'), 1]]);
  // The boundary edges, in the direction their triangles use, close with a fan the other way round.
  const directed = [];
  for (const [a, b, c] of triangles) for (const [p, q] of [[a, b], [b, c], [c, a]]) if (count.get(edge(p, q)) === 1 && loop.includes(p) && loop.includes(q)) directed.push([p, q]);
  for (const [p, q] of directed) triangles.push([q, p, centerIndex]);
}

// MakeHuman's vertex, registered: a blend of how each of its bones would place it.
const skinC = skinMH.map((v, i) => skinWeights[i].reduce((sum, [g, w]) => add(sum, mul(register(GROUPS[g], v), w)), [0, 0, 0]));

/* ---- Measures of the registered skin, per bone and along the arm ---- */
const dominant = i => skinWeights[i].reduce((best, entry) => entry[1] > best[1] ? entry : best)[0];
const percentile = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };
const extents = {};
for (const g of GROUPS.slice(2)) {
  const frameG = frameC[g], length = len(sub(nextJoint[g], J[g])) + (g.endsWith('2') ? SKIN_TIP_MM : 0);
  const mine = skinC.map((v, i) => [frameG.to(v), i]).filter(([local, i]) => (skinWeights[i].find(([k]) => k === groupOf(g))?.[1] ?? 0) >= 0.4 && -local[0] > 0.25 * length && -local[0] < 0.75 * length);
  if (mine.length < 6) throw new Error(`group ${g} has ${mine.length} skin vertices in its middle`);
  const ys = mine.map(([l]) => l[1]), zs = mine.map(([l]) => l[2]);
  extents[g] = { lengthMm: round1(length), widthMm: round1(percentile(ys, 0.97) - percentile(ys, 0.03)), depthMm: round1(percentile(zs, 0.97) - percentile(zs, 0.03)) };
}
/** Sections of the forearm and palm: for each 4 mm along x, where the skin's middle is and how wide and deep it is. */
const STEP = 4;
function sections(xFrom, xTo) {
  const rows = [];
  const arm = new Set([groupOf('forearm'), groupOf('hand')]);
  const edges = [];
  for (const [a, b, c] of triangles) for (const [p, q] of [[a, b], [b, c], [c, a]]) if (arm.has(dominant(p)) && arm.has(dominant(q))) edges.push([skinC[p], skinC[q]]);
  for (let x = xFrom; x <= xTo + 1e-9; x += STEP) {
    // Where the skin's surface crosses the plane at x.
    const ys = [], zs = [];
    for (const [p, q] of edges) if ((p[0] - x) * (q[0] - x) < 0) {
      const t = (x - p[0]) / (q[0] - p[0]);
      ys.push(p[1] + (q[1] - p[1]) * t); zs.push(p[2] + (q[2] - p[2]) * t);
    }
    if (ys.length < 6) { rows.push(null); continue; }
    const y0 = Math.min(...ys), y1 = Math.max(...ys), z0 = Math.min(...zs), z1 = Math.max(...zs);
    rows.push({ x, yc: (y0 + y1) / 2, zc: (z0 + z1) / 2, hw: (y1 - y0) / 2, hd: (z1 - z0) / 2 });
  }
  // The skin has a ring of vertices only every 20 mm or so; between them a section is the blend of the two beside it.
  const known = rows.map((r, k) => r ? k : -1).filter(k => k >= 0);
  return rows.map((r, k) => {
    if (r) return r;
    const before = known.filter(i => i < k).at(-1), after = known.find(i => i > k);
    if (before === undefined || after === undefined) return { ...rows[before ?? after], x: xFrom + k * STEP };
    const t = (k - before) / (after - before), mix = key => rows[before][key] + (rows[after][key] - rows[before][key]) * t;
    return { x: xFrom + k * STEP, yc: mix('yc'), zc: mix('zc'), hw: mix('hw'), hd: mix('hd') };
  });
}
const palmEnd = J.middle0[0];
const cutX = Math.max(...skinC.map(v => v[0]));
const smooth = rows => rows.map((r, k) => {
  const around = rows.slice(Math.max(0, k - 2), k + 3);
  const mean = key => around.reduce((s, x) => s + x[key], 0) / around.length;
  return { x: r.x, yc: round1(mean('yc')), zc: round1(mean('zc')), hw: round1(mean('hw')), hd: round1(mean('hd')) };
});
// Only the hand's own triangles are sliced, and past the knuckle line the skin belongs to the fingers, so the slices
// thin out there while the metacarpal heads still reach on to the knuckles: hold the knuckle line's section for them.
const palmRows = smooth(sections(Math.floor(palmEnd / STEP) * STEP - 8, 0));
{
  const hold = palmRows.find(r => r.x >= -60 - 1e-6);
  for (const row of palmRows) if (row.x < -60) Object.assign(row, { yc: hold.yc, zc: hold.zc, hw: hold.hw, hd: hold.hd });
}
const forearmRows = smooth(sections(0, Math.floor(cutX / STEP) * STEP));

/* ---- Marks drawn on the skin: nails, and creases at the joints ---- */
const nail = new Uint8Array(skinC.length), crease = new Uint8Array(skinC.length);
skinC.forEach((v, i) => {
  const g = GROUPS[dominant(i)];
  if (!/^(index|middle|ring|little|thumb)\d$/.test(g)) return;
  const local = frameC[g].to(v), e = extents[g], at = -local[0];
  if (g.endsWith('2') && at > 0.38 * e.lengthMm && at < 0.97 * e.lengthMm && local[2] > 0.18 * e.depthMm && Math.abs(local[1]) < 0.36 * e.widthMm) {
    nail[i] = Math.round(255 * Math.min(1, (local[2] - 0.18 * e.depthMm) / (0.2 * e.depthMm)) * Math.min(1, (0.36 * e.widthMm - Math.abs(local[1])) / (0.1 * e.widthMm)) * Math.min(1, (at - 0.38 * e.lengthMm) / 3));
  }
  // The palm side folds at each joint; the back of the finger wrinkles over the middle joint.
  const nearJoint = Math.max(0, 1 - Math.abs(at) / 3.5);
  if (local[2] < -0.1 * e.depthMm && !g.endsWith('3')) crease[i] = Math.max(crease[i], Math.round(255 * nearJoint));
  if (local[2] > 0.1 * e.depthMm && g.endsWith('1')) crease[i] = Math.max(crease[i], Math.round(150 * nearJoint));
});

/* ---- Write ---- */
const out = {
  skin: join(root, 'public/hand/skin.bin'), bones: join(root, 'public/hand/bones.bin'), manifest: join(root, 'src/measure/hand/myoHand.json'),
};
mkdirSync(dirname(out.skin), { recursive: true });
const skinParts = [
  ['positions', new Float32Array(skinC.flatMap(v => v.map(round1)))],
  ['indices', new Uint16Array(triangles.flat())],
  ['groups', new Uint8Array(skinWeights.flatMap(w => [0, 1, 2, 3].map(k => w[k] ? w[k][0] : 255)))],
  ['weights', new Uint8Array(skinWeights.flatMap(w => {
    const q = [0, 1, 2, 3].map(k => w[k] ? Math.round(w[k][1] * 255) : 0);
    q[q.indexOf(Math.max(...q))] += 255 - q.reduce((a, b) => a + b, 0);
    return q;
  }))],
  ['nail', nail], ['crease', crease],
];
const pack = parts => {
  let at = 0;
  const layout = {}, chunks = [];
  for (const [name, array] of parts) {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const pad = (4 - at % 4) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); at += pad; }
    layout[name] = { offset: at, length: array.length, type: array.constructor.name };
    chunks.push(bytes); at += bytes.length;
  }
  return { buffer: Buffer.concat(chunks), layout };
};
const skinPack = pack(skinParts);
writeFileSync(out.skin, skinPack.buffer);
// The forearm's bones run on past where the skin is cut; what is beyond the cut is left out.
for (const b of bones) if (b.group === 'forearm') {
  b.indices = b.indices.reduce((kept, _, k, all) => k % 3 === 0 && all.slice(k, k + 3).every(i => b.vertices[i][0] <= cutX) ? [...kept, ...all.slice(k, k + 3)] : kept, []);
}
// Vertices no triangle uses are dropped.
for (const b of bones) {
  const used = [...new Set(b.indices)].sort((p, q) => p - q), at = new Map(used.map((v, k) => [v, k]));
  b.vertices = used.map(v => b.vertices[v]);
  b.indices = b.indices.map(v => at.get(v));
}
const boneParts = bones.flatMap((b, k) => [
  [`positions${k}`, new Float32Array(b.vertices.flatMap(v => v.map(x => Math.round(x * 100) / 100)))],
  [`indices${k}`, new Uint16Array(b.indices)],
]);
const bonePack = pack(boneParts);
writeFileSync(out.bones, bonePack.buffer);

const sources = {
  myoHand: { project: 'MyoHub/myo_sim', url: 'https://github.com/MyoHub/myo_sim', commit: git(MYO, 'rev-parse', 'HEAD'), license: 'Apache-2.0', files: 'myo_sim/models/arm/assets/myoarm_r_chain.xml, myo_sim/models/meshes/*.stl' },
  makeHuman: { project: 'makehumancommunity/makehuman', url: 'https://github.com/makehumancommunity/makehuman', commit: git(MH, 'rev-parse', 'HEAD'), license: 'CC0-1.0', files: 'makehuman/data/3dobjs/base.obj, makehuman/data/rigs/default.mhskel, makehuman/data/rigs/default_weights.mhw' },
};
const manifest = {
  sources, groups: GROUPS,
  joints,
  frames: Object.fromEntries(Object.entries(frameC).map(([g, f]) => [g, { origin: f.origin.map(round1), x: f.x.map(round4), y: f.y.map(round4), z: f.z.map(round4) }])),
  extents, palm: palmRows, forearm: forearmRows,
  crease: J.crease, knuckles: Object.fromEntries(FINGER_NAMES.map(f => [f, J[`${f}0`].map(round1)])),
  skin: { vertexCount: skinC.length, indexCount: triangles.length * 3, layout: skinPack.layout },
  bones: bones.map((b, k) => ({ name: b.name, group: groupOf(b.group), vertexCount: b.vertices.length, indexCount: b.indices.length, positions: bonePack.layout[`positions${k}`], indices: bonePack.layout[`indices${k}`] })),
};
writeFileSync(out.manifest, JSON.stringify(manifest, null, 1) + '\n');
console.log(`skin ${skinC.length} vertices ${triangles.length} triangles (${skinPack.buffer.length} bytes); bones ${bones.length} (${bonePack.buffer.length} bytes); joints ${joints.length}`);
console.log('extents', JSON.stringify(extents));
console.log('handScale', handScale.toFixed(3), 'along', JSON.stringify(Object.fromEntries(Object.entries(along).map(([k, v]) => [k, +v.toFixed(2)]))));
console.log('palm rows', palmRows.length, 'forearm rows', forearmRows.length, 'forearm cut x', cutX.toFixed(0));
console.log('thumb side y of index knuckle', J.index0[1].toFixed(1), 'little', J.little0[1].toFixed(1), 'dorsal check, mcp3 flexion axis bends palmward:', joints.find(j => j.name === 'mcp3_flexion_r')?.positiveBends);
