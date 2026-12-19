import { beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN, type SketchConstraint, type SketchFeature } from './documents';
import { constraintProblem, measureDimension, withConstraint, withDimension } from './sketchConstraints';
import { addPoint, deleteElements, newDraft, newSketch, removeItem, type Draft, type DrawTool } from './sketchDraft';
import { loadSketchSolver, type SketchSolver } from './sketchSolver';
import { pointUv, radiusOf } from './sketchGeometry';
import type { UV } from './profile';

let solver: SketchSolver;
beforeAll(async () => { solver = await loadSketchSolver(); });

const draw = (tool: DrawTool, points: UV[], draft: Draft = newDraft(newSketch('plane'))) =>
  points.reduce((next, point) => addPoint(next, point, tool), draft);
const lines = (sketch: SketchFeature) => sketch.entities.filter(entity => entity.kind === 'line').map(entity => entity.id);
const curves = (sketch: SketchFeature) => sketch.entities.filter(entity => entity.kind !== 'line').map(entity => entity.id);
/** Set a dimension on the selection and keep the solved geometry. */
function dimension(sketch: SketchFeature, selection: string[], value: number) {
  return solver.analyze(withDimension(sketch, measureDimension(sketch, selection)!, value)).sketch;
}
const constrain = (sketch: SketchFeature, kind: SketchConstraint['kind'], selection: string[]) =>
  solver.analyze(withConstraint(sketch, kind, selection)).sketch;
const length = (sketch: SketchFeature, id: string) => {
  const line = sketch.entities.find(entity => entity.id === id)!;
  if (line.kind !== 'line') throw Error('not a line');
  const a = pointUv(sketch, line.start), b = pointUv(sketch, line.end);
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
};

describe('degrees of freedom', () => {
  it('counts a rectangle down from two sizes to fully defined', () => {
    let sketch = draw('rectangle', [[0, 0], [60, 20]]).sketch;
    // Its corner is on the origin and its sides are level: only width and height remain.
    let analysis = solver.analyze(sketch);
    expect([analysis.state, analysis.dof]).toEqual(['under', 2]);
    const [bottom, right] = lines(sketch);
    expect(analysis.elements.get(bottom)).toBe('under');

    sketch = dimension(sketch, [bottom], 80);
    analysis = solver.analyze(sketch);
    expect([analysis.state, analysis.dof]).toEqual(['under', 1]);
    // The bottom edge is now pinned while the rest can still move up.
    expect(analysis.elements.get(bottom)).toBe('full');
    expect(analysis.elements.get(right)).toBe('under');

    sketch = dimension(sketch, [right], 30);
    analysis = solver.analyze(sketch);
    expect([analysis.state, analysis.dof]).toEqual(['full', 0]);
    expect([...analysis.elements.values()].every(state => state === 'full')).toBe(true);
    expect(sketch.points.map(point => point.uv)).toEqual([[0, 0], [80, 0], [80, 30], [0, 30]]);
  });

  it('leaves an unanchored shape free to move', () => {
    const analysis = solver.analyze(draw('rectangle', [[10, 10], [60, 20]]).sketch);
    expect([analysis.state, analysis.dof]).toEqual(['under', 4]);
    expect([...analysis.elements].filter(([id]) => id !== ORIGIN).every(([, state]) => state === 'under')).toBe(true);
  });

  it('pins a circle by its center and diameter', () => {
    let sketch = draw('circle', [[0, 0], [10, 0]]).sketch;
    expect(solver.analyze(sketch).dof).toBe(1);
    const [circle] = curves(sketch);
    sketch = dimension(sketch, [circle], 30);
    expect(solver.analyze(sketch).state).toBe('full');
    expect(radiusOf(sketch, sketch.entities[0])).toBe(15);
  });
});

