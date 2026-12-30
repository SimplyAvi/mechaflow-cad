/* Sitting on something hard and flat. The posed skin (body.ts) follows the bones alone, so under a seated pelvis and
 * thighs it passes down through a seat's top. Here that flesh is pressed onto the seat as soft tissue is:
 *  - flat against the top where it lies on the seat;
 *  - round the seat's edge where it runs off it, coming back to its own shape a little way past the edge;
 *  - and out round where the seat presses, by as much as was pressed in. Soft tissue is close to incompressible, so the
 *    skin holds the same volume pressed as not.
 * Nothing of the pressed flesh is left in the seat, and a skin with nothing in the seat is left exactly as it was. The
 * seat is taken as solid under the whole of its top. Millimetres in the body's frame: x forward, y to the left, z up. See
 * docs/lifelike-body.md. */
import { GROUP_NAMES, type FittedBody, type GroupName } from './body';

/** A seat's top face: its height, and the two corners of its outline on the floor plan, [x, y]. */
export interface Seat { topMm: number; low: readonly [number, number]; high: readonly [number, number] }

/** What pressing the skin onto a seat did. */
export interface Pressed {
  /** How far the deepest of the flesh was in the seat before it was pressed; nothing when it was clear of the seat. */
  deepestMm: number;
  /** How far the flesh right beside the press was moved out to hold its volume. */
  spreadMm: number;
  /** The volume the seat pressed in, cubic millimetres. */
  pressedMm3: number;
}

/** The groups whose flesh a seat presses. */
const SEATED: readonly GroupName[] = ['pelvis', 'thigh.L', 'thigh.R'];
/** Flesh hanging off a seat's edge is carried up by the whole of the press beside it this far past the edge, and by less
 * of it over the next DRAPE_MM, where it is back to its own shape. The skin's triangles under a thigh are about 30 mm
 * across, and a triangle cannot bend at the seat's edge: carried level for one triangle, the skin leaves the edge without
 * lifting the flesh on the seat off it. */
const LEVEL_MM = 35, DRAPE_MM = 50;
/** A press counts in full for flesh hanging off the edge within LEVEL_MM of it along the edge, and for less of it over the
 * next ALONG_MM, so the flesh between two pressed places is carried as they are. */
const ALONG_MM = 60;
/** How far from where the seat presses the flesh still moves out. At half this the pressed volume asks the flesh beside a
 * thigh to move out 17 to 40 mm, a ridge round the seat; at this, 7 to 10 mm, spread over the buttock and thigh. */
const SPREAD_REACH_MM = 200;
/** The most the flesh is moved out. A press deep enough to ask for more is not a body sitting, and is left short. */
const SPREAD_MOST_MM = 40;
/** A place pressed less deep than this moves the flesh round it out by its share of this, so the flesh starts to spread
 * as the skin first touches the seat, not all at once. */
const FIRM_MM = 5;
/** Where an edge of the skin still cuts the seat's corner, both its ends are raised clear, the end over the seat by this
 * much less for the same part in clearing it. Raising only the hanging end would drop it at once when the other end
 * crosses the seat's edge; raising both alike would lift flesh off the seat it lies on by 5 to 8 mm seated. At this the
 * flesh on the seat is lifted under 2 mm, and the hanging end follows a point landing beside the edge at up to 6 mm in a
 * hundredth of a second. */
const OVER_SHARE = 0.05;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const single = new Float32Array(1), bits = new Uint32Array(single.buffer);
/** The least number the skin's 32-bit points can hold that is not under a value. */
function atOrAbove(value: number): number {
  single[0] = value;
  if (single[0] >= value) return single[0];
  if (single[0] > 0) bits[0] = bits[0]! + 1; else if (single[0] < 0) bits[0] = bits[0]! - 1; else bits[0] = 1;
  return single[0];
}

interface Flesh {
  /** The skin's points a seat can press: those the pelvis and the thighs carry at least half of. */
  points: Uint32Array;
  /** Each point's share of the spread: from nothing where half of it follows another group, to all of it. */
  share: Float32Array;
  /** The corners of every triangle with one of those points, three a triangle, and the ends of every edge of them. */
  corners: Uint32Array;
  edges: Uint32Array;
  /** Kept from one press to the next: the skin unpressed, the skin flat on the seat and hanging off it, the way the
   * unpressed skin faces at each point, and each point's way out with its share of the spread. */
  before: Float32Array;
  shaped: Float32Array;
  facing: Float32Array;
  out: Float32Array;
}

