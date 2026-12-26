import { useCallback, useSyncExternalStore } from 'react';
import type { EngineSpec } from './design';
import { columnSteps, cycleAtLoad, mapSpeeds, type CycleResult, type EngineMap, type MapColumn } from './engineSim';

/** How far the simulation of an engine's map has come: `done` of `of` engine speeds, and the map once all are in. */
export interface MapProgress { done: number; of: number; map: EngineMap | null }

interface Run { progress: MapProgress; listeners: Set<() => void> }

// One run for each engine, kept for as long as the design is: closing and reopening the car lab does not simulate it again.
const runs = new WeakMap<EngineSpec, Run>();
const notStarted: MapProgress = { done: 0, of: 0, map: null };

/** The longest the simulation holds the screen before it lets the page draw and answer a press, in ms. */
const SLICE_MS = 12;

function start(engine: EngineSpec): Run {
  const plan = mapSpeeds(engine);
  const columns: MapColumn[] = [];
  const run: Run = { progress: { done: 0, of: plan.length, map: null }, listeners: new Set() };
  let steps = columnSteps(engine, plan[0]!, true);
  const turn = (): void => {
    const until = performance.now() + SLICE_MS;
    const before = run.progress;
    do {
      const step = steps.next();
      if (!step.done) continue;
      columns.push(step.value);
      const next = plan[columns.length];
      run.progress = { done: columns.length, of: plan.length, map: next === undefined ? { columns } : null };
      if (next === undefined) break;
      steps = columnSteps(engine, next, true);
    } while (performance.now() < until);
    if (run.progress !== before) run.listeners.forEach(listener => listener());
    if (!run.progress.map) setTimeout(turn, 0);
  };
  setTimeout(turn, 0);
  return run;
}

/** The engine's simulated map as it comes in. Nothing is simulated until `wanted` is first true; after that it runs to the end. */
export function useEngineMap(engine: EngineSpec, wanted: boolean): MapProgress {
  let run = runs.get(engine);
  if (!run && wanted) runs.set(engine, run = start(engine));
  const subscribe = useCallback((listener: () => void) => {
    run?.listeners.add(listener);
    return () => { run?.listeners.delete(listener); };
  }, [run]);
  return useSyncExternalStore(subscribe, () => run ? run.progress : notStarted);
}

// A traced cycle holds four lists of 720 figures, so only the last few a person looked at are kept.
const KEPT_CYCLES = 48;
const cycles = new WeakMap<EngineSpec, Map<string, CycleResult>>();

/** The engine's cycle at a speed and a whole percentage of its full-load torque there, simulated once. */
export function cycleFor(engine: EngineSpec, rpm: number, loadPercent: number): CycleResult {
  let kept = cycles.get(engine);
  if (!kept) cycles.set(engine, kept = new Map());
  const key = `${rpm}/${loadPercent}`;
  let result = kept.get(key);
  if (result) kept.delete(key);
  else {
    result = cycleAtLoad(engine, rpm, loadPercent / 100);
    if (kept.size >= KEPT_CYCLES) kept.delete(kept.keys().next().value!);
  }
  kept.set(key, result);
  return result;
}
