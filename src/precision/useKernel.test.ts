import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GeometryKernel } from '../kernel/client';
import { kernelPart, type KernelEvaluation } from '../kernel/types';
import { extruded } from '../test/drawingParts';
import { useKernel, type KernelJob } from './useKernel';

const jobsOf = (count: number, from = 1): KernelJob[] => Array.from({ length: count }, (_, i) =>
  ({ id: `part-${from + i}`, part: kernelPart(extruded('Block', { rectangle: [10, 10] }, from + i)) }));

function started(jobs: KernelJob[]) {
  const evaluate = vi.fn(async () => ({ solid: null, failure: null }) as unknown as KernelEvaluation);
  const create = () => ({ load: async () => {}, evaluate, evaluateAssembly: vi.fn(), dispose() {} }) as unknown as GeometryKernel;
  return { evaluate, ...renderHook(({ wanted }) => useKernel(wanted, create), { initialProps: { wanted: jobs } }) };
}
const settled = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

describe('the rebuilds kept for the parts on show', () => {
  it('finishes every part asked for at once, however many, and keeps them when a candidate is checked', async () => {
    const jobs = jobsOf(40), { result, evaluate } = started(jobs);
    await waitFor(() => expect(evaluate).toHaveBeenCalledTimes(40));
    await settled();
    expect(jobs.filter(job => result.current.rebuild(job).status !== 'ready')).toEqual([]);

    const [candidate] = jobsOf(1, 100);
    await act(async () => { await result.current.check(candidate.part); });
    expect([...jobs, candidate].filter(job => result.current.rebuild(job).status !== 'ready')).toEqual([]);
    expect(evaluate).toHaveBeenCalledTimes(41);
  });

  it('lets go of the oldest parts no longer asked for, and builds one again when it comes back', async () => {
    const jobs = jobsOf(40), { result, rerender, evaluate } = started(jobs);
    await settled();
    const [other] = jobsOf(1, 100);
    rerender({ wanted: [other] });
    await settled();
    expect(result.current.rebuild(other).status).toBe('ready');
    expect(result.current.rebuild(jobs[0]).status).toBe('building');
    expect(result.current.rebuild(jobs[39]).status).toBe('ready');

    rerender({ wanted: [jobs[0]] });
    await settled();
    expect(result.current.rebuild(jobs[0]).status).toBe('ready');
    expect(evaluate).toHaveBeenCalledTimes(42);
  });
});
