import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSolverApi } from './api';
import { createSlicerApi } from '../print/slicerApi';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const answer = () => vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));

describe('the launch token reaches the service the launcher started', () => {
  it('goes on solver, slicer and file-link requests when the launcher named the service', async () => {
    vi.stubEnv('VITE_SOLVER_API_URL', 'http://127.0.0.1:9001');
    vi.stubEnv('VITE_SOLVER_API_TOKEN', 'launch-token-abc');
    const fetchMock = answer();
    vi.stubGlobal('fetch', fetchMock);
    const solver = createSolverApi(() => 'http://127.0.0.1:9001');
    await solver.status();
    await createSlicerApi(() => 'http://127.0.0.1:9001').status();
    const sent = fetchMock.mock.calls.map(call => (call as unknown as [string, RequestInit])[1].headers);
    expect(sent).toEqual([{ Authorization: 'Bearer launch-token-abc' }, { Authorization: 'Bearer launch-token-abc' }]);
    expect(solver.fileUrl('/api/solver/runs/r/files/study.inp')).toBe('http://127.0.0.1:9001/api/solver/runs/r/files/study.inp?access_token=launch-token-abc');
  });

  it('is not sent to a fallback service the launcher did not name', async () => {
    vi.stubEnv('VITE_SOLVER_API_URL', '');
    vi.stubEnv('VITE_SOLVER_API_TOKEN', 'launch-token-abc');
    const fetchMock = answer();
    vi.stubGlobal('fetch', fetchMock);
    const solver = createSolverApi(() => 'http://127.0.0.1:8000');
    await solver.status();
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toEqual({});
    expect(solver.fileUrl('/f')).toBe('http://127.0.0.1:8000/f');
  });
});
