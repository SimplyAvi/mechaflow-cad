/* The color key as a person reads it: what is shown, of what, loaded how, and whether it holds. */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { verdict } from './field';
import { UnitsProvider } from '../units/UnitsContext';
import { probeChannel, ResultLegend } from './ResultLegend';
import type { StudyMark } from './studyMarks';
import { printedResult, solverResult } from './testResult';

const marks: StudyMark[] = [
  { kind: 'fixture', name: 'Held', origin: [0, 0, 0], normal: [-1, 0, 0], text: 'Held: Left face', face: 'Left face', triangles: new Float32Array() },
  { kind: 'force', name: 'Push', origin: [0, 0, 0], direction: [0, 0, -1], normal: [0, 0, 1], text: '12 N, Down (−Z)', face: 'Top face' },
  { kind: 'gravity', name: 'Gravity', origin: [0, 0, 0], direction: [0, 0, -1], text: 'Gravity 9.807 m/s², Down (−Z)' },
];

function show(props: Partial<Parameters<typeof ResultLegend>[0]> = {}) {
  const result = props.result ?? solverResult();
  render(<ResultLegend result={result} name="Bar" field="safety" deform={0} required={2} verdict={verdict(result, 2, 'on the top face')} marks={marks}
    probes={probeChannel()} onClose={vi.fn()} {...props} />);
  return screen.getByRole('region', { name: /^Color key/ });
}

describe('color key', () => {
  it('says whether the part holds, names the material, and lists what holds and loads it', () => {
    const key = show();
    expect(key).toHaveAccessibleName('Color key: Safety factor');
    expect(key).toHaveTextContent('Does not hold. Lowest safety factor 1.38 (2 needed), on the top face.');
    expect(key).toHaveTextContent('Material Aluminum 6061-T6');
    const loads = within(key).getByRole('list', { name: 'Held and loaded' });
    expect(within(loads).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Held: Left face', 'Force 12 N, Down (−Z) on the top face', 'Gravity 9.807 m/s², Down (−Z)',
    ]);
  });

  it('draws its safety bands around the safety factor the project asks for', () => {
    const key = show({ required: 3, verdict: null });
    expect(key).toHaveTextContent('1 to 3: below the 3 you need');
    expect(key).toHaveTextContent('3 to 6: meets it');
    expect(key).toHaveTextContent('6 or more');
  });

  it('names the process of a printed material, and calls a low factor over strength', () => {
    const key = show({ result: printedResult(), verdict: null });
    expect(key).toHaveTextContent('Material Generic PETG printed polymer, FDM');
    expect(key).toHaveTextContent('Below 1: over strength');
  });

  it('gives stress above the top of the scale its own row, and the marker its true place', () => {
    const result = solverResult();
    result.surface.von_mises = [0, 200, 800];
    result.surface.near_held_edge = [0, 0, 1];
    const key = show({ result, field: 'stress', verdict: null });
    expect(key).toHaveTextContent('Above 200 MPa: up to 800 MPa, at a held edge (a singularity)');
    expect(key).toHaveTextContent('Highest 800 MPa, marked on the part');
    expect(key).toHaveTextContent('The scale ends at the highest stress away from held edges, 200 MPa.');
  });

  it('shows its stresses in US customary when the project is', () => {
    const result = solverResult();
    result.surface.von_mises = [0, 200, 800];
    render(<UnitsProvider system="us"><ResultLegend result={result} name="Bar" field="stress" deform={0} required={2} verdict={null} marks={[]} probes={probeChannel()} onClose={vi.fn()} /></UnitsProvider>);
    const key = screen.getByRole('region', { name: /^Color key/ });
    expect(key).toHaveTextContent('Von Mises stress (psi)');
    expect(key).toHaveTextContent('Above 29,000 psi: up to 116,000 psi');
    expect(key).not.toHaveTextContent('MPa');
  });

  it('keeps the old words where nothing runs past the scale', () => {
    const key = show({ field: 'stress', verdict: null });
    expect(key).not.toHaveTextContent('Above');
    expect(key).toHaveTextContent('Highest 200 MPa away from held edges, marked on the part');
    expect(key).toHaveTextContent('Colors at held edges include the singularity: up to 310 MPa');
  });
});
