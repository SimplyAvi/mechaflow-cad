import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { memoryProject } from '../test/memoryDirectory';
import PrecisionWorkspace from './PrecisionWorkspace';
import type { SceneEvents } from './SceneController';
import type { SketchPresentation } from './SketchScene';
import type * as Solver from './sketchSolver';

/* Drawing in the moment before the constraint solver has loaded. */

const loading = vi.hoisted(() => ({ finish: async () => {} }));
vi.mock('./sketchSolver', async original => {
  const real = await original<typeof Solver>();
  const solver = await real.loadSketchSolver();
  const ready = new Promise<Solver.SketchSolver>(resolve => { loading.finish = async () => resolve(solver); });
  return { ...real, loadedSolver: () => null, loadSketchSolver: () => ready };
});
const spies = vi.hoisted(() => ({
  events: null as unknown,
  setParts: vi.fn(), setView: vi.fn(), setSelected: vi.fn(), setDimensions: vi.fn(), setSketch: vi.fn(), setSketchLabels: vi.fn(), setGlyphs: vi.fn(), setRelations: vi.fn(), setPicking: vi.fn(),
}));
vi.mock('./SceneController', () => ({ SceneController: class {
  constructor(_canvas: HTMLCanvasElement, events: unknown) { spies.events = events; }
  setWiring() {}
  setParts = spies.setParts;
  setView = spies.setView;
  setSelected = spies.setSelected;
  setDimensions = spies.setDimensions;
  setSketch = spies.setSketch;
  setFilter() {}
  setSketchLabels = spies.setSketchLabels;
  setGlyphs = spies.setGlyphs;
  setRelations = spies.setRelations;
  setGhosts() {} setRevolve() {}
  setPicking = spies.setPicking;
  fit() {}
  reveal() {}
  setExploded() {}
  setPoses() {}
  setJoint() {}
  setMatePicking() {}
  setPlacing() {} setFloorPlacing() {} floorAt() { return null; } setLayout() {} setMeasure() {} setHand() {} setHips() {} aimClient() { return null; } setPinning() {} setPin() {}
  setCenterOfMass() {} setGraspPoint() {}
  setResult() {}
  setStudyMarks() {}
  pin() { return () => {}; }
  dispose() {}
} }));


const events = () => spies.events as Required<SceneEvents>;
const shown = () => spies.setSketch.mock.lastCall![0] as SketchPresentation;
const sketch = () => shown().sketches[0].sketch;
const command = (name: string) => fireEvent.click(within(screen.getByRole('toolbar', { name: 'CAD commands' })).getByRole('button', { name }));
const at = (u: number, v: number) => act(() => events().onSketchPoint([u, v], 1));

it('ties what was drawn level once the solver is there, and marks it only then', async () => {
  const memory = memoryProject();
  const openWorkspace = async () => memory.workspace;
  render(<PrecisionWorkspace openWorkspace={openWorkspace} />);
  await waitFor(() => expect(screen.queryByText('Opening saved documents…')).not.toBeInTheDocument());
  command('New part');
  command('New sketch');
  fireEvent.click(screen.getByRole('button', { name: 'XY' }));
  at(5, 5);
  at(45, 5.2);
  expect(sketch().points.map(point => point.uv)).toEqual([[5, 5], [45, 5]]);
  expect(shown().relations).toEqual([]);

  await act(() => loading.finish());
  await waitFor(() => expect(sketch().constraints.map(item => item.kind)).toEqual(['horizontal']));
  expect(shown().relations.map(mark => mark.kind)).toEqual(['horizontal']);

  command('Select');
  act(() => { expect(events().onSketchDragStart([45, 5], 1)).toBe(true); });
  act(() => events().onSketchDrag([45, 15]));
  act(() => events().onSketchDragEnd(true));
  const [a, b] = sketch().points.map(point => point.uv);
  expect(b[1]).toBeGreaterThan(5);
  expect(a[1]).toBeCloseTo(b[1], 6);
});
