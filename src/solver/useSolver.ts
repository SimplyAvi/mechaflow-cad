/* Solves for the studies of the open documents: whether the solver can run, each
 * run's progress, and the last result or error of each study. Results live for
 * the session; they are not saved in the document. */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KernelEvaluation, KernelPart } from '../kernel/types';
import { createSolverApi, SolverUnreachable, type MeshDensity, type RunStage, type SolveResult, type SolverApi, type SolverStatus } from './api';
import { solveGeometry } from './geometry';
import type { SolveSpec } from './spec';

export type SolverAvailability =
  | { state: 'checking' }
  | { state: 'unreachable'; message: string }
  | { state: 'answered'; status: SolverStatus };

export type SolveState =
  | { phase: 'running'; fingerprint: string; stage: 'exporting' | RunStage; startedAt: number }
  | { phase: 'failed'; fingerprint: string; message: string; detail: string }
  | { phase: 'cancelled'; fingerprint: string }
  | { phase: 'solved'; fingerprint: string; result: SolveResult; notes: string[] };

const POLL_MS = 300;
/** Unanswered polls in a row before a run is given up. */
const MAX_MISSED = 5;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function useSolver(exportSolid: (part: KernelPart) => Promise<KernelEvaluation>, createApi: () => SolverApi = createSolverApi) {
  const [api] = useState(createApi);
  const [availability, setAvailability] = useState<SolverAvailability>({ state: 'checking' });
  const [states, setStates] = useState<ReadonlyMap<string, SolveState>>(() => new Map());
  /** The attempt under way for each study; a new or cancelled one retires the old. */
  const attempts = useRef(new Map<string, { id?: string }>());

  useEffect(() => {
    const running = attempts.current;
    return () => {
      for (const { id } of running.values()) if (id) void api.cancel(id).catch(() => undefined);
      running.clear();
    };
  }, [api]);

  const check = useCallback(async () => {
    // An answer stays on screen while it is asked again.
    setAvailability(current => current.state === 'answered' ? current : { state: 'checking' });
    try {
      setAvailability({ state: 'answered', status: await api.status() });
    } catch (cause) {
      setAvailability({ state: 'unreachable', message: cause instanceof Error ? cause.message : String(cause) });
    }
  }, [api]);

  const solve = async (key: string, spec: SolveSpec, density: MeshDensity) => {
    const attempt: { id?: string } = {};
    attempts.current.set(key, attempt);
    const current = () => attempts.current.get(key) === attempt;
    const set = (state: SolveState) => { if (current()) setStates(map => new Map(map).set(key, state)); };
    const { fingerprint } = spec;
    const startedAt = Date.now();
    const running = (stage: 'exporting' | RunStage) => set({ phase: 'running', fingerprint, stage, startedAt });
    const failed = (message: string, detail = '') => set({ phase: 'failed', fingerprint, message, detail });
    try {
      running('exporting');
      const geometry = solveGeometry(await exportSolid(spec.part), spec.faceKeys);
      if (!current()) return;
      running('queued');
      let run = await api.start({
        subject: spec.subject, geometry, fixtures: spec.fixtures, loads: spec.loads, material_id: spec.materialId, mesh_density: density, printing: spec.printing,
      });
      attempt.id = run.id;
      // Cancelled while the request was on its way.
      if (!current()) return void api.cancel(run.id).catch(() => undefined);
      for (let missed = 0; run.state === 'queued' || run.state === 'running';) {
        running(run.stage);
        await sleep(POLL_MS);
        if (!current()) return;
        try {
          run = await api.get(run.id);
          missed = 0;
        } catch (cause) {
          if (++missed >= MAX_MISSED || !(cause instanceof SolverUnreachable)) throw cause;
        }
      }
      if (!current()) return;
      if (run.state === 'succeeded' && run.result) set({ phase: 'solved', fingerprint, result: run.result, notes: spec.notes });
      else if (run.state === 'cancelled') set({ phase: 'cancelled', fingerprint });
      else failed(run.error?.message ?? 'The solve failed.', run.error?.detail);
    } catch (cause) {
      failed(cause instanceof Error ? cause.message : String(cause));
      // The service may have gone away or lost a tool since it was asked.
      if (current()) void check();
    }
  };

  const cancel = (key: string) => {
    const attempt = attempts.current.get(key);
    attempts.current.delete(key);
    if (attempt?.id) void api.cancel(attempt.id).catch(() => undefined);
    setStates(map => {
      const state = map.get(key);
      return state?.phase === 'running' ? new Map(map).set(key, { phase: 'cancelled', fingerprint: state.fingerprint }) : map;
    });
  };

  return { availability, check, states, solve, cancel, fileUrl: api.fileUrl };
}
export type Solver = ReturnType<typeof useSolver>;

/** A study's run state is kept per document, so tabs do not share one. */
export const solveKey = (documentId: string, studyId: string): string => `${documentId}:${studyId}`;