const fleshOf = new WeakMap<FittedBody, Flesh>();
function fleshFor(body: FittedBody): Flesh {
  const known = fleshOf.get(body);
  if (known) return known;
  const seated = new Set(SEATED.map(name => GROUP_NAMES.indexOf(name)));
  const share = new Float32Array(body.vertexCount), member = new Uint8Array(body.vertexCount), points: number[] = [];
  for (let i = 0; i < body.vertexCount; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) if (seated.has(body.group[i * 4 + k]!)) sum += body.weight[i * 4 + k]!;
    if (sum < 0.5) continue;
    member[i] = 1;
    share[i] = Math.min(1, 2 * sum - 1);
    points.push(i);
  }
  const corners: number[] = [], edges: number[] = [], seen = new Set<number>();
  for (let t = 0; t < body.indices.length; t += 3) {
    const a = body.indices[t]!, b = body.indices[t + 1]!, c = body.indices[t + 2]!;
    if (!member[a] && !member[b] && !member[c]) continue;
    corners.push(a, b, c);
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
      const key = Math.min(from, to) * body.vertexCount + Math.max(from, to);
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(from, to);
    }
  }
  const size = body.vertexCount * 3;
  const made: Flesh = {
    points: Uint32Array.from(points), share, corners: Uint32Array.from(corners), edges: Uint32Array.from(edges),
    before: new Float32Array(size), shaped: new Float32Array(size), facing: new Float32Array(size), out: new Float32Array(size),
  };
  fleshOf.set(body, made);
  return made;
}

/** How far under a seat's top the lowest of the skin's points over it is: nothing for a skin clear of the seat. */
export function sunkInto(positions: Float32Array, seat: Seat): number {
  let deepest = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!;
    if (x > seat.low[0] && x < seat.high[0] && y > seat.low[1] && y < seat.high[1]) deepest = Math.max(deepest, seat.topMm - positions[i + 2]!);
  }
  return deepest;
}

