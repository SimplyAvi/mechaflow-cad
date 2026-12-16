/* The solve panel as a person meets it: what it says when nothing can solve, and
 * a run's progress, cancel, failure and result. */
import { render, renderHook, act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { KernelEvaluation } from '../kernel/types';
import { createSolverApi, SolverUnreachable, type Run, type SolverApi, type SolverStatus } from './api';
import { SolveSection, type ResultDisplay } from './SolveSection';
import type { SolveSpec } from './spec';
import { printedResult, solverResult } from './testResult';
import { useSolver, type Solver, type SolveState } from './useSolver';

vi.mock('./geometry', () => ({ solveGeometry: () => ({ brep: 'CASCADE Topology', faces: [], volume_mm3: 1, area_mm2: 1, bounds: [[0, 0, 0], [1, 1, 1]] }) }));

const tools = (available: boolean): SolverStatus => ({
  available,
  tools: ['Gmsh', 'CalculiX'].map(name => ({ name, available, version: available ? '1' : null, path: null, install: `Install ${name} like this.` })),
});
const spec = { subject: 'Bar', fingerprint: 'now', part: {}, materialId: 'm', faceKeys: [], fixtures: [], loads: [], notes: ['The whole face is held.'] } as unknown as SolveSpec;
const display: ResultDisplay = { shown: true, field: 'stress', deformed: false };

function show(solver: Partial<Solver>, state?: SolveState) {
  const props = {
    onSolve: vi.fn(), onCancel: vi.fn(), onDisplay: vi.fn(), onDensity: vi.fn(),
  };
  render(<SolveSection
    solver={{ availability: { state: 'answered', status: tools(true) }, check: vi.fn(), states: new Map(), solve: vi.fn(), cancel: vi.fn(), fileUrl: path => `http://solver${path}`, ...solver }}
    prepared={{ spec }} state={state} density="medium" locked={false} display={display} {...props} />);
  return props;
}

describe('solve panel', () => {
  it('names the missing tools and how to install them, and offers no solve', async () => {
    const check = vi.fn();
    show({ availability: { state: 'answered', status: tools(false) }, check });
    expect(screen.getByText('Gmsh and CalculiX are not installed.')).toBeInTheDocument();
    expect(screen.getByText('CalculiX: Install CalculiX like this.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Solve' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(check).toHaveBeenCalled();
  });

  it('says the service is not running, and how to run it', () => {
    show({ availability: { state: 'unreachable', message: 'Nothing answered at http://solver.' } });
    expect(screen.getByText('The solver service is not running.')).toBeInTheDocument();
    expect(screen.getByText('python -m mechaflow_api')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Solve' })).not.toBeInTheDocument();
  });

  it('follows a run and can cancel it', async () => {
    const { onCancel } = show({}, { phase: 'running', fingerprint: 'now', stage: 'solving', startedAt: Date.now() });
    expect(screen.getByText('Solving with CalculiX')).toHaveAttribute('aria-current', 'step');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel solve' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('shows a failure with the solver’s log, and no result', () => {
    show({}, { phase: 'failed', fingerprint: 'now', message: 'CalculiX could not solve this model.', detail: '*ERROR in the log' });
    expect(screen.getByRole('alert')).toHaveTextContent('No result. CalculiX could not solve this model.');
    expect(screen.getByText('*ERROR in the log')).toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('labels a result with its solver, inputs and whose figures they are', () => {
    show({}, { phase: 'solved', fingerprint: 'now', result: solverResult(), notes: ['The whole face is held.'] });
    const result = screen.getByRole('article', { name: 'Solver result' });
    expect(result).toHaveTextContent('CalculiX 2.21');
    expect(result).toHaveTextContent('Some inputs are not your own figures (Push: estimated)');
    expect(result).toHaveTextContent('The whole face is held.');
    expect(result).toHaveTextContent('Gmsh 4.12.1');
    expect(result).toHaveTextContent('Push: (0, 0, -12) N, spread over the top face (estimated)');
    expect(screen.getByRole('link', { name: 'study.inp' })).toHaveAttribute('href', 'http://solver/api/solver/runs/abc/files/study.inp');
  });

  it('shows a printed part’s layers, both strengths and which one decides', () => {
    show({}, { phase: 'solved', fingerprint: 'now', result: printedResult(), notes: [] });
    const shown = screen.getByRole('article', { name: 'Solver result' });
    expect(shown.textContent).toContain('The lowest here is across the layers.');
    expect(shown.textContent).toContain('FDM, layers stacked toward +X, 20% infill (solved as solid)');
    expect(shown.textContent).toContain('2.1 GPa within a layer, 1.79 GPa across');
    expect(shown.textContent).toContain('40 MPa within a layer, 24 MPa across (assumed)');
  });

  it('shows the reported figures, the held-edge singularity apart, and the mesh check', () => {
    show({}, { phase: 'solved', fingerprint: 'now', result: solverResult(), notes: [] });
    const shown = screen.getByRole('article', { name: 'Solver result' });
    expect(screen.getAllByRole('definition')[2]).toHaveTextContent(/^1\.38$/);
    expect(shown).toHaveTextContent('Stress and safety factor are read 4.69 mm or more from held edges.');
    expect(shown).toHaveTextContent('Singularity at held edges: 310 MPa, safety factor 0.89');
    expect(shown).toHaveTextContent('Mesh converged: 1% apart on 3 meshes');
    const table = screen.getByRole('table', { name: 'Lowest safety factor on each mesh' });
    expect([...table.querySelectorAll('tbody tr')].map(row => row.textContent)).toEqual(['3001.41.1', '5001.390.99', '600 (this result)1.380.89']);
  });

  it('says when the figures have not settled, or could not be checked', () => {
    const unsettled = solverResult();
    unsettled.convergence = { ...unsettled.convergence, converged: false, change: 0.24 };
    show({}, { phase: 'solved', fingerprint: 'now', result: unsettled, notes: [] });
    expect(screen.getByText('Mesh not converged: 24% apart on 3 meshes')).toBeInTheDocument();

    const unchecked = solverResult();
    unchecked.convergence = { ...unchecked.convergence, levels: unchecked.convergence.levels.slice(-1), converged: null, change: null, note: 'A coarser mesh could not be solved.' };
    show({}, { phase: 'solved', fingerprint: 'now', result: unchecked, notes: [] });
    expect(screen.getByText('Mesh convergence not checked')).toBeInTheDocument();
    expect(screen.getByText('A coarser mesh could not be solved.')).toBeInTheDocument();
  });

  it('marks a result of an earlier study as out of date and stops offering it on the part', () => {
    show({}, { phase: 'solved', fingerprint: 'before', result: solverResult(), notes: [] });
    expect(screen.getByRole('article', { name: 'Out of date solver result' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Color the part by result' })).not.toBeInTheDocument();
  });
});

const run = (state: Run['state'], more: Partial<Run> = {}): Run => ({ id: 'abc', state, stage: 'meshing', elapsed_s: 0, error: null, result: null, ...more });
const exportSolid = async () => ({}) as KernelEvaluation;
const service = (api: Partial<SolverApi>): SolverApi => ({
  status: async () => tools(true), start: async () => run('queued'), get: async () => run('succeeded', { result: solverResult() }),
  cancel: async () => run('cancelled'), fileUrl: path => path, ...api,
});

describe('solver runs', () => {
  it('solves to a result', async () => {
    const api = service({});
    const { result } = renderHook(() => useSolver(exportSolid, () => api));
    await act(() => result.current.solve('study', spec, 'medium'));
    expect(result.current.states.get('study')).toMatchObject({ phase: 'solved', fingerprint: 'now' });
  });

  it('cancels the run on the service, and ignores what it says afterwards', async () => {
    const cancel = vi.fn(async () => run('cancelled'));
    const api = service({ cancel, get: async () => run('running') });
    const { result } = renderHook(() => useSolver(exportSolid, () => api));
    let solving!: Promise<void>;
    await act(async () => { solving = result.current.solve('study', spec, 'medium'); });
    act(() => result.current.cancel('study'));
    await act(() => solving);
    expect(cancel).toHaveBeenCalledWith('abc');
    expect(result.current.states.get('study')).toMatchObject({ phase: 'cancelled' });
  });

  it('keeps the service’s reason when a run fails', async () => {
    const api = service({ get: async () => run('failed', { error: { message: 'No mesh.', detail: 'log' } }) });
    const { result } = renderHook(() => useSolver(exportSolid, () => api));
    await act(() => result.current.solve('study', spec, 'medium'));
    expect(result.current.states.get('study')).toMatchObject({ phase: 'failed', message: 'No mesh.', detail: 'log' });
  });

  it('treats a service without the solver as unreachable', async () => {
    const fetching = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 404 }));
    await expect(createSolverApi(() => 'http://mock').status()).rejects.toThrow(SolverUnreachable);
    await expect(createSolverApi(() => undefined).status()).rejects.toThrow('No solver service is configured.');
    fetching.mockRestore();
  });
});
