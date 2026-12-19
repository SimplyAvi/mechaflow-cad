import { beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN, type SketchFeature } from './documents';
import { ghostPlacements, suggestDefinition, suggestionText, withSuggestion, type MeasureFrom, type Suggestion } from './fullyDefine';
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
