import { beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN, type SketchConstraint, type SketchFeature } from './documents';
import { constraintProblem, measureDimension, withConstraint, withDimension } from './sketchConstraints';
import { addPoint, deleteElements, newDraft, newSketch, removeItem, type Draft, type DrawTool } from './sketchDraft';
import { loadSketchSolver, type SketchSolver } from './sketchSolver';
import { offLine, pointUv, radiusOf } from './sketchGeometry';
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

describe('distances to lines', () => {
  const side = (sketch: SketchFeature, line: string, point: string) => offLine(sketch, line, pointUv(sketch, point));
  const state = (sketch: SketchFeature) => {
    const analysis = solver.analyze(sketch);
    return [analysis.state, analysis.dof, analysis.problem, analysis.conflicting, analysis.redundant];
  };
  /** A 60 by 40 rectangle, its corner on the origin, with a circle inside. */
  const plate = () => {
    const sketch = draw('circle', [[10, 25], [14, 25]], draw('rectangle', [[0, 0], [60, 40]])).sketch;
    const [bottom, right, top, left] = lines(sketch);
    return { sketch, bottom, right, top, left, center: (sketch.entities.at(-1) as { center: string }).center };
  };

  it('places a point off two edges and follows an edge that moves', () => {
    const { sketch: drawn, bottom, right, left, center } = plate();
    let sketch = dimension(drawn, [center, left], 12);
    sketch = dimension(sketch, [bottom, center], 8);
    expect(sketch.dimensions.map(item => item.kind)).toEqual(['point-line', 'point-line']);
    expect(pointUv(sketch, center)).toEqual([12, 8]);
    sketch = dimension(sketch, [bottom], 80);
    sketch = dimension(sketch, [right], 30);
    sketch = dimension(sketch, [curves(sketch)[0]], 6);
    expect(state(sketch)).toEqual(['full', 0, undefined, [], []]);
    expect(pointUv(sketch, center)).toEqual([12, 8]);
  });

  it('holds a point on the side of the line it was drawn, however the value changes', () => {
    const { sketch: drawn, left, center } = plate();
    for (const value of [0.5, 55, 500, 3]) {
      const sketch = dimension(dimension(drawn, [center, left], 50), [center, left], value);
      expect(pointUv(sketch, center)[0] - pointUv(sketch, sketch.points[0].id)[0]).toBeCloseTo(value);
      expect(Math.sign(side(sketch, left, center))).toBe(Math.sign(side(drawn, left, center)));
    }
  });

  it.each([[100, 50, 10], [80, 40, 10], [60, 30, 12], [200, 20, 5], [1000, 500, 2], [80, 800, 5]])(
    'keeps what is held off the moving edge inside a plate taken from %i to %i wide', (from, to, inset) => {
      const x = from - inset;
      const drawn = draw('rectangle', [[0, 0], [from, 40]]);
      const hole = draw('circle', [[x, 20], [x + 1, 20]], drawn).sketch;
      const slot = draw('line', [[x, 10], [x, 30]], { ...drawn, chain: null }).sketch;
      const [bottom, right, , left] = lines(hole);
      const { center } = hole.entities.at(-1) as { center: string };
      const { id, start, end } = slot.entities.at(-1) as { id: string; start: string; end: string };
      for (const [sketch, picked, points] of [[hole, [center, right], [center]], [slot, [right, id], [start, end]], [slot, [id, right], [start, end]]] as [SketchFeature, string[], string[]][]) {
        const held = dimension(sketch, picked, inset);
        // The width, dimensioned either along the bottom or between the two sides.
        for (const width of [[bottom], [left, right]]) {
          const next = withDimension(held, measureDimension(held, width)!, to), analysis = solver.analyze(next);
          expect([analysis.state, analysis.problem]).toEqual(['under', undefined]);
          for (const point of points) expect(pointUv(analysis.sketch, point)[0]).toBeCloseTo(to - inset, 5);
        }
      }
    });

  it('keeps the side when a constraint, not a dimension, moves the line', () => {
    const drawn = draw('line', [[100, 0], [100, 40]], { ...draw('line', [[50, 60], [50, 90]]), chain: null });
    const { sketch, center } = (() => {
      const next = draw('circle', [[95, 20], [96, 20]], { ...drawn, chain: null }).sketch;
      return { sketch: next, center: (next.entities.at(-1) as { center: string }).center };
    })();
    const [target, edge] = lines(sketch);
    const ends = sketch.entities.filter(entity => entity.kind === 'line').flatMap(entity => [entity.start, entity.end]);
    let held = dimension(constrain(constrain(sketch, 'vertical', [edge]), 'vertical', [target]), [center, edge], 5);
    held = dimension(held, [ORIGIN, target], 50);
    const moved = solver.analyze(withConstraint(held, 'coincident', [ends[2], target]));
    expect(moved.problem).toBeUndefined();
    expect(pointUv(moved.sketch, ends[2])[0] - pointUv(moved.sketch, center)[0]).toBeCloseTo(5, 5);
  });

  /** A plate drawn by hand, turned by `degrees` and squared up with relations, its height left
   * free, with a hole and a slot `inset` in from its right edge. */
  const squared = (width: number, degrees: number, inset: number) => {
    const turn = degrees * Math.PI / 180;
    const at = ([x, y]: UV): UV => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
    let draft = draw('line', ([[0, 0], [width, 0], [width, 40], [0, 40], [0, 0]] as UV[]).map(at));
    draft = draw('line', ([[width - inset, 10], [width - inset, 30]] as UV[]).map(at), { ...draft, chain: null });
    const drawn = draw('circle', ([[width - inset, 20], [width - inset + 1, 20]] as UV[]).map(at), { ...draft, chain: null }).sketch;
    const [bottom, right, top, left, slot] = lines(drawn);
    const sketch = constrain(constrain(constrain(drawn, 'parallel', [bottom, top]), 'parallel', [right, left]), 'perpendicular', [bottom, right]);
    const { center } = sketch.entities.at(-1) as { center: string };
    return { sketch, bottom, right, left, slot, center };
  };

  it.each([0, 30, 137].flatMap(degrees => [[100, 10], [1000, 10], [1000, 2]].map(([width, inset]) => [width, degrees, inset])))(
    'resizes a hand drawn plate %i wide, turned %i degrees, with what is %i in from its edge', (width, degrees, inset) => {
      const { sketch, bottom, right, left, slot, center } = squared(width, degrees, inset);
      const { start } = sketch.entities.find(entity => entity.id === slot) as { start: string };
      const free = solver.analyze(sketch).dof;
      // A point gives up its distance; a line its distance and its direction.
      for (const [picked, point, taken] of [[[center, right], center, 1], [[slot, right], start, 2], [[right, slot], start, 2]] as [string[], string, number][]) {
        const held = dimension(sketch, picked, inset);
        expect(solver.analyze(held).dof).toBe(free - taken);
        for (const size of [[bottom], [left, right]]) for (const share of [0.5, 0.8, 1, 2]) {
          const analysis = solver.analyze(withDimension(held, measureDimension(held, size)!, width * share));
          expect([analysis.state, analysis.dof, analysis.problem, analysis.conflicting]).toEqual(['under', free - taken - 1, undefined, []]);
          // The left edge runs down, so the inside of the plate is to its left.
          expect(side(analysis.sketch, left, point)).toBeCloseTo(width * share - inset, 4);
          expect(side(analysis.sketch, right, point)).toBeCloseTo(inset, 4);
        }
      }
    });

  it('leaves a free height near what was drawn when the width changes', () => {
    const { sketch, bottom, right, center } = squared(1000, 0, 10);
    const held = dimension(sketch, [center, right], 10);
    expect(length(dimension(held, [bottom], 800), right)).toBeGreaterThan(30);
    expect(length(dimension(held, [bottom], 800), right)).toBeLessThan(50);
  });

  /** A plate from 10 to 50 across with a hole 8 up in it, hand drawn and squared or by the tool. */
  const passing = (tool: boolean) => {
    const corners: UV[] = [[10, 5], [50, 5], [50, 45], [10, 45], [10, 5]];
    const plain = tool ? draw('rectangle', [corners[0], corners[2]]) : draw('line', corners);
    let sketch = draw('circle', [[40, 13], [41, 13]], { ...plain, chain: null }).sketch;
    const [bottom, right, top, left] = lines(sketch);
    if (!tool) {
      sketch = constrain(constrain(sketch, 'horizontal', [bottom]), 'parallel', [bottom, top]);
      sketch = constrain(constrain(sketch, 'parallel', [left, right]), 'perpendicular', [bottom, right]);
    }
    const { start, end } = sketch.entities[0] as { start: string; end: string };
    return { sketch, start, end, edges: { bottom, right, top, left }, center: (sketch.entities.at(-1) as { center: string }).center };
  };
  const across = (sketch: SketchFeature, point: string, valueMm: number): SketchFeature => ({
    ...sketch, dimensions: [...sketch.dimensions.filter(item => item.id !== point), { id: point, kind: 'distance', start: ORIGIN, end: point, axis: 'u', valueMm }],
  });

  it.each([true, false].flatMap(tool => ([undefined, 'bottom', 'top', 'left', 'right'] as const).map(edge => [tool ? 'drawn by the tool' : 'squared by hand', edge, tool] as const)))(
    'lets one side of a plate %s pass the other, with a hole held off the %s edge', (_, edge, tool) => {
      const { sketch: drawn, start, end, edges, center } = passing(tool);
      const sketch = edge ? dimension(drawn, [center, edges[edge]], { bottom: 8, top: 32, left: 30, right: 10 }[edge]) : drawn;
      const sized = solver.analyze(across(across(sketch, start, 10), end, 50));
      const moved = solver.analyze(across(sized.sketch, start, 60));
      expect([moved.state, moved.dof, moved.problem, moved.conflicting]).toEqual(['under', sized.dof, undefined, []]);
      const dragged = solver.drag(sketch, { points: [[start, [80, 5]]] })!;
      for (const [after, x] of [[moved.sketch, 60], [dragged, 80]] as const) {
        expect(pointUv(after, start)[0]).toBeCloseTo(x, 4);
        if (!edge) continue;
        // The hole is as far above, below or beside its edge as before, on the same side.
        const line = after.entities.find(entity => entity.id === edges[edge]) as { start: string };
        const [from, to] = [pointUv(after, line.start), pointUv(after, center)];
        const gap = edge === 'bottom' || edge === 'top' ? to[1] - from[1] : to[0] - from[0];
        expect(gap).toBeCloseTo({ bottom: 8, top: -32, left: 30, right: -10 }[edge], 4);
      }
    });

  it.each([4, 6, 8, 12].flatMap(sides => [[0, 0], [13, 7]].flatMap(([x, y]) => [0, 17, 90].map(degrees => [sides, x, y, degrees]))))(
    'leaves a polygon of %i sides about (%i, %i) at %i degrees free to turn when sized across its flats', (sides, x, y, degrees) => {
      const turn = degrees * Math.PI / 180;
      const corner: UV = [x + 20 * Math.cos(turn), y + 20 * Math.sin(turn)];
      for (const acrossFlats of [false, true]) {
        const drawn = ([[x, y], corner] as UV[]).reduce((next, point) => addPoint(next, point, 'polygon', { sides, acrossFlats }), newDraft(newSketch('plane'))).sketch;
        // Its size and its turn, and where its center is when that is not the origin.
        const free = x || y ? 4 : 2, flats = lines(drawn);
        expect(solver.analyze(drawn).dof).toBe(free);
        const across = measureDimension(drawn, [flats[0], flats[sides / 2]])!;
        expect(across.kind).toBe('line-line');
        for (const value of [(across as { valueMm: number }).valueMm, 30]) {
          const analysis = solver.analyze(withDimension(drawn, across, value));
          expect([analysis.state, analysis.dof, analysis.problem]).toEqual(['under', free - 1, undefined]);
          const { start } = analysis.sketch.entities.find(entity => entity.id === flats[0]) as { start: string };
          const [u, v] = pointUv(analysis.sketch, start);
          const turned = solver.drag(analysis.sketch, { points: [[start, [x - (v - y), y + (u - x)]]] })!;
          expect(Math.hypot(pointUv(turned, start)[0] - u, pointUv(turned, start)[1] - v)).toBeGreaterThan(1);
        }
      }
    });

  it('names what contradicts the distance when two lines are held square to each other', () => {
    const two = draw('line', [[0, 0], [40, 10]], { ...draw('line', [[0, 20], [40, 30]]), chain: null }).sketch;
    const sketch = dimension(two, lines(two), 15);
    const analysis = solver.analyze(withConstraint(sketch, 'perpendicular', lines(two)));
    expect(analysis.state).toBe('over');
    expect(analysis.conflicting).toContain(sketch.dimensions[0].id);
    expect(analysis.sketch.points).toEqual(sketch.points);
  });

  it('does not let a drag carry a point to the other side of its line', () => {
    // Nothing holds the line or the point, so either could be pulled across the other.
    const loose = draw('circle', [[30, 10], [32, 10]], { ...draw('line', [[10, 0], [60, 0]]), chain: null }).sketch;
    const [line] = lines(loose);
    const { center } = loose.entities[1] as { center: string };
    const sketch = dimension(loose, [center, line], 10);
    const { start, end } = sketch.entities[0] as { start: string; end: string };
    for (const [id, to] of [[center, [100, -100]], [start, [100, -100]], [start, [60, 60]], [end, [10, 60]]] as [string, [number, number]][]) {
      const dragged = solver.drag(sketch, { points: [[id, to]] });
      if (dragged) expect(side(dragged, line, center)).toBeCloseTo(10);
    }
    // On its own side it still goes where it is pulled.
    expect(side(solver.drag(sketch, { points: [[center, [45, 10]]] })!, line, center)).toBeCloseTo(10);
  });

  it('dimensions from a slanted line, past its ends and from the origin', () => {
    const slanted = draw('line', [[10, 0], [40, 30]]).sketch;
    const [line] = lines(slanted);
    const sketch = dimension(slanted, [ORIGIN, line], 20);
    expect(Math.abs(side(sketch, line, ORIGIN))).toBeCloseTo(20);
    expect(solver.analyze(sketch).dof).toBe(solver.analyze(slanted).dof - 1);
  });

  it('sizes a rectangle between its sides without saying twice that they are parallel', () => {
    const { sketch: drawn, bottom, right, top, left } = plate();
    let sketch = dimension(drawn, [left, right], 90);
    expect(sketch.dimensions[0].kind).toBe('line-line');
    sketch = dimension(sketch, [top, bottom], 25);
    expect(state(sketch).slice(0, 1)).toEqual(['under']);
    expect(state(sketch).slice(2)).toEqual([undefined, [], []]);
    expect(length(sketch, bottom)).toBeCloseTo(90);
    expect(length(sketch, right)).toBeCloseTo(25);
  });

  it('keeps two loose lines parallel, and lets go of that when the dimension goes', () => {
    const two = draw('line', [[0, 0], [40, 10]], { ...draw('line', [[0, 20], [40, 30]]), chain: null }).sketch;
    const [a, b] = lines(two);
    const free = solver.analyze(two).dof;
    const sketch = dimension(two, [a, b], 15);
    // The distance and the direction: two of its freedoms.
    expect(state(sketch)).toEqual(['under', free - 2, undefined, [], []]);
    const [c, d] = [sketch.entities[0], sketch.entities[1]] as { start: string; end: string }[];
    for (const point of [c.start, c.end]) expect(Math.abs(side(sketch, b, point))).toBeCloseTo(15);
    // Turning one line turns the other with it.
    const turned = solver.drag(sketch, { points: [[d.end, [30, 45]]] })!;
    const along = ({ start, end }: { start: string; end: string }) => Math.atan2(pointUv(turned, end)[1] - pointUv(turned, start)[1], pointUv(turned, end)[0] - pointUv(turned, start)[0]);
    expect(Math.abs(Math.sin(along(c) - along(d)))).toBeLessThan(1e-6);
    expect(solver.analyze(removeItem({ sketch, chain: null, pending: [] }, sketch.dimensions[0].id).sketch).dof).toBe(free);
  });

  it('marks a distance that repeats or contradicts a size as over-defined', () => {
    const { sketch: drawn, bottom, right, left } = plate();
    const sized = dimension(drawn, [bottom], 80);
    const twice = solver.analyze(withDimension(sized, measureDimension(sized, [left, right])!, 80));
    expect([twice.state, twice.redundant.length + twice.conflicting.length]).toEqual(['over', 1]);
    const against = solver.analyze(withDimension(sized, measureDimension(sized, [left, right])!, 70));
    expect(against.state).toBe('over');
    expect(against.conflicting.length).toBeGreaterThan(0);
  });

  it('measures nothing for a point on the line or lines that lie on each other', () => {
    const { sketch, bottom, left } = plate();
    const [first] = sketch.points;
    expect(measureDimension(sketch, [first.id, bottom])).toBeNull();
    expect(measureDimension(sketch, [ORIGIN, left])).toBeNull();
    expect(measureDimension(sketch, [bottom, left])?.kind).toBe('angle');
    expect(measureDimension(sketch, [bottom, curves(sketch)[0]])).toBeNull();
  });

  it('measures nothing between lines that meet, however slight the bend', () => {
    // The second line doubles back along the first, a quarter of a millimetre off it.
    const back = draw('line', [[0, 0], [200, 0], [100, 0.5]]).sketch;
    expect(measureDimension(back, lines(back))).toBeNull();
    expect(measureDimension(back, lines(back).reverse())).toBeNull();
    // Its end is held part way along the first, not at a corner.
    const apart = draw('line', [[100, 0], [10, 0.5]], { ...draw('line', [[0, 0], [200, 0]]), chain: null }).sketch;
    const [first, second] = lines(apart);
    expect(measureDimension(apart, [first, second])?.kind).toBe('line-line');
    const { start } = apart.entities[1] as { start: string };
    const held = apart.constraints.some(item => item.kind === 'coincident' && item.refs[1] === first) ? apart : constrain(apart, 'coincident', [start, first]);
    expect(measureDimension(held, [first, second])).toBeNull();
    expect(measureDimension(held, [second, first])).toBeNull();
  });

  it('takes a deleted line or point with its distance', () => {
    const { sketch: drawn, right, left, center } = plate();
    const sketch = dimension(dimension(drawn, [center, left], 12), [left, right], 70);
    expect(deleteElements({ sketch, chain: null, pending: [] }, [left]).sketch.dimensions).toEqual([]);
    expect(deleteElements({ sketch, chain: null, pending: [] }, [curves(sketch)[0]]).sketch.dimensions.map(item => item.kind)).toEqual(['line-line']);
  });
});
