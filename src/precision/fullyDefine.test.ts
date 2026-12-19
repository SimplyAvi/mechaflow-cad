import { beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN, type SketchFeature } from './documents';
import { freedomMarks, ghostPlacements, suggestDefinition, suggestionText, withSuggestion, type MeasureFrom, type Suggestion } from './fullyDefine';
import { addPoint, newDraft, newSketch, type Draft, type DrawTool } from './sketchDraft';
import { satisfied } from './sketchConstraints';
import type { UV } from './profile';
import { loadSketchSolver, type SketchSolver } from './sketchSolver';

let solver: SketchSolver;
beforeAll(async () => { solver = await loadSketchSolver(); });

const draw = (...shapes: [DrawTool, ...UV[]][]): SketchFeature => shapes.reduce<Draft>(
  (draft, [tool, ...points]) => ({ ...points.reduce((next, point) => addPoint(next, point, tool), draft), chain: null }),
  newDraft(newSketch('xy')),
).sketch;

const suggest = (sketch: SketchFeature, from: MeasureFrom = 'edges') => suggestDefinition(solver, sketch, from);
const words = (sketch: SketchFeature, items: Suggestion[]) => items.map(item => suggestionText(sketch, item, 'mm'));
const takeAll = (sketch: SketchFeature, items: Suggestion[]) => items.reduce((next, item, i) => withSuggestion(next, item, `taken-${i}`), sketch);
const expectDefines = (sketch: SketchFeature, items: Suggestion[]) => {
  expect(items).toHaveLength(solver.analyze(sketch).dof);
  const after = solver.analyze(takeAll(sketch, items));
  expect(after.state).toBe('full');
  expect(after.redundant).toEqual([]);
  expect(after.conflicting).toEqual([]);
  expect([...after.loose]).toEqual([]);
};

