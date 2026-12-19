import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkerKernel } from './client';
import type { KernelPart, KernelRequest, KernelResponse } from './types';

const part: KernelPart = { datumPlanes: [], features: [] };
const empty = { solid: null, failure: null, planes: {}, holes: {} };

/** A worker that answers when told to. */
class FakeWorker {
  onmessage: ((event: { data: KernelResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  requests: KernelRequest[] = [];
  terminated = false;
  answer: ((request: KernelRequest) => void) | null;
  constructor(answer: FakeWorker['answer']) { this.answer = answer; }
  postMessage(request: KernelRequest) { this.requests.push(request); queueMicrotask(() => this.answer?.(request)); }
  terminate() { this.terminated = true; }
  reply(id: number) { this.onmessage?.({ data: { id, ok: true, evaluation: empty, loadMs: 1, evaluateMs: 1 } }); }
}

function kernel(...answers: (((request: KernelRequest, worker: FakeWorker) => void) | null)[]) {
  vi.stubGlobal('Worker', class {});
  const workers: FakeWorker[] = [];
  const spawn = () => {
    const answer = answers[workers.length] ?? null;
    const worker: FakeWorker = new FakeWorker(answer && (request => answer(request, worker)));
    workers.push(worker);
    return worker as unknown as Worker;
  };
  return { client: createWorkerKernel(spawn), workers };
}
const works = (request: KernelRequest, worker: FakeWorker) => worker.reply(request.id);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the kernel worker client', () => {
  it('loads once and evaluates in the same worker', async () => {
    const { client, workers } = kernel(works);
    await expect(client.evaluate(part)).resolves.toEqual(empty);
    await expect(client.evaluate(part)).resolves.toEqual(empty);
    expect(workers).toHaveLength(1);
    expect(workers[0].requests.map(request => 'part' in request ? request.part : undefined)).toEqual([null, part, part]);
  });

  it('starts a new worker after one could not load', async () => {
    const { client, workers } = kernel((_request, worker) => worker.onerror?.(), works);
    await expect(client.load()).rejects.toThrow('It could not be loaded. Check the connection, then retry.');
    await expect(client.evaluate(part)).resolves.toEqual(empty);
    expect(workers.map(worker => worker.terminated)).toEqual([true, false]);
  });

  it('throws away a worker that hangs', async () => {
    vi.useFakeTimers();
    const { client, workers } = kernel((request, worker) => { if ('part' in request && !request.part) worker.reply(request.id); }, works);
    const hung = expect(client.evaluate(part)).rejects.toThrow('took too long');
    await vi.advanceTimersByTimeAsync(30_000);
    await hung;
    expect(workers[0].terminated).toBe(true);
    await expect(client.evaluate(part)).resolves.toEqual(empty);
    expect(workers).toHaveLength(2);
  });

  it('says when the browser cannot run it at all', async () => {
    const { client } = kernel(works);
    vi.stubGlobal('Worker', undefined);
    await expect(client.load()).rejects.toThrow('This browser cannot run the geometry kernel.');
  });
});