describe('conflicts', () => {
  const defined = () => {
    let sketch = draw('rectangle', [[0, 0], [60, 20]]).sketch;
    sketch = dimension(sketch, [lines(sketch)[0]], 80);
    return dimension(sketch, [lines(sketch)[1]], 30);
  };

  it('names the constraints that contradict each other and leaves the geometry alone', () => {
    const sketch = defined(), top = lines(sketch)[2];
    const next = withDimension(sketch, measureDimension(sketch, [top])!, 90);
    const analysis = solver.analyze(next);
    expect(analysis.state).toBe('over');
    const added = next.dimensions.at(-1)!.id;
    expect(analysis.conflicting).toContain(added);
    expect(analysis.sketch.points).toEqual(sketch.points);
    expect(analysis.elements.get(top)).toBe('over');
    // Removing the culprit restores the fully defined sketch.
    expect(solver.analyze(removeItem(newDraft(analysis.sketch), added).sketch).state).toBe('full');
  });

  it('reports a repeated but consistent dimension as over-defined too', () => {
    const sketch = defined();
    const analysis = solver.analyze(withDimension(sketch, measureDimension(sketch, [lines(sketch)[2]])!, 80));
    expect(analysis.state).toBe('over');
    expect(analysis.conflicting).toEqual([]);
    expect(analysis.redundant).toHaveLength(1);
  });

  it('refuses constraints that would collapse a line, or cannot be met at all', () => {
    let sketch = draw('line', [[0, 0], [40, 10]]).sketch;
    const [line] = lines(sketch);
    sketch = constrain(sketch, 'horizontal', [line]);
    expect(solver.analyze(withConstraint(sketch, 'vertical', [line])).problem).toContain('collapse Line 1');

    const triangle = draw('line', [[0, 0], [10, 0], [5, 5], [0, 0]]).sketch;
    let next = triangle;
    for (const [id, value] of lines(triangle).map((id, i) => [id, [10, 2, 2][i]] as const)) next = withDimension(next, measureDimension(next, [id])!, value);
    const impossible = solver.analyze(next);
    expect(impossible.state).toBe('over');
    expect(impossible.problem).toBeDefined();
    expect(impossible.sketch.points).toEqual(triangle.points);
  });
});

