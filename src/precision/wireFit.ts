/* Whether the cables of an assembly meet its solids. Each run is a round bundle, as thick as its wires
 * make it (`bundleDiameterMm`), along the route; the geometry kernel compares it with the exact solid
 * of every component, as the fit check does for parts (`fit.ts`). Where it meets material the run
 * is blocked; where it goes through a hole wide enough for it, it says which one.
 *
 * Each place a run meets a part is a `WireCrossing`, kept in the shape a hole or groove will need to
 * be made there: which part, where the middle of the wire enters and leaves it, which face on each
 * side, and the nearest hole already there. Nothing here is saved: a result is of the assembly as it
 * stood, and says so when it no longer is. */

import { BufferGeometry, Triangle, Vector3 } from 'three';
import type { AssemblyComponent, AssemblyEvaluation, AssemblyOptions } from '../kernel/types';
import { resolvePart, type AssemblyDocument } from './documents';
import { fitComponents, fitFingerprint, placedHoles, type FitKernel, type PlacedHole } from './fit';
import { poseMatrix } from './mates';
import { createGeometry, type Vec3 } from './model';
import { solidFeature, type Rebuilt } from './partSolid';
import { routeLines } from './routing';
import { solidTopology } from './topology';
import { cableRuns, connectorAt, type CableRun } from './wiring';

/** Where the wire meets a part's surface, in the part's own coordinates. */
export interface WireFace {
  /** The face as the part's topology names it, the key a hole or groove is placed on. */
  faceKey: string;
  label: string;
  pointMm: Vec3;
  /** Pointing out of the material. */
  normal: Vec3;
}

/** A round hole of a part, as a wire sees it. */
export interface WireOpening {
  diameterMm: number;
  lengthMm: number;
  /** A point on its axis, midway along it, and the axis, in the world. */
  centreMm: Vec3;
  axis: Vec3;
  /** How far the middle of the wire is from the axis where it meets the hole. */
  offsetMm: number;
  /** Whether the whole bundle goes through it. */
  fits: boolean;
}

interface CrossingBase {
  /** Stable for the same run, part and place, so a row keeps its place and its mark. */
  id: string;
  runKey: string;
  instanceId: string;
  partName: string;
  /** The run's segment, counted from its first point. */
  segment: number;
}
/** A run that goes through material the part has no opening for. */
export interface BlockedCrossing extends CrossingBase {
  kind: 'blocked';
  /** Where the middle of the wire goes into the part and comes out, in the world, and the way it runs. */
  entryMm: Vec3;
  exitMm: Vec3;
  direction: Vec3;
  /** How much material it goes through, along the wire. */
  wallMm: number;
  volumeMm3: number;
  /** The faces it meets on the way in and out, where the part could be given a way through. */
  entryFace: WireFace | null;
  exitFace: WireFace | null;
  /** The hole of the part nearest the way in, however small, and so whether an opening is there already. */
  nearestOpening: WireOpening | null;
  /** The material the bundle takes up, in the world, for showing it. */
  region: { positions: Float32Array; indices: Uint32Array; bounds: [Vec3, Vec3] };
}
/** A run that goes through a hole of the part, with room to spare. */
export interface OpeningCrossing extends CrossingBase {
  kind: 'opening';
  opening: WireOpening;
  /** Room between the bundle and the hole's wall, all round at the tightest. */
  clearanceMm: number;
  /** Where the middle of the wire meets the hole, in the world. */
  atMm: Vec3;
}
export type WireCrossing = BlockedCrossing | OpeningCrossing;

export interface WireRunFit {
  key: string;
  /** The components at each end of the run. */
  names: [string, string];
  instanceIds: [string, string];
  bundleMm: number;
  crossings: WireCrossing[];
}

export interface WireFitResult {
  /** What the assembly and its wiring were when this was worked out. */
  fingerprint: string;
  runs: WireRunFit[];
  /** Components the kernel could not build, so no cable was compared with them. */
  unbuilt: { instanceId: string; name: string; message: string }[];
  /** Places the kernel could not compare a run with a component. */
  unjudged: { runKey: string; partName: string; message: string }[];
  /** Runs with no route yet, because a connector has no position on its part: there is nothing to compare. */
  unrouted: string[];
  /** Components whose holes were not looked at, because the solid was still being built: a hole they give a wire cannot be named yet. */
  holesSkipped: string[];
}

