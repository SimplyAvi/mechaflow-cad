/* The running plant behind the screen. The simulation is one mutable object, so the hook keeps it and counts changes
 * to redraw; the clock advances it in small steps while it plays. The person at the screen plays
 * their own role; with the crew on, the simulation plays every other role, and with it off every step waits for
 * whoever the screen acts as. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  advance, createSimulation, pendingSteps, perform, ROLES, runPart, setSimulated, stepKey, waitsForPerson,
  type ActionId, type Outcome, type PlantDefinition, type RoleId, type Seconds, type Simulation, type Target,
} from '../sim';

/** Real milliseconds between clock steps while the plant plays. */
const TICK_MS = 200;
/** Real milliseconds a run to the next step computes before the page takes the person's input. The rest of a 12-hour
 * shift is several seconds of computing, so a run is taken in parts of this length. */
const RUN_PART_MS = 40;
/** Real milliseconds between the screen's redraws while a run goes on, at least. Drawing the whole plant takes longer
 * than a part, 50 to 80 ms on a fast desktop and several times that on a slow computer, so before it draws again the
 * run computes for RUN_DRAW_SHARE times as long as its last redraw took: drawing then takes at most a fifth of the
 * run's time on any computer, and the clock and the bar still move a few times a second. */
const RUN_DRAW_MS = 250;
const RUN_DRAW_SHARE = 4;
export const SPEEDS = [1, 10, 60, 300] as const;
export type Speed = typeof SPEEDS[number];

export interface PlantControls {
  sim: Simulation;
  /** Changes with every change to the simulation, for memoised views. */
  version: number;
  person: string;
  setPerson: (id: string) => void;
  crew: boolean;
  setCrew: (on: boolean) => void;
  playing: boolean;
  setPlaying: (on: boolean) => void;
  speed: Speed;
  setSpeed: (speed: Speed) => void;
  /** Starts a run until a new step waits for a person, or the shift ends. */
  runUntilNeeded: () => void;
  /** Where the clock stood when the run under way started, or null with no run under way. */
  runFrom: Seconds | null;
  /** Ends the run under way where it has reached. */
  stopRun: () => void;
  act: (action: ActionId, target: Target) => Outcome;
  /** The last thing the person at the screen did or was refused, in words. */
  last: Outcome | null;
  /** The seed the shift's chance runs from. */
  seed: number;
  /** Starts the shift again, from the same seed or from another one. */
  restart: (seed?: number) => void;
  shiftOver: boolean;
}

const waitingKeys = (sim: Simulation): string[] => pendingSteps(sim).filter(step => waitsForPerson(sim, step)).map(stepKey);

const simulatedFor = (def: PlantDefinition, person: string, crew: boolean): RoleId[] => {
  if (!crew) return [];
  const role = def.people.find(candidate => candidate.id === person)?.role;
  return ROLES.filter(candidate => candidate !== role);
};

export const firstPerson = (def: PlantDefinition): string =>
  (def.people.find(person => person.role === 'operator') ?? def.people[0]).id;

