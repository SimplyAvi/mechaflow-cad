/* Builds the lifelike whole body's assets from the MakeHuman base mesh, its default skeleton and that skeleton's weights:
 *
 *   node scripts/body-assets/build.mjs --makehuman <makehuman checkout>
 *
 * The checkout only needs makehuman/data/3dobjs/base.obj, makehuman/data/rigs/default.mhskel and
 * makehuman/data/rigs/default_weights.mhw at the commit named in docs/dependency-license-verification.md. It writes
 * public/body/skin.bin and src/body/lifelike/body.json; docs/lifelike-body.md says how they are made and used.
 *
 * Everything is written in the body frame: millimetres, x the way the person faces, y to their left, z up, the floor at
 * z = 0 and the ankles at x = 0, standing in the pose the base mesh has (arms out and down, legs a little apart), at the
 * size the mesh has. The app fits it to a person and poses it at run time (src/body/lifelike/). */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, all) => value.startsWith('--') ? [...pairs, [value.slice(2), all[i + 1]]] : pairs, []));
if (!args.makehuman) throw new Error('usage: build.mjs --makehuman <makehuman checkout>');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MH = resolve(args.makehuman);
const commit = (() => {
  try { return execFileSync('git', ['-C', MH, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return args.commit ?? 'unknown'; }
})();

/* ---- small vector helpers ---- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(...a);
const unit = a => mul(a, 1 / len(a));
const r1 = x => Math.round(x * 10) / 10;
const r4 = x => Math.round(x * 1e4) / 1e4;

/* ---- the sources ---- */
const rig = JSON.parse(readFileSync(join(MH, 'makehuman/data/rigs/default.mhskel'), 'utf8'));
const weightFile = JSON.parse(readFileSync(join(MH, 'makehuman/data/rigs/default_weights.mhw'), 'utf8')).weights;
const objLines = readFileSync(join(MH, 'makehuman/data/3dobjs/base.obj'), 'utf8').split('\n');
// MakeHuman's units are decimetres, x to the person's left, y up and z the way they face. Its floor and ankles are
// found below; until then a point is only turned into the body frame's axes and millimetres.
const turned = v => [v[2] * 100, v[0] * 100, v[1] * 100];
const V = objLines.filter(l => l.startsWith('v ')).map(l => turned(l.split(' ').slice(1, 4).map(Number)));

// Only the body itself: the helper groups (eyes, teeth, hair and clothing proxies, joint markers) are left out.
const quads = [];
{
  let group = '';
  for (const line of objLines) {
    if (line.startsWith('g ')) group = line.slice(2).trim();
    else if (line.startsWith('f ') && group === 'body') quads.push(line.split(' ').slice(1).filter(Boolean).map(t => Number(t.split('/')[0]) - 1));
  }
}
const used = [...new Set(quads.flat())].sort((a, b) => a - b);
const at = new Map(used.map((v, k) => [v, k]));

/* ---- the groups the app poses ----
 * MakeHuman's 163 bones are folded into 21 groups, each moved as one by the app: a finger moves with its hand, an eye with
 * the head. Each group turns about its pivot, the head of its first bone, and its parent is the group it hangs from. */
const SIDES = ['L', 'R'];
const GROUP_BONES = {
  pelvis: ['root', 'pelvis.L', 'pelvis.R', 'spine05'],
  spine04: ['spine04'], spine03: ['spine03'], spine02: ['spine02'],
  chest: ['spine01', 'clavicle.L', 'clavicle.R', 'breast.L', 'breast.R'],
  neck: ['neck01', 'neck02', 'neck03'], head: ['head'],
  ...Object.fromEntries(SIDES.flatMap(s => [
    [`shoulder.${s}`, [`shoulder01.${s}`]], [`upperarm.${s}`, [`upperarm01.${s}`, `upperarm02.${s}`]],
    [`forearm.${s}`, [`lowerarm01.${s}`, `lowerarm02.${s}`]], [`hand.${s}`, [`wrist.${s}`]],
    [`thigh.${s}`, [`upperleg01.${s}`, `upperleg02.${s}`]], [`shank.${s}`, [`lowerleg01.${s}`, `lowerleg02.${s}`]], [`foot.${s}`, [`foot.${s}`]],
  ])),
};
const PARENT = {
  pelvis: null, spine04: 'pelvis', spine03: 'spine04', spine02: 'spine03', chest: 'spine02', neck: 'chest', head: 'neck',
  ...Object.fromEntries(SIDES.flatMap(s => [
    [`shoulder.${s}`, 'chest'], [`upperarm.${s}`, `shoulder.${s}`], [`forearm.${s}`, `upperarm.${s}`], [`hand.${s}`, `forearm.${s}`],
    [`thigh.${s}`, 'pelvis'], [`shank.${s}`, `thigh.${s}`], [`foot.${s}`, `shank.${s}`],
  ])),
};
const GROUPS = Object.keys(GROUP_BONES);
if (GROUPS.length !== 21) throw new Error(`expected 21 groups, found ${GROUPS.length}`);
const groupOfBone = {};
for (const [g, bones] of Object.entries(GROUP_BONES)) for (const b of bones) groupOfBone[b] = g;
// Every other bone moves with the nearest of its ancestors that a group names.
const groupOf = bone => {
  for (let b = bone; b; b = rig.bones[b]?.parent) if (groupOfBone[b]) return groupOfBone[b];
  throw new Error(`no group for bone ${bone}`);
};

const jointRaw = name => {
  const ids = rig.joints[name];
  return ids.reduce((sum, i) => add(sum, mul(V[i], 1 / ids.length)), [0, 0, 0]);
};
const headOf = bone => jointRaw(rig.bones[bone].head);
const tailOf = bone => jointRaw(rig.bones[bone].tail);

// The floor is the lowest point of the skin; the ankles' midpoint sets x = 0.
const floorZ = Math.min(...used.map(i => V[i][2]));
const ankleX = (headOf('foot.L')[0] + headOf('foot.R')[0]) / 2;
const place = p => [p[0] - ankleX, p[1], p[2] - floorZ];
const skin = used.map(i => place(V[i]));

const pivots = {};
for (const g of GROUPS) pivots[g] = place(g === 'pelvis' ? mul(add(headOf('upperleg01.L'), headOf('upperleg01.R')), 0.5) : headOf(GROUP_BONES[g][0]));
// Where each group ends: its first child's pivot along the chain, or its last bone's tail.
const tips = {};
const NEXT = { pelvis: 'spine04', spine04: 'spine03', spine03: 'spine02', chest: 'neck', neck: 'head', head: null };
for (const g of GROUPS) {
  const child = g in NEXT ? NEXT[g] : GROUPS.find(c => PARENT[c] === g);
  tips[g] = child ? pivots[child] : place(tailOf(GROUP_BONES[g].at(-1)));
}
tips.spine02 = pivots.chest;
tips.head = place(tailOf('head'));
tips.chest = pivots.neck;

/* ---- the skin's weights, folded into the groups: the four heaviest of each point, in 255ths ---- */
const perVertex = skin.map(() => new Map());
for (const [bone, list] of Object.entries(weightFile)) {
  const g = GROUPS.indexOf(groupOf(bone));
  for (const [v, w] of list) {
    const k = at.get(v);
    if (k === undefined) continue;
    perVertex[k].set(g, (perVertex[k].get(g) ?? 0) + w);
  }
}
const groupIds = new Uint8Array(skin.length * 4), weights = new Uint8Array(skin.length * 4);
perVertex.forEach((m, k) => {
  const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (!top.length) throw new Error(`vertex ${k} has no weight`);
  const total = top.reduce((s, [, w]) => s + w, 0);
  const shares = top.map(([, w]) => Math.floor(w / total * 255));
  // What rounding down leaves goes to the heaviest, so every point's weights add to exactly 255.
  shares[0] += 255 - shares.reduce((s, w) => s + w, 0);
  top.forEach(([g], j) => { groupIds[k * 4 + j] = g; weights[k * 4 + j] = shares[j]; });
});
const dominant = k => groupIds[k * 4];

/* ---- triangles, wound so their normals face out ---- */
const triangles = quads.flatMap(q => q.length === 4 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [q]).map(t => t.map(v => at.get(v)));
let volume = 0;
for (const [a, b, c] of triangles) volume += dot(skin[a], cross(skin[b], skin[c])) / 6;
if (volume < 0) for (const t of triangles) [t[1], t[2]] = [t[2], t[1]];
volume = Math.abs(volume);

const heightMm = Math.max(...skin.map(p => p[2]));
/** Whole-body density, kg/m³, to weigh the mesh by: lean tissue and bone are denser, the lungs much lighter. */
const DENSITY = 1050;
const massKg = volume * 1e-9 * DENSITY;

/* ---- cuts across the skin, for the fittings that go round it ----
 * A cut is every triangle edge that crosses a plane square to a segment's axis, kept to the triangles of that segment's
 * groups; a tape measure round it follows its convex hull, so that is its girth. */
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && turn(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && turn(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
function cut(origin, axis, groups) {
  const n = unit(axis);
  const u = unit(Math.abs(n[2]) > 0.9 ? cross(n, [0, 1, 0]) : cross(n, [0, 0, 1])), w = cross(n, u);
  const keep = new Set(groups.map(g => GROUPS.indexOf(g)));
  const points = [];
  for (const t of triangles) {
    if (!t.every(v => keep.has(dominant(v)))) continue;
    for (let e = 0; e < 3; e++) {
      const a = skin[t[e]], b = skin[t[(e + 1) % 3]];
      const da = dot(sub(a, origin), n), db = dot(sub(b, origin), n);
      if ((da < 0) === (db < 0)) continue;
      const p = add(a, mul(sub(b, a), da / (da - db)));
      points.push([dot(sub(p, origin), u), dot(sub(p, origin), w), p]);
    }
  }
  if (points.length < 6) throw new Error(`a cut found ${points.length} points`);
  const ring = hull(points.map(p => [p[0], p[1]]));
  const girth = ring.reduce((s, p, k) => s + Math.hypot(p[0] - ring[(k + 1) % ring.length][0], p[1] - ring[(k + 1) % ring.length][1]), 0);
  const world = points.map(p => p[2]);
  return { girth, world };
}
const side = 'L';
const hip = pivots[`thigh.${side}`], knee = pivots[`shank.${side}`], ankle = pivots[`foot.${side}`];
const thighAxis = sub(knee, hip), shankAxis = sub(ankle, knee);
const along = (from, axis, share) => add(from, mul(axis, share));
const levels = {
  // The chest band sits under the arms, a tenth of the height below the shoulders.
  chest: { at: [0, 0, pivots['upperarm.L'][2] - 0.1 * heightMm], axis: [0, 0, 1], groups: ['chest', 'spine02', 'spine03'] },
  // The hip belt sits on the hips, over the top of the pelvis, at the navel's height.
  belt: { at: [0, 0, 0.6 * heightMm], axis: [0, 0, 1], groups: ['pelvis', 'spine04', 'spine03'] },
  // The thigh cuff sits a quarter of the thigh above the knee; the shank cuff a fifth of the shank below it.
  thigh: { at: along(knee, thighAxis, -0.25), axis: thighAxis, groups: [`thigh.${side}`] },
  shank: { at: along(knee, shankAxis, 0.2), axis: shankAxis, groups: [`shank.${side}`] },
};
const sections = Object.fromEntries(Object.entries(levels).map(([name, level]) => {
  const { girth, world } = cut(level.at, level.axis, level.groups);
  const xs = world.map(p => p[0]), ys = world.map(p => p[1]);
  return [name, { atMm: level.at.map(r1), girthMm: r1(girth), depthMm: r1(Math.max(...xs) - Math.min(...xs)), widthMm: r1(Math.max(...ys) - Math.min(...ys)) }];
}));
// How far the skin reaches behind the hip joint and in front of the knee joint, seen from the side: the least lever a
// cable round the outside of the buttock, or over the knee, can have.
const behindHip = (() => {
  const near = skin.filter((p, k) => GROUPS[dominant(k)] === 'pelvis' && p[1] > 0 && Math.abs(p[2] - hip[2]) < 0.03 * heightMm);
  return hip[0] - Math.min(...near.map(p => p[0]));
})();
const frontOfKnee = (() => {
  const near = skin.filter((p, k) => [`thigh.${side}`, `shank.${side}`].includes(GROUPS[dominant(k)]) && Math.abs(p[2] - knee[2]) < 0.02 * heightMm);
  return Math.max(...near.map(p => p[0])) - knee[0];
})();
// How far the skin reaches out to the side of the hip and knee joints: where a side frame's hinge can sit.
const besideHip = Math.max(...skin.filter(p => Math.abs(p[2] - hip[2]) < 0.03 * heightMm && Math.abs(p[0] - hip[0]) < 0.06 * heightMm).map(p => p[1])) - hip[1];
const besideKnee = Math.max(...skin.filter(p => Math.abs(p[2] - knee[2]) < 0.02 * heightMm && Math.abs(p[0] - knee[0]) < 0.06 * heightMm && p[1] > 0).map(p => p[1])) - knee[1];
// How far below the hip joints the skin of the seat of the body reaches, standing: what the hips rest on when seated.
const belowHip = hip[2] - Math.min(...skin.filter((p, k) => GROUPS[dominant(k)] === 'pelvis' && Math.abs(p[1]) < Math.abs(hip[1]) && p[0] < hip[0]).map(p => p[2]));

/* ---- the arms, the crown and the soles, for a body fitted to a measured arm and stood on the floor ----
 * A tape measure round the upper arm half way down it, and round the forearm where it is biggest, which is a little
 * below the elbow; the hand's length from the wrist joint to the far end of the middle finger's skin, along the line to
 * that finger's last joint, and its breadth across the knuckles of the four fingers, the thumb left out as the mesh
 * holds it away from the palm. The knuckles of the index and little fingers say which way the thumb's side of the hand
 * faces. */
const boneOf = skin.map(() => [null, 0]);
for (const [bone, list] of Object.entries(weightFile)) for (const [v, w] of list) {
  const k = at.get(v);
  if (k !== undefined && w > boneOf[k][1]) boneOf[k] = [bone, w];
}
const arms = Object.fromEntries(SIDES.map(s => {
  const shoulder = pivots[`upperarm.${s}`], elbow = pivots[`forearm.${s}`], wrist = pivots[`hand.${s}`];
  const upper = sub(elbow, shoulder), fore = sub(wrist, elbow);
  const foreGirths = [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5].map(share => cut(along(elbow, fore, share), fore, [`forearm.${s}`]).girth);
  const tipJoint = place(tailOf(`finger3-3.${s}`)), toTip = unit(sub(tipJoint, wrist));
  const handLength = Math.max(...skin.filter((p, k) => GROUPS[dominant(k)] === `hand.${s}`).map(p => dot(sub(p, wrist), toTip)));
  const index = place(headOf(`finger2-1.${s}`)), little = place(headOf(`finger5-1.${s}`)), across = unit(sub(index, little));
  const knuckleAt = dot(sub(place(headOf(`finger3-1.${s}`)), wrist), toTip);
  const palm = new RegExp(`^(metacarpal\\d|finger[2-5]-\\d)\\.${s}$`);
  const nearKnuckles = skin.filter((p, k) => palm.test(boneOf[k][0]) && Math.abs(dot(sub(p, wrist), toTip) - knuckleAt) < 6).map(p => dot(p, across));
  return [s, {
    upperArmGirthMm: r1(cut(along(shoulder, upper, 0.5), upper, [`upperarm.${s}`]).girth), forearmGirthMm: r1(Math.max(...foreGirths)),
    handLengthMm: r1(handLength), handBreadthMm: r1(Math.max(...nearKnuckles) - Math.min(...nearKnuckles)),
    fingertip: along(wrist, toTip, handLength).map(r1), indexKnuckle: index.map(r1), littleKnuckle: little.map(r1),
  }];
}));
const extreme = (points, better) => points.reduce((best, p) => better(p, best) ? p : best).map(r1);
const crown = extreme(skin, (p, best) => p[2] > best[2]);
const soles = Object.fromEntries(SIDES.map(s => [s, extreme(skin.filter((p, k) => GROUPS[dominant(k)] === `foot.${s}`), (p, best) => p[2] < best[2])]));
// The chin is the lowest point of the skin's middle line that the head alone carries, so it moves with the head and not
// with the throat under it; the back of the head is the head's rearmost point.
const chin = extreme(skin.filter((p, k) => GROUPS[dominant(k)] === 'head' && weights[k * 4] === 255 && Math.abs(p[1]) < 0.05), (p, best) => p[2] < best[2]);
const occiput = extreme(skin.filter((p, k) => GROUPS[dominant(k)] === 'head'), (p, best) => p[0] < best[0]);

/* ---- each group's share of the mass, and where its centre of mass is ----
 * The skin is filled on a 10 mm grid (a point is inside when a line from it along x crosses the skin an odd number of
 * times) and each filled cell goes to the group whose middle line is nearest. At one density throughout, a group's
 * share of the cells is its share of the mass. */
const GRID = 10;
/** How far below the hip joints the fold under the buttock is, as a share of height: about 7 cm on an adult. With it the
 * thigh's share of the mass comes out at Winter's tenth, which a cut at the joint itself overstates by a third. */
const FOLD = 0.04;
const segments = (() => {
  const box = [0, 1, 2].map(a => [Math.min(...skin.map(p => p[a])), Math.max(...skin.map(p => p[a]))]);
  const cell = 20, buckets = new Map();
  triangles.forEach((t, k) => {
    const ys = t.map(v => skin[v][1]), zs = t.map(v => skin[v][2]);
    for (let by = Math.floor(Math.min(...ys) / cell); by <= Math.floor(Math.max(...ys) / cell); by++)
      for (let bz = Math.floor(Math.min(...zs) / cell); bz <= Math.floor(Math.max(...zs) / cell); bz++) {
        const key = by * 100000 + bz;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(k);
      }
  });
  const axes = GROUPS.map(g => [pivots[g], tips[g]]);
  const foldZ = pivots['thigh.L'][2] - FOLD * heightMm;
  const legs = new Set(GROUPS.filter(g => /^(thigh|shank|foot)/.test(g)).map(g => GROUPS.indexOf(g)));
  const nearest = p => {
    let best = 0, bestD = Infinity;
    axes.forEach(([a, b], g) => {
      // The thigh starts at the fold under the buttock, below the hip joint: what is above it is the pelvis's.
      if (legs.has(g) && p[2] > foldZ) return;
      const d = sub(b, a), t = Math.min(1, Math.max(0, dot(sub(p, a), d) / Math.max(1e-9, dot(d, d))));
      const e = len(sub(p, add(a, mul(d, t))));
      if (e < bestD) { bestD = e; best = g; }
    });
    return best;
  };
  const count = new Float64Array(GROUPS.length), moment = GROUPS.map(() => [0, 0, 0]), square = GROUPS.map(() => [0, 0, 0]);
  for (let y = box[1][0] + GRID / 2; y < box[1][1]; y += GRID) for (let z = box[2][0] + GRID / 2; z < box[2][1]; z += GRID) {
    const crossings = [];
    for (const k of buckets.get(Math.floor(y / cell) * 100000 + Math.floor(z / cell)) ?? []) {
      const [a, b, c] = triangles[k].map(v => skin[v]);
      // Where the line through (y, z) along x meets the triangle, by its barycentric weights in the y-z plane.
      const d = (b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((y - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (z - a[2])) / d;
      const v = ((b[1] - a[1]) * (z - a[2]) - (y - a[1]) * (b[2] - a[2])) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      crossings.push(a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]));
    }
    crossings.sort((p, q) => p - q);
    for (let x = box[0][0] + GRID / 2; x < box[0][1]; x += GRID) {
      if (crossings.filter(c => c < x).length % 2 === 0) continue;
      const g = nearest([x, y, z]);
      count[g]++;
      moment[g] = add(moment[g], [x, y, z]);
      square[g] = add(square[g], [x * x, y * y, z * z]);
    }
  }
  const total = count.reduce((s, c) => s + c, 0);
  // The radius of gyration about the centre of mass for turning about the y axis, the one a sit-to-stand turns about;
  // each filled cell adds its own turn, a side squared over six.
  return Object.fromEntries(GROUPS.map((g, k) => {
    const c = mul(moment[k], 1 / count[k]), q = mul(square[k], 1 / count[k]);
    return [g, { share: r4(count[k] / total), centre: c.map(r1), gyrationMm: r1(Math.sqrt(q[0] - c[0] ** 2 + q[2] - c[2] ** 2 + GRID ** 2 / 6)) }];
  }));
})();

/* ---- the file ---- */
const pack = parts => {
  let offset = 0;
  const layout = {}, chunks = [];
  for (const [name, array] of parts) {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const pad = (4 - offset % 4) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    layout[name] = { offset, length: array.length, type: array.constructor.name };
    chunks.push(bytes); offset += bytes.length;
  }
  return { buffer: Buffer.concat(chunks), layout };
};
const skinPack = pack([
  ['positions', new Float32Array(skin.flatMap(p => p.map(r1)))],
  ['groups', groupIds], ['weights', weights],
  ['indices', new Uint16Array(triangles.flat())],
]);
/* ---- the volume at any girth ----
 * The app widens the trunk and limbs by moving each point away from the middle lines of its groups (src/body/lifelike/
 * body.ts, fitBody), the head, hands and feet excepted. The points move in proportion to the girth, so the volume the skin
 * holds is a cubic in it; its four coefficients, worked out here from the stored points and weights, let the app find the
 * girth for a weight without the skin. */
const volumeCubic = (() => {
  const stored = skin.map(p => p.map(r1)), axes = Object.fromEntries(GROUPS.map(g => [g, [pivots[g].map(r1), tips[g].map(r1)]]));
  const widens = g => !/^(head|hand|foot)/.test(g);
  const offsets = stored.map((p, k) => {
    let o = [0, 0, 0];
    for (let j = 0; j < 4; j++) {
      const g = GROUPS[groupIds[k * 4 + j]], w = weights[k * 4 + j] / 255;
      if (!w || !widens(g)) continue;
      const [a, b] = axes[g], d = sub(b, a), t = Math.min(1, Math.max(0, dot(sub(p, a), d) / dot(d, d)));
      o = add(o, mul(sub(p, add(a, mul(d, t))), w));
    }
    return o;
  });
  const at = girth => triangles.reduce((v, [a, b, c]) => {
    const [pa, pb, pc] = [a, b, c].map(i => add(stored[i], mul(offsets[i], girth - 1)));
    return v + dot(pa, cross(pb, pc)) / 6;
  }, 0);
  // Through four girths: solve the cubic's coefficients from its values there.
  const gs = [0.7, 1, 1.3, 1.6], vs = gs.map(at);
  const m = gs.map((g, i) => [1, g, g * g, g * g * g, vs[i]]);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 5; k++) m[r][k] -= f * m[c][k]; }
  return m.map((row, i) => row[4] / row[i]);
})();

const out = { skin: join(root, 'public/body/skin.bin'), manifest: join(root, 'src/body/lifelike/body.json') };
for (const file of Object.values(out)) mkdirSync(dirname(file), { recursive: true });
writeFileSync(out.skin, skinPack.buffer);
const manifest = {
  source: { project: 'makehumancommunity/makehuman', url: 'https://github.com/makehumancommunity/makehuman', commit, license: 'CC0-1.0', files: 'makehuman/data/3dobjs/base.obj (body group), makehuman/data/rigs/default.mhskel, makehuman/data/rigs/default_weights.mhw' },
  heightMm: r1(heightMm), volumeL: r1(volume * 1e-6), densityKgM3: DENSITY, massKg: r1(massKg),
  volumeCubicMm3: volumeCubic.map(c => Number(c.toPrecision(10))),
  groups: GROUPS.map(name => ({ name, parent: PARENT[name], pivot: pivots[name].map(r1), tip: tips[name].map(r1), massShare: segments[name].share, centre: segments[name].centre, gyrationMm: segments[name].gyrationMm })),
  sections, behindHipMm: r1(behindHip), besideHipMm: r1(besideHip), frontOfKneeMm: r1(frontOfKnee), besideKneeMm: r1(besideKnee), belowHipMm: r1(belowHip),
  arms, crown, soles, chin, occiput,
  skin: { vertexCount: skin.length, indexCount: triangles.length * 3, layout: skinPack.layout },
};
// Number lists stay on one line, so the file reads as a table.
writeFileSync(out.manifest, JSON.stringify(manifest, null, 1).replace(/\[\s+(-?[\d.e+]+(?:,\s+-?[\d.e+]+)*)\s+\]/g, (_, list) => `[${list.split(/,\s+/).join(', ')}]`) + '\n');
console.log(`skin ${skin.length} vertices ${triangles.length} triangles (${skinPack.buffer.length} bytes)`);
console.log(`height ${heightMm.toFixed(0)} mm, volume ${(volume * 1e-6).toFixed(1)} L, mass ${massKg.toFixed(1)} kg`);
console.log('sections', JSON.stringify(sections));
console.log(`behind hip ${behindHip.toFixed(0)} mm, beside hip ${besideHip.toFixed(0)}, front of knee ${frontOfKnee.toFixed(0)} mm, beside knee ${besideKnee.toFixed(0)}, below hip ${belowHip.toFixed(0)} mm`);
console.log('arms', JSON.stringify(arms), 'crown', JSON.stringify(crown), 'soles', JSON.stringify(soles));
console.log('segments', JSON.stringify(segments));
console.log('pivots', JSON.stringify(Object.fromEntries(GROUPS.map(g => [g, pivots[g].map(Math.round)]))));