/** What decides the answer: the assembly as the fit check reads it, and the wiring laid over it. */
export function wireFingerprint(assembly: AssemblyDocument): string {
  return JSON.stringify([
    fitFingerprint(assembly),
    assembly.nets.map(net => [net.id, net.gaugeAwg, net.pins, net.currentA ?? null, net.insulationC ?? null]),
    assembly.routes.map(route => [route.ends, route.via, route.lengthMm, route.minBendRadiusMm]),
  ]);
}

/** Whether a wire has been judged against the parts, and whether that still holds. */
export type WireStanding = 'pass' | 'fail' | 'not-checked' | 'out-of-date';
export function wireStanding(assembly: AssemblyDocument, run: WireFitResult | undefined): WireStanding {
  if (!run) return 'not-checked';
  if (run.fingerprint !== wireFingerprint(assembly)) return 'out-of-date';
  if (run.runs.some(item => item.crossings.some(crossing => crossing.kind === 'blocked'))) return 'fail';
  return run.unbuilt.length || run.unjudged.length || run.unrouted.length || run.holesSkipped.length ? 'not-checked' : 'pass';
}

/** Room all round the bundle in a hole is no use if the wire barely fits: the opening must take it with this much to spare. */
export const OPENING_CLEARANCE_MM = 0.2;
/** A hole this far from where a wire goes in, across it, is the one that was meant for it. */
const NEAR_OPENING_MM = 12;
/** A wire along a hole's axis within this angle goes through it, not across it. */
const THROUGH_COS = Math.cos(60 * Math.PI / 180);
const SURFACE_MM = 0.3;

const v = (value: Vec3) => new Vector3(value[0], value[1], value[2]);
const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;
const tidyVec = (value: Vector3): Vec3 => [tidy(value.x), tidy(value.y), tidy(value.z)];

/** The face of a part nearest a point that lies on it, among those turned the way the wire runs. */
function faceNear(feature: NonNullable<ReturnType<typeof solidFeature>>, pointMm: Vec3, runs: Vec3, side: 'entry' | 'exit'): WireFace | null {
  const geometry: BufferGeometry = createGeometry(feature);
  try {
    const position = geometry.getAttribute('position'), index = geometry.getIndex();
    const count = (index ? index.count : position.count) / 3;
    const corner = (triangle: number, at: number) => new Vector3().fromBufferAttribute(position, index ? index.getX(triangle * 3 + at) : triangle * 3 + at);
    const point = v(pointMm), way = v(runs).normalize();
    let best: { triangle: number; distance: number; normal: Vector3 } | null = null;
    for (let triangle = 0; triangle < count; triangle++) {
      const shape = new Triangle(corner(triangle, 0), corner(triangle, 1), corner(triangle, 2));
      const normal = shape.getNormal(new Vector3());
      // The wire goes in against the outward normal, and comes out along it.
      const turned = side === 'entry' ? normal.dot(way) < 0 : normal.dot(way) > 0;
      if (!turned) continue;
      const distance = shape.closestPointToPoint(point, new Vector3()).distanceTo(point);
      if (!best || distance < best.distance) best = { triangle, distance, normal };
    }
    if (!best || best.distance > SURFACE_MM) return null;
    const topology = solidTopology(feature);
    const faceKey = topology.faceAt(pointMm, tidyVec(best.normal), best.triangle);
    const label = topology.faces.find(face => face.key === faceKey)?.label;
    return { faceKey, label: label ?? faceKey, pointMm: tidyVec(point), normal: tidyVec(best.normal) };
  } finally {
    geometry.dispose();
  }
}

