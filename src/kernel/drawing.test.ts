// @vitest-environment node
/* Projection and section of real solids, by the OpenCascade build the app ships. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Curve } from '../drawing/geometry';
import { add, elbow, extruded, geometryOf } from '../test/drawingParts';
import { finishSketch, closeLoop, addPoint, newDraft, newSketch } from '../precision/sketchDraft';
import { evaluatePart } from './evaluate';
import { kernelPart } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const round = (value: number) => Math.round(value * 1e6) / 1e6 + 0;
const circles = (curves: Curve[]) => curves.flatMap(curve => curve.kind === 'arc' && curve.sweep > 6.28 ? [[...curve.c.map(round), round(curve.r)]] : []).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
/** Where the upright lines of a view stand. */
const uprights = (curves: Curve[]) => [...new Set(curves.flatMap(curve => curve.kind === 'line' && Math.abs(curve.a[0] - curve.b[0]) < 1e-6 ? [round(curve.a[0])] : []))].sort((a, b) => a - b);

describe('projected views', () => {
  it('looks down the holes for the front view and hides them in the others', () => {
    const geometry = geometryOf(kernel, elbow(kernel));
    expect(geometry.bounds).toEqual([[0, 0, 0], [120, 40, 16]]);
    const { front, top } = geometry.views;
    expect(front.basis.toViewer).toEqual([0, 0, 1]);
    expect(circles(front.visible)).toEqual([[15, 20, 5], [50, 10, 2.75], [50, 30, 2.75], [75, 20, 6], [105, 20, 5]]);
    // The view from above the front view sees only the outline; the holes are behind it.
    expect(uprights(top.visible)).toEqual([0, 120]);
    expect(uprights(top.hidden)).toEqual(expect.arrayContaining([10, 20, 47.25, 52.75, 69, 81, 100, 110]));
  });

  it('knows each surface the dimensions come from', () => {
    const { surfaces } = geometryOf(kernel, elbow(kernel));
    const holes = surfaces.flatMap(surface => surface.kind === 'cylinder' ? [surface] : []);
    expect(holes.every(hole => hole.concave)).toBe(true);
    const blind = holes.find(hole => Math.abs(hole.radius - 6) < 1e-9)!;
    expect(blind.axis).toEqual([0, 0, 1]);
    expect(blind.point).toEqual([75, 20, 0]);
    expect([blind.from, blind.to]).toEqual([8, 16]);
    const sides = surfaces.flatMap(surface => surface.kind === 'plane' && surface.ref.face.startsWith('side:') ? [surface.offset] : []);
    expect(sides.sort((a, b) => a - b)).toEqual([0, 0, 40, 120]);
  });

  it('cuts through the holes that one plane reaches, and returns the cut faces', () => {
    const { section } = geometryOf(kernel, elbow(kernel));
    expect(section).toMatchObject({ across: 'up', offsetMm: 20 });
    // Three holes lie on the middle line, so the cut face is split around them.
    expect(uprights(section!.cut)).toEqual([0, 10, 20, 69, 81, 100, 110, 120]);
    expect(section!.visible.length).toBeGreaterThan(4);
  });

  it('cuts through a pocket, and draws no section of a solid with nothing inside', () => {
    const solid = extruded('Block', { rectangle: [60, 40] }, 10);
    expect(geometryOf(kernel, solid).section).toBeNull();
    const sketch = closeLoop([[10, 10], [30, 10], [30, 30], [10, 30]].reduce((draft, uv) => addPoint(draft, uv as [number, number], 'line'), newDraft(newSketch(solid.datumPlanes[0].id)))).sketch;
    const pocketed = finishSketch(solid, sketch);
    const part = add(pocketed, 'cut', { sketchId: pocketed.features.at(-1)!.id, depthMm: null });
    expect(geometryOf(kernel, part).section).toMatchObject({ across: 'up', offsetMm: 20 });
  });

  it('looks along the extrusion of a part without holes', () => {
    const geometry = geometryOf(kernel, extruded('Upright', { rectangle: [50, 30] }, 6, 'XZ'));
    expect(geometry.views.front.basis.toViewer.map(Math.abs)).toEqual([0, 1, 0]);
  });

  it('projects only when a drawing asks', () => {
    const part = kernelPart(extruded('Block', { rectangle: [10, 10] }, 5));
    expect(evaluatePart(kernel, part).drawing).toBeUndefined();
    expect(evaluatePart(kernel, part, { drawing: true }).drawing).toBeDefined();
  });
});
