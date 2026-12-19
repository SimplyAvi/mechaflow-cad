import { describe, expect, it } from 'vitest';
import type { KernelFace, KernelSolid } from '../kernel/types';
import type { CadDocument, Study } from '../precision/documents';
import type { Labelled } from '../precision/topologyLabels';
import { markLines, resultVerdict, studyMarks, whereText } from './studyMarks';
import { solverResult } from './testResult';
import { US_CUSTOMARY } from '../units/units';

/* A 100 x 20 x 10 bar: the top face, and the right end face at x = 100. */
const triangle = (a: number[], b: number[], c: number[]) => [...a, ...b, ...c];
const positions = new Float32Array([
  ...triangle([0, 0, 10], [100, 0, 10], [100, 20, 10]), ...triangle([0, 0, 10], [100, 20, 10], [0, 20, 10]),
  ...triangle([100, 0, 0], [100, 20, 0], [100, 20, 10]), ...triangle([100, 0, 0], [100, 20, 10], [100, 0, 10]),
]);
const solid: KernelSolid = {
  positions, normals: new Float32Array(positions.length), indices: new Uint32Array(Array.from({ length: 12 }, (_, i) => i)),
  faces: [], edges: [], corners: [], threads: [], grooves: [], brokenGrooves: [], volumeMm3: 20000, areaMm2: 0, bounds: [[0, 0, 0], [100, 20, 10]],
};
const face = (name: string, label: string, start: number, normal: [number, number, number], center: [number, number, number]): Labelled<KernelFace> => ({
  key: `f/${name}`, label, item: { ref: { featureId: 'f', face: name }, surface: 'plane', center, normal, areaMm2: 1, cylinder: null, triangleStart: start, triangleCount: 2 },
});
const top = face('top', 'Top face', 0, [0, 0, 1], [50, 10, 10]);
const right = face('right', 'Right face', 2, [1, 0, 0], [100, 10, 5]);

const study = (loads: object[], fixtures: object[]) => ({ id: 's', instanceId: null, loads, fixtures } as unknown as Study);
const part = { kind: 'part' } as unknown as CadDocument;
const onFace = (item: Labelled<KernelFace>) => ({ kind: 'face', face: item.item.ref });

describe('what a study draws on the part', () => {
  it('makes an arrow for each load and a mark for each held face, in the part’s axes', () => {
    const held = { id: 'h', name: 'Fixed at Top face', target: onFace(top), provenance: 'user-stated', reason: '' };
    const force = { id: 'f', kind: 'force', name: 'Force on Right face', target: onFace(right), forceN: [0, 0, -20], provenance: 'user-stated', reason: '' };
    const gravity = { id: 'g', kind: 'gravity', name: 'Gravity', accelerationMS2: [0, 0, -9.807], provenance: 'defaulted', reason: '' };
    const marks = studyMarks(part, study([force, gravity], [held]), solid, [top, right]);
    expect(marks.map(mark => mark.kind)).toEqual(['fixture', 'force', 'gravity']);
    expect(marks[0]).toMatchObject({ origin: [50, 10, 10], normal: [0, 0, 1], text: 'Held: Top face' });
    expect(marks[1]).toMatchObject({ origin: [100, 10, 5], direction: [0, 0, -1], text: '20 N, Down (−Z)' });
    // Gravity has no face: it acts on the whole part, from just outside its top corner.
    expect(marks[2]).toMatchObject({ direction: [0, 0, -1], text: 'Gravity 9.807 m/s², Down (−Z)' });
    const at = (marks[2] as { origin: number[] }).origin;
    expect(at[2]).toBe(10);
    expect(at[0]).toBe(50);
    expect(at[1]).toBeGreaterThan(20);
    expect(markLines(marks).map(line => line.text)).toEqual(['Held: Top face', 'Force 20 N, Down (−Z) on the right face', 'Gravity 9.807 m/s², Down (−Z)']);
  });

  it('leaves out a record whose face is gone, and a load with no size', () => {
    const lost = { id: 'f', kind: 'force', name: 'Force', target: { kind: 'face', face: { featureId: 'x', face: 'gone' } }, forceN: [0, 0, -20], provenance: 'user-stated', reason: '' };
    const zero = { id: 'z', kind: 'force', name: 'Zero', target: onFace(top), forceN: [0, 0, 0], provenance: 'user-stated', reason: '' };
    expect(studyMarks(part, study([lost, zero], []), solid, [top, right])).toEqual([]);
  });

  it('writes loads, gravity and distances in the project’s units', () => {
    const force = { id: 'f', kind: 'force', name: 'Force on Right face', target: onFace(right), forceN: [0, 0, -20], provenance: 'user-stated', reason: '' };
    const gravity = { id: 'g', kind: 'gravity', name: 'Gravity', accelerationMS2: [0, 0, -9.807], provenance: 'defaulted', reason: '' };
    const marks = studyMarks(part, study([force, gravity], []), solid, [top, right], US_CUSTOMARY);
    expect(marks.map(mark => mark.text)).toEqual(['4.496 lbf, Down (−Z)', 'Gravity 32.18 ft/s², Down (−Z)']);
    expect(whereText([97, 10, 5], solid, [top, right], ['f/right'], US_CUSTOMARY)).toBe('inside the part, 0.118 in from the held right face');
    expect(resultVerdict(solverResult(), 2, { solid: null, faces: [] }, US_CUSTOMARY).text).toContain('Does not hold');
  });

  it('says where a point is in the words of the faces, and how far from what is held', () => {
    expect(whereText([20, 10, 10], solid, [top, right], [])).toBe('on the top face');
    expect(whereText([20, 10, 10], solid, [top, right], ['f/right'])).toBe('on the top face, 80 mm from the held right face');
    // The solver reads its figures at mesh nodes, which lie inside the part.
    expect(whereText([97, 10, 5], solid, [top, right], ['f/right'])).toBe('inside the part, 3 mm from the held right face');
    expect(whereText([20, 10, 8], solid, [top, right], ['f/right'])).toBe('inside the part, 2 mm from the top face, 80 mm from the held right face');
    expect(whereText([20, 10, 10], solid, [], [])).toBeNull();
  });

  it('judges a result once for a solid and a requirement', () => {
    const result = solverResult();
    const first = resultVerdict(result, 2, { solid, faces: [top, right] });
    expect(first.text).toContain('Does not hold');
    expect(resultVerdict(result, 2, { solid, faces: [top, right] })).toBe(first);
    expect(resultVerdict(result, 1, { solid, faces: [top, right] }).holds).toBe(true);
    expect(resultVerdict(result, 2, { solid: null, faces: [] }).text).toBe('Does not hold. Lowest safety factor 1.38 (2 needed).');
  });
});
