import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSolverApi } from './api';
import { createSlicerApi } from '../print/slicerApi';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const answer = () => vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
const headersOf = (fetchMock: ReturnType<typeof answer>, call: number) =>
  (fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1].headers;

describe('the launch token reaches the service the launcher started', () => {
  it('goes in a header on solver, slicer and kept-file requests, and never in a URL', async () => {
    vi.stubEnv('VITE_SOLVER_API_URL', 'http://127.0.0.1:9001');
    vi.stubEnv('VITE_SOLVER_API_TOKEN', 'launch-token-abc');
    const fetchMock = answer();
    vi.stubGlobal('fetch', fetchMock);
    const solver = createSolverApi(() => 'http://127.0.0.1:9001');
    await solver.status();
    await createSlicerApi(() => 'http://127.0.0.1:9001').status();
    await solver.file('/api/solver/runs/r/files/study.inp');
    const urls = fetchMock.mock.calls.map(call => (call as unknown as [string])[0]);
    expect(urls[2]).toBe('http://127.0.0.1:9001/api/solver/runs/r/files/study.inp');
    expect(urls.join(' ')).not.toContain('launch-token-abc');
    expect([0, 1, 2].map(call => headersOf(fetchMock, call))).toEqual(
      Array(3).fill({ Authorization: 'Bearer launch-token-abc' }),
    );
  });

  it('is not sent to a fallback service the launcher did not name', async () => {
    vi.stubEnv('VITE_SOLVER_API_URL', '');
    vi.stubEnv('VITE_SOLVER_API_TOKEN', 'launch-token-abc');
    const fetchMock = answer();
    vi.stubGlobal('fetch', fetchMock);
    await createSolverApi(() => 'http://127.0.0.1:8000').status();
    expect(headersOf(fetchMock, 0)).toEqual({});
  });
});