/** How a hole stands to a wire that goes through it, or across the way into it. */
function openingFor(hole: PlacedHole, bundleMm: number, from: Vector3, to: Vector3): WireOpening | null {
  const { target } = hole;
  const axis = v(target.axis).normalize(), centre = v(target.center);
  const along = to.clone().sub(from), travel = along.dot(axis);
  if (Math.abs(travel) < 1e-9) return null;
  // Where the segment's line meets the plane across the middle of the hole.
  const t = centre.clone().sub(from).dot(axis) / travel;
  const at = from.clone().addScaledVector(along, t);
  const across = at.clone().sub(centre);
  const offsetMm = across.addScaledVector(axis, -across.dot(axis)).length();
  return { diameterMm: tidy(target.radiusMm * 2), lengthMm: tidy(target.lengthMm), centreMm: tidyVec(centre), axis: tidyVec(axis), offsetMm: tidy(offsetMm), fits: target.radiusMm * 2 >= bundleMm + OPENING_CLEARANCE_MM };
}

/** The kernel's answer, and the holes, as one result of the assembly as it stands. */
export function wireFitResult(assembly: AssemblyDocument, runs: CableRun[], lines: ReturnType<typeof routeLines>, answer: AssemblyEvaluation, rebuilt: Rebuilt): WireFitResult {
  const instances = new Map(assembly.instances.map(instance => [instance.id, instance]));
  const nameOf = (id: string) => instances.get(id)?.name ?? id;
  const { holes, skipped } = placedHoles(assembly, rebuilt);
  const hits = answer.wireHits ?? [];
  const hitBy = (run: string, component: string, segment: number) => hits.some(hit => hit.run === run && hit.component === component && hit.segment === segment);

  const featureOf = (instanceId: string) => {
    const instance = instances.get(instanceId);
    return instance ? solidFeature(resolvePart(assembly, instance.reference), rebuilt) : null;
  };
  const faceOn = (instanceId: string, world: Vec3, way: Vec3, side: 'entry' | 'exit'): WireFace | null => {
    const feature = featureOf(instanceId), instance = instances.get(instanceId);
    if (!feature || !instance) return null;
    const into = poseMatrix(instance).invert();
    const local = v(world).applyMatrix4(into), direction = v(way).transformDirection(into);
    return faceNear(feature, tidyVec(local), tidyVec(direction), side);
  };

  const fits = runs.map((run): WireRunFit => {
    const line = lines.find(item => item.key === run.key);
    const names = run.ends.map(end => connectorAt(assembly, end).instanceName) as [string, string];
    const crossings: WireCrossing[] = [];
    const instanceIds = run.ends.map(end => end.instanceId) as [string, string];
    if (!line) return { key: run.key, names, instanceIds, bundleMm: 0, crossings };
    const points = line.points.map(v);

    // Material in the way.
    const mine = hits.filter(hit => hit.run === run.key);
    const counted = new Map<string, number>();
    for (const hit of mine) {
      const from = points[hit.segment], to = points[hit.segment + 1];
      const direction = to.clone().sub(from).normalize();
      hit.spansMm.forEach(([enters, leaves]) => {
        const entry = from.clone().addScaledVector(direction, enters), exit = from.clone().addScaledVector(direction, leaves);
        const key = `${run.key}:${hit.component}`;
        const nth = (counted.get(key) ?? 0) + 1;
        counted.set(key, nth);
        const opening = nearestHole(holes, hit.component, entry, direction, line.bundleMm);
        crossings.push({
          kind: 'blocked', id: `wire:${run.key}:${hit.component}:${nth}`, runKey: run.key, instanceId: hit.component, partName: nameOf(hit.component), segment: hit.segment,
          entryMm: tidyVec(entry), exitMm: tidyVec(exit), direction: tidyVec(direction), wallMm: tidy(leaves - enters), volumeMm3: tidy(hit.volumeMm3),
          entryFace: faceOn(hit.component, tidyVec(entry), tidyVec(direction), 'entry'), exitFace: faceOn(hit.component, tidyVec(exit), tidyVec(direction), 'exit'),
          nearestOpening: opening,
          region: { positions: hit.positions, indices: hit.indices, bounds: hit.bounds },
        });
      });
    }

    // A hole it goes through without touching the part.
    points.slice(1).forEach((to, i) => {
      const from = points[i], direction = to.clone().sub(from);
      if (direction.length() < 0.01) return;
      direction.normalize();
      for (const hole of holes) {
        const axis = v(hole.target.axis).normalize();
        if (Math.abs(axis.dot(direction)) < THROUGH_COS || hitBy(run.key, hole.target.instanceId, i)) continue;
        // The segment has to cross the whole length of the hole, not stop short of it.
        const centre = v(hole.target.center), half = hole.target.lengthMm / 2;
        const [s0, s1] = [from, to].map(end => end.clone().sub(centre).dot(axis));
        if (Math.min(s0, s1) > -half || Math.max(s0, s1) < half) continue;
        const opening = openingFor(hole, line.bundleMm, from, to);
        if (!opening || opening.offsetMm > hole.target.radiusMm) continue;
        const id = `wire:${run.key}:${hole.target.instanceId}:hole:${opening.centreMm.join(',')}`;
        if (crossings.some(item => item.id === id)) continue;
        const at = from.clone().addScaledVector(to.clone().sub(from), centre.clone().sub(from).dot(axis) / to.clone().sub(from).dot(axis));
        crossings.push({
          kind: 'opening', id, runKey: run.key, instanceId: hole.target.instanceId, partName: nameOf(hole.target.instanceId), segment: i, opening,
          clearanceMm: tidy(hole.target.radiusMm - opening.offsetMm - line.bundleMm / 2), atMm: tidyVec(at),
        });
      }
    });
    return { key: run.key, names, instanceIds, bundleMm: tidy(line.bundleMm), crossings };
  });

  return {
    fingerprint: wireFingerprint(assembly),
    runs: fits,
    unbuilt: answer.failed.map(item => ({ instanceId: item.id, name: nameOf(item.id), message: item.message })),
    unjudged: (answer.wireUnjudged ?? []).map(item => ({ runKey: item.run, partName: nameOf(item.component), message: item.message })),
    unrouted: fits.filter(item => !lines.find(line => line.key === item.key)?.points.length).map(item => item.key),
    holesSkipped: skipped,
  };
}