describe('what would finish a sketch', () => {
  it('says which way each point and circle can still move', () => {
    const sketch = draw(['rectangle', [10, 20], [70, 50]], ['circle', [40, 35], [45, 35]]);
    const { loose } = solver.analyze(sketch);
    const circle = sketch.entities.find(entity => entity.kind === 'circle')!;
    expect(loose.get(circle.id)).toEqual(['size']);
    for (const point of sketch.points) expect(loose.get(point.id)).toEqual(['across', 'up']);
  });

  const marks = (sketch: SketchFeature) => freedomMarks('XY', sketch, solver.analyze(sketch).loose).map(({ kind, at }) => [kind, at.map(value => Math.round(value * 10) / 10 + 0)]);

  it('marks only the angle of a line held at one end and in length, and only the size of one held in angle', () => {
    const slanted = draw(['line', [0, 0], [30, 60]]);
    const sized: SketchFeature = {
      ...slanted,
      dimensions: [{ id: 'length', kind: 'distance', start: slanted.points[0].id, end: slanted.points[1].id, valueMm: Math.hypot(30, 60) }],
    };
    expect(solver.analyze(sized).dof).toBe(1);
    expect(marks(sized)).toEqual([['free-angle', [20, 40, 0]]]);

    const level = draw(['line', [0, 0], [60, 0]]);
    const flat: SketchFeature = { ...level, dimensions: [{ id: 'length', kind: 'distance', start: level.points[0].id, end: level.points[1].id, valueMm: 60 }] };
    expect(marks(flat)).toEqual([['free-angle', [40, 0, 0]]]);

    const corner = draw(['line', [0, 0], [60, 0]], ['line', [0, 0], [30, 30]]);
    const [base, arm] = corner.entities;
    const angled: SketchFeature = {
      ...corner,
      constraints: [...corner.constraints, { id: 'level', kind: 'horizontal', refs: [base.id] }],
      dimensions: [
        { id: 'base', kind: 'distance', start: corner.points[0].id, end: corner.points[1].id, valueMm: 60 },
        { id: 'angle', kind: 'angle', a: base.id, b: arm.id, flipA: false, flipB: false, sign: 1, valueDeg: 45 },
      ],
    };
    expect(solver.analyze(angled).dof).toBe(1);
    expect(marks(angled)).toEqual([['free-size', [10, 10, 0]]]);
  });

  it('marks a corner joined by a constraint like one drawn in a single run', () => {
    const swinging = (sketch: SketchFeature): SketchFeature => {
      const [arm] = sketch.entities as Extract<SketchFeature['entities'][number], { kind: 'line' }>[];
      return { ...sketch, dimensions: [{ id: 'length', kind: 'distance', start: arm.start, end: arm.end, valueMm: 50 }] };
    };
    const shared = swinging(draw(['line', [0, 0], [30, 40], [90, 70]]));
    const apart = draw(['line', [0, 0], [30, 40]], ['line', [35, 45], [90, 70]]);
    const [arm, other] = apart.entities as Extract<SketchFeature['entities'][number], { kind: 'line' }>[];
    const joined = swinging({
      ...apart,
      points: apart.points.map(point => point.id === other.start ? { ...point, uv: [30, 40] as [number, number] } : point),
      constraints: [...apart.constraints, { id: 'join', kind: 'coincident', refs: [other.start, arm.end] }],
    });
    for (const sketch of [shared, joined]) {
      expect(solver.analyze(sketch).dof).toBe(3);
      expect(marks(sketch)).toEqual([
        ['free-both', [90, 70, 0]], ['free-angle', [20, 26.7, 0]], ['free-size', [50, 50, 0]], ['free-angle', [70, 60, 0]],
      ]);
    }
  });

  it('marks the size of an arc whose radius is free, and the angle of one that can only turn', () => {
    const drawn = draw(['arc', [30, 0], [0, 30], [30 * Math.SQRT1_2, 30 * Math.SQRT1_2]]);
    const arc = drawn.entities[0] as Extract<SketchFeature['entities'][number], { kind: 'arc' }>;
    const centered: SketchFeature = { ...drawn, constraints: [{ id: 'center', kind: 'coincident', refs: [arc.center, ORIGIN] }] };
    const growing: SketchFeature = {
      ...centered,
      constraints: [...centered.constraints, { id: 'start', kind: 'horizontal', refs: [arc.start, ORIGIN] }, { id: 'end', kind: 'vertical', refs: [arc.end, ORIGIN] }],
    };
    expect(solver.analyze(growing).dof).toBe(1);
    expect(marks(growing).map(([kind]) => kind)).toEqual(['free-size']);

    const turning: SketchFeature = { ...centered, dimensions: [{ id: 'size', kind: 'diameter', entityId: arc.id, valueMm: 60 }] };
    expect(solver.analyze(turning).dof).toBe(2);
    expect(marks(turning).map(([kind]) => kind)).toEqual(['free-angle']);
  });

  it('keeps the arrow of a circle that can slide, whatever its size does', () => {
    const drawn = draw(['line', [0, 0], [60, 60]], ['circle', [20, 20], [25, 20]]);
    const [line, circle] = drawn.entities as [Extract<SketchFeature['entities'][number], { kind: 'line' }>, Extract<SketchFeature['entities'][number], { kind: 'circle' }>];
    const sliding: SketchFeature = {
      ...drawn,
      constraints: [...drawn.constraints, { id: 'on', kind: 'coincident', refs: [circle.center, line.id] }],
      dimensions: [
        { id: 'u', kind: 'distance', start: ORIGIN, end: line.end, valueMm: 60, axis: 'u' },
        { id: 'v', kind: 'distance', start: ORIGIN, end: line.end, valueMm: 60, axis: 'v' },
      ],
    };
    expect(solver.analyze(sliding).dof).toBe(2);
    expect(marks(sliding).map(([kind]) => kind).sort()).toEqual(['free-both', 'free-size']);
  });

  it('offers a width, a height and a place for a rectangle, at what was drawn', () => {
    const sketch = draw(['rectangle', [10, 20], [70, 50]]);
    const items = suggest(sketch);
    expect(words(sketch, items)).toEqual([
      'Point 1 across: 10 mm from the origin', 'Point 1 up: 20 mm from the origin', 'Length: 60 mm', 'Length: 30 mm',
    ]);
    expectDefines(sketch, items);
    // Every value is the one drawn, so taking them moves nothing.
    expect(takeAll(sketch, items).points).toEqual(sketch.points);
  });

  it('measures a hole from the edges beside it, or from the origin when asked', () => {
    const sketch = draw(['rectangle', [0, 0], [80, 50]], ['circle', [30, 20], [38, 20]]);
    const edges = suggest(sketch);
    expect(words(sketch, edges).filter(text => /Position|Ø/.test(text))).toEqual([
      'Position across: 30 mm from the left edge', 'Position up: 20 mm from the bottom edge', 'Size: Ø 16 mm',
    ]);
    expectDefines(sketch, edges);
    const origin = suggest(sketch, 'origin');
    expect(words(sketch, origin).filter(text => /Position/.test(text))).toEqual(['Position across: 30 mm from the origin', 'Position up: 20 mm from the origin']);
    expectDefines(sketch, origin);
  });

  it('offers a relation, not a distance of nothing, where the drawing already lines up', () => {
    // A circle straight above the origin, and a level line that was typed, so nothing holds it level.
    const sketch = draw(['circle', [0, 30], [5, 30]], ['line', [10, 5], [40, 5]]);
    const items = suggest(sketch);
    expect(words(sketch, items)).toContain('Position across: in line with the origin');
    expect(words(sketch, items)).toContain('Keep it level');
    for (const { add } of items) if ('dimension' in add && add.dimension.kind === 'distance') expect(add.dimension.valueMm).toBeGreaterThan(0);
    expectDefines(sketch, items);
  });

  it.each(['across', 'up', 'size'])('goes on suggesting only the one left alone (%s)', aspect => {
    const sketch = draw(['rectangle', [0, 0], [80, 50]], ['circle', [30, 20], [38, 20]], ['rectangle', [100, 10], [140, 30]]);
    const items = suggest(sketch);
    for (const skipped of items.filter(item => item.aspect === aspect)) {
      const rest = takeAll(sketch, items.filter(item => item.key !== skipped.key));
      expect(solver.analyze(rest).dof).toBe(1);
      expect(suggest(rest).map(item => item.key)).toEqual([skipped.key]);
    }
  });

  it('can be taken in any order and never over-defines', () => {
    const sketch = draw(['rectangle', [-30, -10], [30, 40]], ['circle', [-10, 5], [-4, 5]], ['circle', [15, 20], [15, 24]]);
    let next = sketch;
    for (;;) {
      const items = suggest(next);
      if (!items.length) break;
      next = withSuggestion(next, items.at(-1)!, `taken-${items.length}`);
      expect(solver.analyze(next).state).not.toBe('over');
    }
    expect(solver.analyze(next).state).toBe('full');
  });

  it.each<[string, () => SketchFeature]>([
    ['a slanted line', () => draw(['line', [5, 5], [25, 17]])],
    ['a triangle', () => draw(['line', [5, 5], [45, 8], [20, 30], [5, 5]])],
    ['an arc', () => draw(['arc', [10, 0], [30, 0], [20, 8]])],
    ['a slot of lines and arcs', () => draw(['line', [0, 0], [30, 0]], ['arc', [30, 0], [30, 10], [35, 5]])],
    ['a polygon', () => draw(['polygon', [20, 20], [32, 25]])],
    ['a centerline', () => draw(['centerline', [0, -20], [0, 20]], ['circle', [25, 0], [30, 0]])],
    ['two circles', () => draw(['circle', [12, 8], [16, 8]], ['circle', [40, 8], [46, 8]])],
  ])('finishes %s', (_, drawn) => {
    const sketch = solver.analyze(drawn()).sketch;
    for (const from of ['edges', 'origin'] as const) expectDefines(sketch, suggest(sketch, from));
  });

  it('offers nothing for a sketch that is already fully defined', () => {
    const sketch = draw(['rectangle', [10, 20], [70, 50]]);
    expect(suggest(takeAll(sketch, suggest(sketch)))).toEqual([]);
  });

  it('draws the positions apart, below and to the left of the sketch', () => {
    const sketch = draw(['rectangle', [0, 0], [80, 50]], ['circle', [30, 20], [38, 20]]);
    const items = suggest(sketch);
    const placed = [...ghostPlacements(sketch, items).values()];
    expect(placed.length).toBe(2);
    expect(new Set(placed.map(String)).size).toBe(placed.length);
    for (const [u, v] of placed) expect(u < 0 || v < 0).toBe(true);
  });

  it('holds an across dimension on its side, through an edit of its value', () => {
    const sketch = draw(['circle', [-30, 20], [-25, 20]]);
    const items = suggest(sketch);
    const across = items.find(item => item.aspect === 'across')!;
    expect('dimension' in across.add && across.add.dimension).toMatchObject({ axis: 'u', end: ORIGIN, valueMm: 30 });
    const wider = structuredClone(takeAll(sketch, items));
    for (const dimension of wider.dimensions) if (dimension.kind === 'distance' && dimension.axis === 'u') dimension.valueMm = 45;
    const solved = solver.analyze(wider);
    expect(solved.sketch.points[0].uv).toEqual([-45, 20]);
    expect(solved.sketch.dimensions.every(item => satisfied(solved.sketch, item))).toBe(true);
  });
});