describe('each constraint moves the geometry', () => {
  /** Two separate lines, neither axis-aligned. */
  const pair = () => draw('line', [[0, 30], [20, 41]], { ...draw('line', [[0, 0], [30, 4]]), chain: null }).sketch;
  const direction = (sketch: SketchFeature, id: string) => {
    const line = sketch.entities.find(entity => entity.id === id)!;
    if (line.kind !== 'line') throw Error('not a line');
    const a = pointUv(sketch, line.start), b = pointUv(sketch, line.end);
    return Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
  };

  it('horizontal and vertical', () => {
    const sketch = pair(), [a, b] = lines(sketch);
    const next = constrain(constrain(sketch, 'horizontal', [a]), 'vertical', [b]);
    expect(Math.abs(direction(next, a))).toBeLessThan(1e-6);
    expect(Math.abs(Math.abs(direction(next, b)) - 90)).toBeLessThan(1e-6);
  });

  it('parallel, perpendicular and equal', () => {
    const sketch = pair(), both = lines(sketch), [a, b] = both;
    let next = constrain(sketch, 'parallel', both);
    expect(direction(next, b)).toBeCloseTo(direction(next, a), 6);
    next = constrain(sketch, 'perpendicular', both);
    expect(Math.abs(direction(next, b) - direction(next, a))).toBeCloseTo(90, 6);
    next = constrain(sketch, 'equal', both);
    expect(length(next, b)).toBeCloseTo(length(next, a), 6);
  });

  it('angle, measured at the shared corner', () => {
    const sketch = draw('line', [[30, 0], [0, 0], [10, 20]]).sketch, both = lines(sketch);
    expect(measureDimension(sketch, both)).toMatchObject({ kind: 'angle', valueDeg: expect.closeTo(63.43, 1) });
    const next = dimension(sketch, both, 45);
    expect(measureDimension(next, both)).toMatchObject({ valueDeg: expect.closeTo(45, 6) });
  });

  it('coincident, point to point and point to line', () => {
    const sketch = pair(), [a] = lines(sketch);
    const loose = sketch.points[2].id;
    const onPoint = constrain(sketch, 'coincident', [sketch.points[1].id, loose]);
    expect(pointUv(onPoint, loose)).toEqual(pointUv(onPoint, sketch.points[1].id));
    const onLine = constrain(sketch, 'coincident', [a, loose]);
    const [start, end, point] = [sketch.points[0].id, sketch.points[1].id, loose].map(id => pointUv(onLine, id));
    expect((end[0] - start[0]) * (point[1] - start[1]) - (end[1] - start[1]) * (point[0] - start[0])).toBeCloseTo(0, 5);
    expect(constraintProblem(sketch, 'coincident', [sketch.points[0].id, a])).toMatch(/Select/);
  });

  it('tangent, to a circle and along a shared arc end', () => {
    let draft = draw('line', [[0, 0], [40, 0]]);
    draft = draw('circle', [[20, 14], [30, 14]], { ...draft, chain: null });
    const circle = curves(draft.sketch)[0], [line] = lines(draft.sketch);
    const touching = constrain(draft.sketch, 'tangent', [circle, line]);
    const a = pointUv(touching, touching.points[0].id), b = pointUv(touching, touching.points[1].id), c = pointUv(touching, touching.points[2].id);
    const gap = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    expect(gap).toBeCloseTo(radiusOf(touching, touching.entities[1]), 6);

    // A line that runs into an arc: one tangency removes exactly one freedom.
    const run = draw('arc', [[50, 10], [44, 2]], draw('line', [[0, 0], [40, 0]]));
    const before = solver.analyze(run.sketch);
    const after = solver.analyze(withConstraint(run.sketch, 'tangent', [lines(run.sketch)[0], curves(run.sketch)[0]]));
    expect(after.redundant).toEqual([]);
    expect(after.dof).toBe(before.dof - 1);
  });

  it('deleting an element takes its constraints and unused points with it', () => {
    const draft = draw('rectangle', [[0, 0], [60, 20]]);
    const next = deleteElements(draft, [lines(draft.sketch)[0]]);
    expect(next.sketch.entities).toHaveLength(3);
    expect(next.sketch.points).toHaveLength(4);
    expect(next.sketch.constraints).toHaveLength(4); // origin anchor and three levels
    const empty = deleteElements(next, lines(next.sketch));
    expect([empty.sketch.points, empty.sketch.constraints]).toEqual([[], []]);
  });
});

describe('dragging free geometry', () => {
  const rectangle = () => draw('rectangle', [[5, 5], [45, 25]]).sketch;
  const uvs = (sketch: SketchFeature) => sketch.points.map(point => point.uv.map(value => Math.round(value * 1000) / 1000));

  it('moves a corner and keeps the relations', () => {
    const sketch = rectangle();
    const moved = solver.drag(sketch, { points: [[sketch.points[2].id, [55, 30]]] })!;
    expect(uvs(moved)).toEqual([[5, 5], [55, 5], [55, 30], [5, 30]]);
  });

  it('leaves a dimensioned size alone', () => {
    const drawn = rectangle();
    const sketch = dimension(drawn, [lines(drawn)[0]], 40);
    const moved = solver.drag(sketch, { points: [[sketch.points[2].id, [55, 30]]] })!;
    expect(length(moved, lines(moved)[0])).toBeCloseTo(40);
    expect(length(moved, lines(moved)[1])).toBeCloseTo(25);
  });

  it('resizes a circle by its rim until the diameter is dimensioned', () => {
    const sketch = draw('circle', [[10, 10], [15, 10]]).sketch;
    const [circle] = curves(sketch);
    const radius = (drawn: SketchFeature) => radiusOf(drawn, drawn.entities.find(entity => entity.id === circle)!);
    expect(radius(solver.drag(sketch, { radius: [circle, 8] })!)).toBeCloseTo(8);
    const sized = dimension(sketch, [circle], 10);
    expect(radius(solver.drag(sized, { radius: [circle, 8] }) ?? sized)).toBeCloseTo(5);
  });
});