/** The hole of a component nearest where a wire goes in, among those it could run along. */
function nearestHole(holes: PlacedHole[], instanceId: string, entry: Vector3, direction: Vector3, bundleMm: number): WireOpening | null {
  let best: { opening: WireOpening; distance: number } | null = null;
  for (const hole of holes) {
    if (hole.target.instanceId !== instanceId) continue;
    const axis = v(hole.target.axis).normalize();
    if (Math.abs(axis.dot(direction)) < THROUGH_COS) continue;
    const centre = v(hole.target.center), between = entry.clone().sub(centre);
    const distance = between.addScaledVector(axis, -between.dot(axis)).length();
    if (distance > NEAR_OPENING_MM + hole.target.radiusMm || (best && distance >= best.distance)) continue;
    best = { distance, opening: { diameterMm: tidy(hole.target.radiusMm * 2), lengthMm: tidy(hole.target.lengthMm), centreMm: tidyVec(centre), axis: tidyVec(axis), offsetMm: tidy(distance), fits: hole.target.radiusMm * 2 >= bundleMm + OPENING_CLEARANCE_MM } };
  }
  return best?.opening ?? null;
}

/** What the kernel is asked, and how: the same as the fit check's. */
export type WireKernel = FitKernel;

/** Every cable run against every component, as the assembly stands. */
export async function checkWires(kernel: WireKernel, assembly: AssemblyDocument, rebuilt: Rebuilt): Promise<WireFitResult> {
  const runs = cableRuns(assembly);
  const lines = routeLines(assembly, runs);
  const components: AssemblyComponent[] = fitComponents(assembly);
  const options: AssemblyOptions = { wires: lines.filter(line => line.points.length > 1).map(line => ({ key: line.key, diameterMm: line.bundleMm, points: line.points })) };
  // Without a run there is nothing to ask the kernel, which still has every part to build.
  const answer = options.wires?.length ? await kernel.evaluateAssembly(components, options)
    : { built: [], failed: [], pairs: 0, overlaps: [], unjudged: [] } satisfies AssemblyEvaluation;
  return wireFitResult(assembly, runs, lines, answer, rebuilt);
}

