import { describe, expect, it } from 'vitest';
import { colorAt, exaggeration, fieldsOf, fieldValues, safetyBasis, safetyText, valueText } from './field';
import { printedResult, solverResult } from './testResult';

describe('result fields', () => {
  it('reads each field from the surface, and offers safety factor only where the solver gave one', () => {
    const result = solverResult();
    expect([...fieldValues(result, 'stress')]).toEqual([0, 100, 200]);
    expect([...fieldValues(result, 'displacement')]).toEqual([0, 0.5, 1]);
    expect(fieldValues(result, 'safety')[2]).toBeCloseTo(1.38);
    expect(fieldsOf(result)).toEqual(['stress', 'displacement', 'safety']);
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