export function usePlant(def: PlantDefinition, firstSeed = 7): PlantControls {
  const [seed, setSeed] = useState(firstSeed);
  const [person, setPersonState] = useState(() => firstPerson(def));
  const [crew, setCrewState] = useState(true);
  const [playing, setPlayingState] = useState(false);
  const [speed, setSpeed] = useState<Speed>(60);
  const [version, setVersion] = useState(0);
  const [last, setLast] = useState<Outcome | null>(null);
  const [runFrom, setRunFrom] = useState<Seconds | null>(null);
  // One simulation per shift, changed in place by the clock and by people; `version` redraws after each change.
  const [sim, setSim] = useState(() => createSimulation(def, { seed, simulated: simulatedFor(def, firstPerson(def), true) }));
  // The run under way: its next part's timer, when the screen draws it next and when it last asked for a redraw. Only
  // the run that holds this goes on, so a stopped run's part does nothing.
  const run = useRef<{ timer: number; drawAt: number; drewAt: number | null } | null>(null);
  const bump = useCallback(() => setVersion(value => value + 1), []);
  const shiftOver = sim.now >= def.shiftSeconds;

  // Everything else that changes the shift stops a run first, so it acts at the moment the run reached and the run's
  // later parts never take up from a shift changed under them.
  const stopRun = useCallback(() => {
    if (!run.current) return;
    window.clearTimeout(run.current.timer);
    run.current = null;
    setRunFrom(null);
  }, []);
  useEffect(() => stopRun, [stopRun]);

  const setPlaying = useCallback((on: boolean) => {
    stopRun();
    setPlayingState(on);
  }, [stopRun]);

  const replay = useCallback((nextPerson: string, nextCrew: boolean) => {
    setSimulated(sim, simulatedFor(def, nextPerson, nextCrew));
  }, [def, sim]);

  const setPerson = useCallback((id: string) => {
    stopRun();
    setPersonState(id);
    replay(id, crew);
    setLast(null);
    bump();
  }, [bump, crew, replay, stopRun]);

  const setCrew = useCallback((on: boolean) => {
    stopRun();
    setCrewState(on);
    replay(person, on);
    bump();
  }, [bump, person, replay, stopRun]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = window.setInterval(() => {
      // A run pauses Play, but this timer stops only once the screen draws that; until then the run alone moves the clock.
      if (run.current) return;
      const until = Math.min(def.shiftSeconds, sim.now + (TICK_MS / 1000) * speed);
      advance(sim, until);
      if (until >= def.shiftSeconds) setPlayingState(false);
      bump();
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [bump, def.shiftSeconds, playing, sim, speed]);

  // The first part runs in the press itself, so a short run ends before the screen draws again, as it did when a run
  // was taken in one go; a long one draws at once and then a few times a second, with the clock where it has reached.
  const runUntilNeeded = useCallback(() => {
    if (run.current) return;
    setPlayingState(false);
    // Steps already waiting are the person's to take or leave; the run stops at the next one that was not.
    const waiting = new Set(waitingKeys(sim));
    const needed = (current: Simulation) => waitingKeys(current).some(key => !waiting.has(key));
    const mine: { timer: number; drawAt: number; drewAt: number | null } = { timer: 0, drawAt: 0, drewAt: null };
    run.current = mine;
    setRunFrom(sim.now);
    const part = () => {
      if (run.current !== mine) return;
      const started = performance.now();
      // React draws between a part's request and the next part, so the time between them is what the redraw took,
      // with whatever else the page did meanwhile.
      if (mine.drewAt !== null) {
        mine.drawAt = started + Math.max(RUN_DRAW_MS, RUN_DRAW_SHARE * (started - mine.drewAt));
        mine.drewAt = null;
      }
      const end = runPart(sim, needed, def.shiftSeconds, () => performance.now() < started + RUN_PART_MS);
      if (end === 'paused') {
        if (performance.now() >= mine.drawAt) {
          bump();
          mine.drewAt = performance.now();
        }
        mine.timer = window.setTimeout(part, 0);
        return;
      }
      run.current = null;
      setRunFrom(null);
      bump();
    };
    part();
  }, [bump, def.shiftSeconds, sim]);

  const act = useCallback((action: ActionId, target: Target) => {
    stopRun();
    const outcome = perform(sim, person, action, target);
    setLast(outcome);
    bump();
    return outcome;
  }, [bump, person, sim, stopRun]);

  const restart = useCallback((next: number = seed) => {
    stopRun();
    setPlayingState(false);
    setSeed(next);
    setSim(createSimulation(def, { seed: next, simulated: simulatedFor(def, person, crew) }));
    setLast(null);
    bump();
  }, [bump, crew, def, person, seed, stopRun]);

  return useMemo(() => ({
    sim, version, person, setPerson, crew, setCrew, playing, setPlaying, speed, setSpeed, runUntilNeeded, runFrom, stopRun, act, last, seed, restart,
    shiftOver,
  }), [act, crew, last, person, playing, restart, runFrom, runUntilNeeded, seed, setCrew, setPerson, setPlaying, shiftOver, sim, speed, stopRun, version]);
}
