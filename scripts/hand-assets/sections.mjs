/* Cuts the lifelike skin into cross-sections, for the hand assist's fit (src/measure/hand/fit.ts):
 *
 *   node scripts/hand-assets/sections.mjs
 *
 * It reads public/hand/skin.bin and src/measure/hand/myoHand.json and writes src/measure/hand/skinSections.json.
 * Each finger and thumb bone gets a section at STATIONS places along it, as the skin's distance from the bone's own axis
 * in ANGLES directions, in the bone's frame at the size the sources have (the app scales it to the measured finger). The palm
 * gets one a row, as the distance from the section's middle in the section's own width and depth. Nothing here is
 * measured from a person; it is the base mesh's shape, read the same way every time, so the table is reproducible. */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(join(root, 'src/measure/hand/myoHand.json'), 'utf8'));
const file = readFileSync(join(root, 'public/hand/skin.bin'));
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const { layout, vertexCount, indexCount } = manifest.skin;
const typed = l => new ({ Float32Array, Uint16Array, Uint8Array }[l.type])(buffer, l.offset, l.length);
const positions = typed(layout.positions), indices = typed(layout.indices), groups = typed(layout.groups), weights = typed(layout.weights);

const STATIONS = 21, ANGLES = 24, PALM_ANGLES = 36;
const round = v => Number(v.toFixed(2));

/** The group that moves a vertex most. */
const dominant = i => { let best = 0; for (let k = 1; k < 4; k++) if (weights[i * 4 + k] > weights[i * 4 + best]) best = k; return groups[i * 4 + best]; };
const main = Array.from({ length: vertexCount }, (_, i) => dominant(i));

/** Where a plane x = at (in a frame given by `to`) cuts the triangles with a vertex in one of `groupsOf` and that lie within `near` of the section's middle: segments in (y, z). */
function cut(groupsOf, to, at, near) {
  const segments = [];
  for (let t = 0; t < indexCount; t += 3) {
    const corner = [0, 1, 2].map(k => indices[t + k]);
    if (!corner.some(v => groupsOf.includes(main[v]))) continue;
    const p = corner.map(v => to([positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]]));
    const hits = [];
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const da = p[a][0] - at, db = p[b][0] - at;
      if ((da < 0) === (db < 0) || da === db) continue;
      const s = da / (da - db);
      hits.push([p[a][1] + (p[b][1] - p[a][1]) * s, p[a][2] + (p[b][2] - p[a][2]) * s]);
    }
    if (hits.length === 2 && hits.every(h => near(h))) segments.push(hits);
  }
  return segments;
}

/** The farthest the section's outline is from `middle` in each of `count` evenly spaced directions. */
function profile(segments, middle, count, scaleOf = [1, 1]) {
  const out = [];
  for (let k = 0; k < count; k++) {
    const angle = 2 * Math.PI * k / count, dy = Math.cos(angle), dz = Math.sin(angle);
    let far = 0;
    for (const [a, b] of segments) {
      const [ay, az] = [(a[0] - middle[0]) / scaleOf[0], (a[1] - middle[1]) / scaleOf[1]], [by, bz] = [(b[0] - middle[0]) / scaleOf[0], (b[1] - middle[1]) / scaleOf[1]];
      // The ray from the middle along (dy, dz) meets the segment a-b where cross products match.
      const ey = by - ay, ez = bz - az, den = dy * ez - dz * ey;
      if (Math.abs(den) < 1e-9) continue;
      const along = (ay * ez - az * ey) / den, across = (ay * dz - az * dy) / den;
      if (along > 0 && across >= -1e-9 && across <= 1 + 1e-9) far = Math.max(far, along);
    }
    out.push(far);
  }
  // A run of directions no outline segment crosses is filled between the nearest directions either side that one does, so the table has no holes.
  const filled = out.flatMap((v, k) => v > 0 ? [k] : []);
  if (filled.length === 0) return out;
  return out.map((v, k) => {
    if (v > 0) return v;
    let before = 1, after = 1;
    while (!(out[(k - before + count) % count] > 0)) before++;
    while (!(out[(k + after) % count] > 0)) after++;
    return (out[(k - before + count) % count] * after + out[(k + after) % count] * before) / (before + after);
  });
}

const fingers = {};
manifest.groups.forEach((name, g) => {
  if (g < 2) return;
  const f = manifest.frames[name], extent = manifest.extents[name];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const to = p => { const d = [p[0] - f.origin[0], p[1] - f.origin[1], p[2] - f.origin[2]]; return [dot(d, f.x), dot(d, f.y), dot(d, f.z)]; };
  const rows = [], reach = 0.75 * Math.max(extent.widthMm, extent.depthMm);
  for (let s = 0; s < STATIONS; s++) {
    // From 5% to 95% of the bone: its ends are the joint's, where the next bone's skin takes over.
    const at = -extent.lengthMm * (0.05 + 0.9 * s / (STATIONS - 1));
    // The most the skin stands out anywhere within half a station either side, so a bulge between two stations is not lost.
    const half = 0.5 * 0.9 * extent.lengthMm / (STATIONS - 1);
    const planes = [at - half, at, at + half].map(plane => profile(cut([g], to, plane, h => Math.hypot(h[0], h[1]) <= reach), [0, 0], ANGLES));
    rows.push(planes[0].map((_, k) => round(Math.max(...planes.map(plane => plane[k])))));
  }
  fingers[name] = rows;
});

// The palm: a row every 4 mm from the wrist crease to the knuckles, as the skin's distance from the row's middle in units of its own half width and half depth.
const palm = manifest.palm.filter(row => row.x <= 0).map(row => {
  const segments = cut([0, 1], p => p, row.x, h => Math.hypot((h[0] - row.yc) / row.hw, (h[1] - row.zc) / row.hd) <= 1.8);
  return { x: row.x, r: profile(segments, [row.yc, row.zc], PALM_ANGLES, [row.hw, row.hd]).map(v => Number(v.toFixed(3))) };
});

writeFileSync(join(root, 'src/measure/hand/skinSections.json'), JSON.stringify({ stations: STATIONS, angles: ANGLES, palmAngles: PALM_ANGLES, fingers, palm }) + '\n');
console.log(`wrote ${Object.keys(fingers).length} bones and ${palm.length} palm rows`);
