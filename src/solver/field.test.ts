import { describe, expect, it } from 'vitest';
import { ABOVE, aboveScale, colorAt, exaggeration, fieldsOf, fieldValues, materialText, safetyBands, safetyBasis, safetyText, valueText, verdict } from './field';
import { printedResult, solverResult } from './testResult';

describe('result fields', () => {
  it('reads each field from the surface, and offers safety factor only where the solver gave one', () => {
    const result = solverResult();
    expect([...fieldValues(result, 'stress')]).toEqual([0, 100, 200]);
    expect([...fieldValues(result, 'displacement')]).toEqual([0, 0.5, 1]);
    expect(fieldValues(result, 'safety')[2]).toBeCloseTo(1.38);
    // Safety factor comes first, because it is what says whether the part holds.
    expect(fieldsOf(result)).toEqual(['safety', 'stress', 'displacement']);
    expect(fieldsOf({ ...result, surface: { ...result.surface, safety_factor: null }, summary: { ...result.summary, min_safety_factor: null } }))
      .toEqual(['stress', 'displacement']);
  });

  it('says what a safety factor divides by what, and for a printed part which way decides it', () => {
    expect(safetyBasis(solverResult())).toBe('Safety factor is Aluminum 6061-T6 yield, 276 MPa, over the von Mises stress.');
    expect(safetyBasis(printedResult())).toContain('within a layer, 40 MPa, over the von Mises stress, and across layers, 24 MPa');
    expect(safetyBasis(printedResult())).toContain('The lowest here is across the layers.');
  });

  it('keeps safety values in their band, in order', () => {
    const result = solverResult();
    const at = (value: number) => colorAt(value, result, 'safety');
    const bands = [0.5, 1.5, 3, 5].map(value => Math.floor(at(value) * 4));
    expect(bands).toEqual([0, 1, 2, 3]);
    expect(at(1.2)).toBeLessThan(at(1.8));
    expect(at(1e9)).toBe(1);
    expect(colorAt(100, result, 'stress')).toBeCloseTo(0.5);
  });

  it('moves the safety bands with the safety factor the project asks for', () => {
    expect(safetyBands(2).map(band => band.below)).toEqual([1, 2, 4, Infinity]);
    expect(safetyBands(3).map(band => band.label)).toEqual(['Below 1: yields', '1 to 3: below the 3 you need', '3 to 6: meets it', '6 or more']);
    // Asking for no more than 1 leaves nothing between yielding and meeting it.
    expect(safetyBands(1).map(band => band.below)).toEqual([1, 2, Infinity]);
    const result = solverResult();
    // 2.5 is short of 3 but meets 2: the same value falls in a different band.
    expect(Math.floor(colorAt(2.5, result, 'safety', 2) * 4)).toBe(2);
    expect(Math.floor(colorAt(2.5, result, 'safety', 3) * 4)).toBe(1);
  });

  it('gives stress above the top of the scale a color of its own instead of the top color', () => {
    const result = solverResult();
    // The test result reads 200 MPa away from the held edge; the held edge itself runs higher.
    result.surface.von_mises = [0, 200, 800];
    expect(colorAt(200, result, 'stress')).toBe(1);
    expect(colorAt(200.1, result, 'stress')).toBe(1);
    expect(colorAt(800, result, 'stress')).toBe(ABOVE);
    // The marker goes where the stress truly peaks.
    expect(aboveScale(result)).toEqual({ max: 800, at: [0, 20, 0], nearHeldEdge: false });
    result.surface.von_mises = [0, 100, 200];
    expect(aboveScale(result)).toBeNull();
    // Displacement and safety factor have no scale to run past.
    expect(colorAt(5, result, 'displacement')).toBe(1);
  });

  it('says in one line whether the part holds, what the lowest safety factor is and where', () => {
    const result = solverResult();
    expect(verdict(result, 2, 'on the top face')).toEqual({ holds: false, caution: null, text: 'Does not hold. Lowest safety factor 1.38 (2 needed), on the top face.' });
    expect(verdict(result, 1.25, null)).toMatchObject({ holds: true, text: 'Holds. Lowest safety factor 1.38 (1.25 needed).' });
    expect(verdict(printedResult(), 0.5, null).text).toBe('Holds. Lowest safety factor 0.8 (0.5 needed, across the layers).');
    const unsure = { ...result, convergence: { ...result.convergence, converged: false } };
    expect(verdict(unsure, 1, null).caution).toBe('Mesh not converged: 1% apart on 3 meshes');
    const weak = { ...result, summary: { ...result.summary, min_safety_factor: null } };
    expect(verdict(weak, 2, 'on the top face')).toEqual({ holds: null, caution: null, text: 'No verdict: Aluminum 6061-T6 has no strength recorded. The highest stress is 200 MPa, on the top face.' });
  });

  it('names the material, and the process when it is printed', () => {
    expect(materialText(solverResult())).toBe('Aluminum 6061-T6');
    expect(materialText(printedResult())).toBe('Generic PETG printed polymer, FDM');
  });

  it('exaggerates small movement by a round number, and never shrinks large movement', () => {
    const result = solverResult();
    // The part spans 100 mm and moves 1 mm: a twelfth of the part is about 8 times.
    expect(exaggeration(result)).toBe(5);
    expect(exaggeration({ ...result, summary: { ...result.summary, max_displacement_mm: 50 } })).toBe(1);
    expect(exaggeration({ ...result, summary: { ...result.summary, max_displacement_mm: 0 } })).toBe(1);
  });

  it('writes tiny and very safe values readably', () => {
    expect(valueText(0.000012)).toBe('1.2E-5');
    expect(valueText(1234.5)).toBe('1,230');
    expect(safetyText(4200)).toBe('over 100');
    expect(safetyText(1.38)).toBe('1.38');
  });
});