/** Presses the posed skin, three numbers a point, onto a seat, in place. */
export function pressOntoSeat(body: FittedBody, positions: Float32Array, seat: Seat): Pressed {
  const { points, share, corners, edges, before, shaped, facing, out } = fleshFor(body);
  // The seat a hair larger, at numbers the skin's points can hold: a point put on its top or its outline is then read
  // back on it, never a rounding inside it.
  const top = atOrAbove(seat.topMm), x0 = -atOrAbove(-seat.low[0]), y0 = -atOrAbove(-seat.low[1]), x1 = atOrAbove(seat.high[0]), y1 = atOrAbove(seat.high[1]);
  const overAt = (x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1;
  const over = (i: number) => overAt(positions[i * 3]!, positions[i * 3 + 1]!);
  /** Every edge that passes under the seat's top on its way off the seat: its end over the seat, its end off it, how far
   * along it leaves the seat's outline, and how far under the top it is there. */
  const cutting = (each: (a: number, c: number, t: number, depth: number) => void) => {
    for (let e = 0; e < edges.length; e += 2) {
      let a = edges[e]!, c = edges[e + 1]!;
      const overA = over(a);
      if (overA === over(c)) continue;
      if (!overA) [a, c] = [c, a];
      const az = positions[a * 3 + 2]!, cz = positions[c * 3 + 2]!;
      if (cz >= top) continue;
      const ax = positions[a * 3]!, ay = positions[a * 3 + 1]!, cx = positions[c * 3]!, cy = positions[c * 3 + 1]!;
      let t = 1;
      if (cx >= x1) t = Math.min(t, (x1 - ax) / (cx - ax)); else if (cx <= x0) t = Math.min(t, (x0 - ax) / (cx - ax));
      if (cy >= y1) t = Math.min(t, (y1 - ay) / (cy - ay)); else if (cy <= y0) t = Math.min(t, (y0 - ay) / (cy - ay));
      const depth = top - (az + t * (cz - az));
      if (depth > 0) each(a, c, t, depth);
    }
  };

  // Where the seat presses: under each point in it, and where an edge cuts its corner. [x, y, how deep].
  const pressed: number[] = [], places: number[] = [];
  let deepest = 0;
  for (const i of points) {
    const depth = top - positions[i * 3 + 2]!;
    if (depth <= 0 || !over(i)) continue;
    pressed.push(i);
    places.push(positions[i * 3]!, positions[i * 3 + 1]!, depth);
    deepest = Math.max(deepest, depth);
  }
  cutting((a, c, t, depth) => {
    places.push(positions[a * 3]! + t * (positions[c * 3]! - positions[a * 3]!), positions[a * 3 + 1]! + t * (positions[c * 3 + 1]! - positions[a * 3 + 1]!), depth);
    deepest = Math.max(deepest, depth);
  });
  if (deepest === 0) return { deepestMm: 0, spreadMm: 0, pressedMm3: 0 };
  before.set(positions);

  // Flat on the top.
  for (const i of pressed) positions[i * 3 + 2] = top;

  // Hanging off an edge: carried up by as much as the flesh is pressed at the edge beside it, and less the further past it.
  for (const i of points) {
    const z = positions[i * 3 + 2]!;
    if (z >= top) continue;
    const x = positions[i * 3]!, y = positions[i * 3 + 1]!, fx = Math.min(x1, Math.max(x0, x)), fy = Math.min(y1, Math.max(y0, y));
    const past = Math.hypot(x - fx, y - fy);
    if (past >= LEVEL_MM + DRAPE_MM) continue;
    let beside = 0;
    for (let k = 0; k < places.length; k += 3) {
      const along = Math.hypot(places[k]! - fx, places[k + 1]! - fy);
      if (along < LEVEL_MM + ALONG_MM) beside = Math.max(beside, places[k + 2]! * (1 - smooth((along - LEVEL_MM) / ALONG_MM)));
    }
    positions[i * 3 + 2] = z + Math.min(top - z, beside * (1 - smooth((past - LEVEL_MM) / DRAPE_MM)));
  }
  shaped.set(positions);

  // Each point's way out: the way the unpressed skin faces there, but never up, by its nearness to where the seat presses.
  facing.fill(0);
  for (let t = 0; t < corners.length; t += 3) {
    const a = corners[t]! * 3, b = corners[t + 1]! * 3, c = corners[t + 2]! * 3;
    const ux = before[b]! - before[a]!, uy = before[b + 1]! - before[a + 1]!, uz = before[b + 2]! - before[a + 2]!;
    const vx = before[c]! - before[a]!, vy = before[c + 1]! - before[a + 1]!, vz = before[c + 2]! - before[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { facing[i] = facing[i]! + nx; facing[i + 1] = facing[i + 1]! + ny; facing[i + 2] = facing[i + 2]! + nz; }
  }
  const moving: number[] = [];
  for (const i of points) {
    const x = shaped[i * 3]!, y = shaped[i * 3 + 1]!, z = shaped[i * 3 + 2]!;
    let near = 0;
    for (let k = 0; k < places.length; k += 3) {
      const d = Math.hypot(places[k]! - x, places[k + 1]! - y, top - z);
      if (d < SPREAD_REACH_MM) near = Math.max(near, Math.min(1, places[k + 2]! / FIRM_MM) * (1 - smooth(d / SPREAD_REACH_MM)));
    }
    const length = Math.hypot(facing[i * 3]!, facing[i * 3 + 1]!, facing[i * 3 + 2]!), w = length ? share[i]! * near / length : 0;
    out[i * 3] = facing[i * 3]! * w; out[i * 3 + 1] = facing[i * 3 + 1]! * w; out[i * 3 + 2] = Math.min(0, facing[i * 3 + 2]!) * w;
    if (w) moving.push(i);
  }

  /** The skin with the flesh moved out by `spread`, into `positions`. Nothing goes into the seat: a point over it stays on
   * or above its top, one hanging off it stays off it, and no edge between the two is left cutting the seat's corner. */
  const raised = new Map<number, number>();
  const raise = (i: number, by: number) => { if (by > (raised.get(i) ?? 0)) raised.set(i, by); };
  const place = (spread: number) => {
    positions.set(shaped);
    for (const i of moving) {
      const fromX = shaped[i * 3]!, fromY = shaped[i * 3 + 1]!;
      let x = fromX + spread * out[i * 3]!, y = fromY + spread * out[i * 3 + 1]!, z = shaped[i * 3 + 2]! + spread * out[i * 3 + 2]!;
      if (z < top && overAt(x, y)) {
        if (overAt(fromX, fromY)) z = top;
        else {
          if (fromX >= x1) x = x1; else if (fromX <= x0) x = x0;
          if (fromY >= y1) y = y1; else if (fromY <= y0) y = y0;
        }
      }
      positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z;
    }
    // The least raising of an edge's two ends that clears the corner, weighted by OVER_SHARE: the end nearer the seat's
    // edge moves least, so neither jumps as a point crosses the edge. A point takes the most any of its edges asks.
    raised.clear();
    cutting((a, c, t, depth) => {
      const by = depth / (OVER_SHARE * (1 - t) * (1 - t) + t * t);
      raise(a, OVER_SHARE * (1 - t) * by);
      raise(c, t * by);
    });
    for (const [i, by] of raised) positions[i * 3 + 2] = positions[i * 3 + 2]! + by;
  };
  /** The volume the triangles of the seated flesh close with the origin: the whole skin's, but for a constant. */
  const volume = (p: Float32Array): number => {
    let sum = 0;
    for (let t = 0; t < corners.length; t += 3) {
      const a = corners[t]! * 3, b = corners[t + 1]! * 3, c = corners[t + 2]! * 3;
      sum += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6;
    }
    return sum;
  };
  const unpressed = volume(before);
  /** How much less the skin holds than it did unpressed, with the flesh moved out by `spread`: the last asked is the one
   * left in `positions`. */
  const short = (spread: number) => { place(spread); return unpressed - volume(positions); };

  // The spread at which the skin holds what it held unpressed, between none and the most, by false position.
  const pressedMm3 = short(0);
  let spread = 0;
  if (pressedMm3 > 0 && moving.length) {
    let low = 0, shortLow = pressedMm3, high = SPREAD_MOST_MM, shortHigh = short(high);
    spread = high;
    for (let step = 0; shortHigh < 0 && step < 16; step++) {
      spread = low + (high - low) * shortLow / (shortLow - shortHigh);
      const left = short(spread);
      if (Math.abs(left) < 1e-4 * pressedMm3) break;
      if (left > 0) { low = spread; shortLow = left; } else { high = spread; shortHigh = left; }
    }
  }
  return { deepestMm: deepest, spreadMm: spread, pressedMm3 };
}
