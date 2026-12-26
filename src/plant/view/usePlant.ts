/* The running plant behind the screen. The simulation is one mutable object, so the hook keeps it and counts changes
 * to redraw; the clock advances it in small steps while it plays. The person at the screen plays
 * their own role; with the crew on, the simulation plays every other role, and with it off every step waits for
 * whoever the screen acts as. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  advance, createSimulation, pendingSteps, perform, ROLES, runUntil, setSimulated, stepKey, waitsForPerson,
  type ActionId, type Outcome, type PlantDefinition, type RoleId, type Simulation, type Target,
} from '../sim';

/** Real milliseconds between clock steps while the plant plays. */
const TICK_MS = 200;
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
  /** Runs until a new step waits for a person, or the shift ends; says what stopped it. */
  runUntilNeeded: () => 'needed' | 'shift-over';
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
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(60);
  const [version, setVersion] = useState(0);
  const [last, setLast] = useState<Outcome | null>(null);
  // One simulation per shift, changed in place by the clock and by people; `version` redraws after each change.
  const [sim, setSim] = useState(() => createSimulation(def, { seed, simulated: simulatedFor(def, firstPerson(def), true) }));
  const bump = useCallback(() => setVersion(value => value + 1), []);
  const shiftOver = sim.now >= def.shiftSeconds;

  const replay = useCallback((nextPerson: string, nextCrew: boolean) => {
    setSimulated(sim, simulatedFor(def, nextPerson, nextCrew));
  }, [def, sim]);

  const setPerson = useCallback((id: string) => {
    setPersonState(id);
    replay(id, crew);
    setLast(null);
    bump();
  }, [bump, crew, replay]);

  const setCrew = useCallback((on: boolean) => {
    setCrewState(on);
    replay(person, on);
    bump();
  }, [bump, person, replay]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = window.setInterval(() => {
      const until = Math.min(def.shiftSeconds, sim.now + (TICK_MS / 1000) * speed);
      advance(sim, until);
      if (until >= def.shiftSeconds) setPlaying(false);
      bump();
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [bump, def.shiftSeconds, playing, sim, speed]);

  const runUntilNeeded = useCallback(() => {
    setPlaying(false);
    // Steps already waiting are the person's to take or leave; the run stops at the next one that was not.
    const waiting = new Set(waitingKeys(sim));
    const held = runUntil(sim, current => waitingKeys(current).some(stepKey => !waiting.has(stepKey)), def.shiftSeconds);
    bump();
    return held ? 'needed' : 'shift-over';
  }, [bump, def.shiftSeconds, sim]);

  const act = useCallback((action: ActionId, target: Target) => {
    const outcome = perform(sim, person, action, target);
    setLast(outcome);
    bump();
    return outcome;
  }, [bump, person, sim]);

  const restart = useCallback((next: number = seed) => {
    setPlaying(false);
    setSeed(next);
    setSim(createSimulation(def, { seed: next, simulated: simulatedFor(def, person, crew) }));
    setLast(null);
    bump();
  }, [bump, crew, def, person, seed]);

  return useMemo(() => ({
    sim, version, person, setPerson, crew, setCrew, playing, setPlaying, speed, setSpeed, runUntilNeeded, act, last, seed, restart, shiftOver,
  }), [act, crew, last, person, playing, restart, runUntilNeeded, seed, setCrew, setPerson, shiftOver, sim, speed, version]);
}
